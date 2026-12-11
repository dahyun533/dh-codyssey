// Hacker News에서 글 고르기·원문 읽기(AI 토큰 0). 2026-12-10 사용자 결정: GeekNews 대신 Hacker News, 검색 API(Tavily)는 쓰지 않는다.
//   자동: 최근 글을 모아 writer.js의 rankNovel이 '보통 사람이 처음 들어 볼 생소한 것'부터 세운다(2026-12-11, AI 글이 아니어도 된다). 어려운 주제(증명·암호·새 버전·성능 시험)도 빼지 않는다.
//   수동: Hacker News 주소나 기사 주소를 붙여 넣으면 그 글로(주제 제한 없음).
//   본문이 짧은 질문 글은 댓글까지 읽는다(닉네임은 버린다). GeekNews는 같은 글이 있을 때 링크만 참고로 붙인다.
const { get, plain, pageText, proofs } = require('./news_source.js');

const API = 'https://hn.algolia.com/api/v1';
const HN_ITEM = 'https://news.ycombinator.com/item?id=';
const MIN_POINTS = 20;
const MIN_TEXT = 2500;        // 자동으로 고를 때 원문이 이보다 짧으면 쓸 사실이 모자란다
const MIN_TEXT_MANUAL = 800;  // 직접 고른 글은 짧아도 받고, 모자란 만큼 댓글로 채운다
const MAX_TEXT = 12000;
const AI = /\bA\.?I\.?s?\b|\bLLMs?\b|GPT|\bClaude\b|\bGemini\b|\bGemma\b|OpenAI|Anthropic|DeepMind|\bAGI\b|\bCodex\b|Copilot|DeepSeek|\bQwen|\bKimi\b|Mistral|\bLlama\b|\bGrok\b|Hugging ?Face|\bagentic\b|neural net|machine learning|deep learning|language model|diffusion model|\btransformers?\b/i;

const hnId = text => (String(text || '').match(/^https?:\/\/news\.ycombinator\.com\/item\?(?:.*&)?id=(\d+)/) || [])[1] || '';
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const bare = url => { try { const u = new URL(url); [...u.searchParams.keys()].forEach(k => { if (/^(utm_|ref|fbclid|gclid)/i.test(k)) u.searchParams.delete(k); }); return u.hostname.replace(/^www\./, '') + u.pathname.replace(/\/$/, '') + u.search; } catch { return ''; } };
const clean = html => plain(String(html || '').replace(/<p>/gi, '\n'));

function toItem(h) {
  const id = String(h.objectID || h.id || '');
  const url = h.url || '';
  return { id: HN_ITEM + id, hn: id, title: String(h.title || '').trim(), url, host: hostOf(url) || 'news.ycombinator.com', points: Number(h.points) || 0, comments: Number(h.num_comments) || 0,
    text: clean(h.story_text || h.text || ''), created: h.created_at || '' };
}

// 최근 글 목록. 추천은 시간이 지나며 쌓이므로 하루 반(36시간)을 본다.
async function listHN({ hours = 36, ai = true, limit = 15 } = {}) {
  const since = Math.floor(Date.now() / 1000) - hours * 3600;
  const seen = new Map();
  for (let page = 0; page < 3; page++) {
    const r = await get(`${API}/search_by_date?tags=story&hitsPerPage=100&page=${page}&numericFilters=created_at_i>${since},points>${MIN_POINTS}`, 'json');
    (r.hits || []).forEach(h => seen.set(h.objectID, h));
    if (page + 1 >= (r.nbPages || 1)) break;
  }
  return [...seen.values()].map(toItem).filter(x => x.title && (!ai || AI.test(x.title)))
    .sort((a, b) => (b.points + b.comments) - (a.points + a.comments)).slice(0, limit);
}

