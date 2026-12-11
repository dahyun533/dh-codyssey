// 릴스를 인스타그램에 직접 올린다(Instagram API with Facebook Login, 재개 가능 업로드).
// 영상을 공개 주소에 올릴 필요 없이 렌더러가 가진 mp4 파일을 바로 보낸다.
//   1) POST graph.facebook.com/{ig-user-id}/media  media_type=REELS, upload_type=resumable → 컨테이너 id, 업로드 주소
//   2) POST rupload.facebook.com/ig-api-upload/{ver}/{container}  (파일 바이트)
//   3) GET  {container}?fields=status_code  → FINISHED 될 때까지 기다림
//   4) POST /{ig-user-id}/media_publish creation_id → 게시물 id → permalink
// 토큰: .env의 IG_ACCESS_TOKEN = Facebook 페이지(Moalab0) 액세스 토큰(장기 사용자 토큰에서 받은 것이라 만료되지 않음).
//       IG_USER_ID = 그 페이지에 연결된 인스타그램 비즈니스 계정 id(@moa_lab0).
const fs = require('node:fs');

const VERSION = process.env.IG_API_VERSION || 'v23.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const TOKEN = () => (process.env.IG_ACCESS_TOKEN || '').trim();
const IG_ID = () => (process.env.IG_USER_ID || '').trim();

async function api(method, url, params = {}) {
  const body = new URLSearchParams({ ...params, access_token: TOKEN() });
  const res = method === 'GET' ? await fetch(`${url}?${body}`) : await fetch(url, { method, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(`Instagram API 오류(${res.status}): ${data.error?.message || JSON.stringify(data).slice(0, 300)}`);
  return data;
}

async function status() {
  if (!TOKEN() || !IG_ID()) return { ready: false, reason: 'IG_ACCESS_TOKEN·IG_USER_ID 없음(.env)' };
  try {
    const me = await api('GET', `${GRAPH}/${IG_ID()}`, { fields: 'username' });
    return { ready: true, mode: 'direct', username: me.username };
  } catch (error) {
    return { ready: false, reason: error.message };
  }
}

async function publishReel(file, caption) {
  if (!TOKEN() || !IG_ID()) throw new Error('IG_ACCESS_TOKEN·IG_USER_ID가 없습니다(.env에 넣고 renderer를 다시 띄우세요).');
  const igId = IG_ID();
  const bytes = fs.readFileSync(file);
  const container = await api('POST', `${GRAPH}/${igId}/media`, {
    media_type: 'REELS', upload_type: 'resumable', share_to_feed: 'false', caption: String(caption || '').slice(0, 2200),
  });
  const uploadUrl = container.uri || `https://rupload.facebook.com/ig-api-upload/${VERSION}/${container.id}`;
  const up = await fetch(uploadUrl, { method: 'POST', headers: { Authorization: `OAuth ${TOKEN()}`, offset: '0', file_size: String(bytes.length) }, body: bytes });
  const upData = await up.json().catch(() => ({}));
  if (!up.ok || upData.success === false) throw new Error(`영상 업로드 실패(${up.status}): ${JSON.stringify(upData).slice(0, 300)}`);
  // 인스타그램이 영상을 처리할 때까지 기다린다(최대 10분).
  let state = '';
  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 10000));
    const info = await api('GET', `${GRAPH}/${container.id}`, { fields: 'status_code,status' });
    state = info.status_code;
    if (state === 'FINISHED') break;
    if (state === 'ERROR' || state === 'EXPIRED') throw new Error(`인스타그램 영상 처리 실패: ${info.status || state}`);
  }
  if (state !== 'FINISHED') throw new Error('인스타그램 영상 처리가 10분 안에 끝나지 않았습니다.');
  const post = await api('POST', `${GRAPH}/${igId}/media_publish`, { creation_id: container.id });
  const media = await api('GET', `${GRAPH}/${post.id}`, { fields: 'permalink,username' }).catch(() => ({}));
  return { ok: true, mediaId: post.id, permalink: media.permalink || '', username: media.username || '' };
}

// 카드뉴스(여러 장 게시물, 피드에 올라간다). 인스타 API는 사진을 공개 주소로만 받으므로 Notion이 준 서명된 임시 주소(약 1시간)를 넘긴다.
//   1) 사진마다 POST /media is_carousel_item=true image_url → 자식 컨테이너
//   2) POST /media media_type=CAROUSEL children=... caption → 묶음 컨테이너
//   3) 상태가 FINISHED 되면 media_publish. dryRun이면 게시하지 않고 컨테이너까지만 만든다(시험용).
async function publishCarousel(imageUrls, caption, dryRun = false) {
  if (!TOKEN() || !IG_ID()) throw new Error('IG_ACCESS_TOKEN·IG_USER_ID가 없습니다.');
  const urls = (imageUrls || []).filter(u => /^https:\/\//.test(u)).slice(0, 10);
  if (urls.length < 2) throw new Error('카드뉴스는 공개 주소 사진 2~10장이 필요합니다.');
  const igId = IG_ID();
  const children = [];
  for (const url of urls) children.push((await api('POST', `${GRAPH}/${igId}/media`, { image_url: url, is_carousel_item: 'true' })).id);
  const wait = async id => {
    for (let i = 0; i < 30; i++) {
      const info = await api('GET', `${GRAPH}/${id}`, { fields: 'status_code' });
      if (info.status_code === 'FINISHED') return;
      if (info.status_code === 'ERROR' || info.status_code === 'EXPIRED') throw new Error(`인스타그램 사진 처리 실패(${id})`);
      await new Promise(r => setTimeout(r, 3000));
    }
    throw new Error('인스타그램 사진 처리가 90초 안에 끝나지 않았습니다.');
  };
  for (const id of children) await wait(id);
  const container = await api('POST', `${GRAPH}/${igId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: String(caption || '').slice(0, 2200) });
  await wait(container.id);
  if (dryRun) return { ok: true, dryRun: true, container: container.id, children: children.length };
  const post = await api('POST', `${GRAPH}/${igId}/media_publish`, { creation_id: container.id });
  const media = await api('GET', `${GRAPH}/${post.id}`, { fields: 'permalink,username' }).catch(() => ({}));
  return { ok: true, mediaId: post.id, permalink: media.permalink || '', username: media.username || '' };
}

module.exports = { status, publishReel, publishCarousel };