// 붙여 넣은 주소 → 글 하나. 기사 주소면 Hacker News에 올라온 적이 있는지도 찾아 본다.
async function fromLink(link) {
  const raw = String(link || '').trim();
  let u; try { u = new URL(raw); } catch { throw new Error('주소가 올바르지 않아요. https로 시작하는 주소를 넣어 주세요.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('https로 시작하는 주소를 넣어 주세요.');
  if (u.hostname === 'news.ycombinator.com') {
    const id = hnId(raw);
    if (!id) throw new Error('Hacker News 글 주소가 아니에요. 제목 아래 "comments"를 눌러 나온 주소를 넣어 주세요.');
    const r = await get(`${API}/search?tags=story,story_${id}&hitsPerPage=1`, 'json');
    if (r.hits && r.hits[0]) return toItem(r.hits[0]);
    const item = await get(`${API}/items/${id}`, 'json'); // 방금 올라와 검색에 아직 없는 글
    if (item.type !== 'story') throw new Error('댓글 주소예요. 글 주소를 넣어 주세요.');
    return toItem(item);
  }
  const r = await get(`${API}/search?query=${encodeURIComponent(bare(raw))}&restrictSearchableAttributes=url&tags=story&hitsPerPage=10`, 'json').catch(() => ({}));
  const hit = (r.hits || []).filter(h => bare(h.url) === bare(raw)).sort((a, b) => b.points - a.points)[0];
  if (hit) return { ...toItem(hit), url: raw };
  const html = await get(raw).catch(() => '');
  const title = clean((html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  return { id: raw, hn: '', title: title || bare(raw), url: raw, host: hostOf(raw), points: 0, comments: 0, text: '', created: '' };
}

// 추천 순서대로 댓글 몇 개(글만, 닉네임 없음)
async function topComments(id, max = 5000) {
  const [tree, rank] = await Promise.all([get(`${API}/items/${id}`, 'json'), get(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, 'json').catch(() => ({}))]);
  const order = (rank && rank.kids) || [];
  const at = c => { const i = order.indexOf(c.id); return i < 0 ? 9999 : i; };
  let out = '';
  for (const c of (tree.children || []).filter(x => x.text).sort((a, b) => at(a) - at(b))) {
    const t = clean(c.text).replace(/\s*\n\s*/g, ' ').slice(0, 700);
    if (t.length < 60) continue;
    if (out.length + t.length > max) break;
    out += `- ${t}\n`;
  }
  return out.trim();
}

// 원문 읽기. 결과 { url, text, from: '원문'|'원문+댓글'|'질문+댓글' } 또는 이유를 담은 오류
async function readItem(item, { manual = false } = {}) {
  const min = manual ? MIN_TEXT_MANUAL : MIN_TEXT;
  if (!item.url) { // 질문 글·글만 있는 글
    const talk = item.hn ? await topComments(item.hn, item.text.length > 4000 ? 2500 : 7000) : '';
    const text = `[올린 글]\n${item.title}\n${item.text}\n\n[댓글 — 서로 다른 개발자들의 의견]\n${talk}`;
    if (item.text.length + talk.length < Math.min(min, 1500)) throw new Error('글과 댓글이 아직 짧아요');
    return { url: item.id, text: text.slice(0, MAX_TEXT), from: '질문+댓글' };
  }
  let text = ''; let why = '';
  try { text = await pageText(item.url); } catch (e) { why = /HTTP (401|403|429|451)/.test(e.message) ? '원문 사이트가 자동 읽기를 막아요' : `원문을 열지 못했어요(${e.message})`; }
  if (text.length >= MIN_TEXT) return { url: item.url, text: text.slice(0, MAX_TEXT), full: text, from: '원문' };
  if (text.length < min) throw new Error(why || `원문 글이 너무 짧아요(${text.length}자)`);
  const talk = item.hn ? await topComments(item.hn, 4000).catch(() => '') : '';
  return { url: item.url, text: `${text}${talk ? `\n\n[Hacker News 댓글 — 서로 다른 개발자들의 의견]\n${talk}` : ''}`.slice(0, MAX_TEXT), from: talk ? '원문+댓글' : '원문' };
}

// GeekNews에 같은 글이 있으면 그 주소(참고 링크용). GeekNews 소개글의 이름·숫자가 원문에 거의 다 나올 때만 같은 글로 본다. 애매하면 붙이지 않는다.
async function geekLink(text) {
  try {
    const low = String(text || '').toLowerCase(); let best = { score: 0, id: '' };
    for (const e of (await get('https://news.hada.io/rss/news')).split(/<entry[\s>]/).slice(1)) {
      const pick = tag => clean(((e.match(new RegExp(String.raw`<${tag}[^>]*>([\s\S]*?)</${tag}>`)) || [])[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
      const id = (e.match(/https:\/\/news\.hada\.io\/topic\?id=\d+/) || [])[0]; if (!id) continue;
      const want = proofs({ title: pick('title'), summary: pick('content') });
      const hit = want.filter(w => low.includes(w)).length; const score = want.length ? hit / want.length : 0;
      if (hit >= 4 && score >= 0.75 && score > best.score) best = { score, id };
    }
    return best.id;
  } catch (e) { console.error('GeekNews 참고 링크 실패:', e.message); return ''; } // 참고 링크일 뿐이라 없어도 된다
}

module.exports = { listHN, fromLink, readItem, geekLink, hnId, topComments, AI };

if (require.main === module) (async () => { // node app/writer/hn.js [주소] → 고르기·읽기 확인
  if (process.argv[2]) { const it = await fromLink(process.argv[2]); console.log(it); const s = await readItem(it, { manual: true }); console.log(s.from, s.text.length, s.text.slice(0, 500)); console.log('GeekNews', await geekLink(s.full || s.text)); return; }
  for (const it of await listHN()) {
    let note; try { const s = await readItem(it); note = `O ${s.from} ${s.text.length}자 ${await geekLink(s.full || s.text)}`; } catch (e) { note = `X ${e.message}`; }
    console.log(`${it.points}+${it.comments} ${it.title.slice(0, 70)} | ${it.host} | ${note}`);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
