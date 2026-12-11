// ── 세미나 B(1-4-2) 뉴스 요약 ─────────────────────────────────────────
// 예전에는 Make 시나리오 'AI 뉴스 요약'이 아침 7시에 하던 일을 n8n 16시 자동화가 이 함수를 불러 대신한다(Make 크레딧 절약).
// GeekNews 최신 기사 중 아직 안 쓴 것 1개 → Gemini 3줄 요약 + 장면 묘사 → Cloudflare 썸네일 → 세미나 B Notion 표에 저장.
// 표는 SEMINAR_B_DB_ID 스크립트 속성, 없으면 통합이 볼 수 있는 표 중 '날짜·파일·제목·요약' 열을 가진 것을 찾아 쓴다.
const SEMINAR_B_DATA_SOURCE = '429b87d8-2e13-808e-afed-000b0f457f78'; // Make에 연결돼 있던 data source

function seminarBDatabases(token) {
  const found = notionRequest(token, 'post', '/search', { filter: { property: 'object', value: 'database' }, page_size: 100 }).results || [];
  return found.map(db => ({
    id: db.id,
    title: (db.title || []).map(t => t.plain_text).join(''),
    columns: Object.fromEntries(Object.entries(db.properties || {}).map(([name, p]) => [name, p.type])),
  }));
}

function seminarBTable(properties, token) {
  const saved = (properties.getProperty('SEMINAR_B_DB_ID') || '').trim();
  const list = seminarBDatabases(token);
  const types = db => Object.values(db.columns);
  const fits = db => ['title', 'date', 'files', 'rich_text'].every(type => types(db).includes(type));
  const db = list.find(d => d.id.replace(/-/g, '') === saved.replace(/-/g, ''))
    || list.find(d => d.id.replace(/-/g, '') === SEMINAR_B_DATA_SOURCE.replace(/-/g, ''))
    || list.find(d => fits(d) && /뉴스|news/i.test(d.title) && !/릴스|Instagram/i.test(d.title));
  if (!db) throw new Error(`세미나 B 뉴스 표를 찾지 못했습니다. 그 표에 Notion 통합을 연결해 주세요. 보이는 표: ${list.map(d => d.title).join(', ') || '없음'}`);
  if (!saved) properties.setProperty('SEMINAR_B_DB_ID', db.id);
  const pick = (type, hint) => {
    const names = Object.keys(db.columns).filter(name => db.columns[name] === type);
    return names.find(name => hint.test(name)) || names[0];
  };
  return {
    id: db.id, title: db.title,
    titleKey: pick('title', /.*/),
    dateKey: pick('date', /날짜|date|발행/i),
    fileKey: pick('files', /썸네일|이미지|thumb|image/i),
    summaryKey: pick('rich_text', /요약|summary/i),
    linkKey: pick('url', /링크|url|원문|link/i) || Object.keys(db.columns).find(name => db.columns[name] === 'rich_text' && /링크|url|원문|link|id/i.test(name)),
  };
}

function readFeed() {
  const response = UrlFetchApp.fetch(NEWS_FEED, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error(`GeekNews를 가져오지 못했습니다 (HTTP ${response.getResponseCode()}).`);
  const root = XmlService.parse(response.getContentText()).getRootElement();
  const ns = root.getNamespace();
  return root.getChildren('entry', ns).map(entry => ({
    id: entry.getChildText('id', ns),
    title: entry.getChildText('title', ns).trim(),
    date: entry.getChildText('published', ns) || entry.getChildText('updated', ns) || new Date().toISOString(),
    text: (entry.getChildText('content', ns) || '').replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500),
  })).filter(item => /^https:\/\/news\.hada\.io\//.test(item.id));
}

// { probe: true } → 보이는 표와 고른 열만 돌려준다(저장 안 함).
function seminarBNews(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  if (request?.probe) {
    let table = null, error = '';
    try { table = seminarBTable(properties, token); } catch (e) { error = e.message; }
    return { table, error, databases: seminarBDatabases(token).map(d => d.title) };
  }
  const table = seminarBTable(properties, token);

  // 이미 쓴 기사는 건너뛴다(표의 링크 열 + 스크립트 속성 기록 둘 다 확인).
  const done = JSON.parse(properties.getProperty('SEMINAR_B_DONE') || '[]');
  const feed = readFeed().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  let item = null;
  for (const candidate of feed) {
    if (done.includes(candidate.id)) continue;
    if (table.linkKey) {
      const type = table.linkKey && notionRequest(token, 'get', `/databases/${table.id}`).properties[table.linkKey].type;
      const filter = type === 'url' ? { property: table.linkKey, url: { equals: candidate.id } } : { property: table.linkKey, rich_text: { equals: candidate.id } };
      if (notionRequest(token, 'post', `/databases/${table.id}/query`, { filter, page_size: 1 }).results.length) { done.push(candidate.id); continue; }
    }
    item = candidate; break;
  }
  if (!item) return { saved: false, note: '새 기사가 없습니다.' };

  // Make 때와 같은 지시: 3줄 요약 + 마지막 줄 IMAGE: 장면 묘사
  const prompt = `아래 기사 내용을 한국어 3줄 이내로 요약하세요. 각 줄은 "- "로 시작하고 한 줄에 핵심 사실만 담으세요. 제목, 머리말, 빈 줄, 출처 설명은 쓰지 마세요. 자료에 없는 내용은 추측하지 마세요. 기사 본문에 없는 수치나 예시는 넣지 마세요.

기사 제목: ${item.title}
기사 내용: ${item.text}

추가 출력: 요약 다음 줄에 "IMAGE:"로 시작하는 영어 한 줄을 쓰세요(3줄 제한에 포함되지 않음). 기사의 핵심 장면을 눈에 보이는 사물로 묘사하는 이미지 설명이어야 합니다. 회사명, 제품명, 로고, 글자, 숫자, 간판, 화면 속 문구는 넣지 마세요.`;
  const apiKey = (properties.getProperty('GEMINI_API_KEY') || '').trim();
  const result = callGemini(apiKey, TEXT_MODEL, { contents: [{ role: 'user', parts: [{ text: prompt }] }] }).map(p => p.text || '').join('').trim();
  const [head, scene = ''] = result.split('IMAGE:');
  const summary = head.trim().split('\n').map(line => line.trim()).filter(Boolean).slice(0, 3).join('\n');

  let files = [];
  const [image] = generateImages(properties, [`Simple flat wordless illustration of this scene: ${scene.trim() || item.title}`], () => 'thumbnail');
  if (image) {
    try { files = [{ name: 'thumbnail.jpg', type: 'file_upload', file_upload: { id: uploadNotionImage(token, image, 'thumbnail.jpg') } }]; }
    catch (error) { console.warn(`썸네일 업로드 실패: ${error.message}`); }
  }

  const linkType = table.linkKey ? notionRequest(token, 'get', `/databases/${table.id}`).properties[table.linkKey].type : '';
  const page = notionRequest(token, 'post', '/pages', {
    parent: { database_id: table.id },
    properties: {
      [table.titleKey]: { title: [{ type: 'text', text: { content: item.title.slice(0, 200) } }] },
      ...(table.dateKey ? { [table.dateKey]: { date: { start: new Date(item.date).toISOString() } } } : {}),
      ...(table.summaryKey ? { [table.summaryKey]: { rich_text: toNotionRichText(summary) } } : {}),
      ...(table.fileKey && files.length ? { [table.fileKey]: { files } } : {}),
      ...(linkType === 'url' ? { [table.linkKey]: { url: item.id } } : linkType === 'rich_text' ? { [table.linkKey]: { rich_text: toNotionRichText(item.id) } } : {}),
    },
  });
  done.push(item.id);
  properties.setProperty('SEMINAR_B_DONE', JSON.stringify(done.slice(-200)));
  const imageUrl = image ? `data:${image.getContentType()};base64,${Utilities.base64Encode(image.getBytes())}` : '';
  return { saved: true, title: item.title, sourceUrl: item.id, summary, notionUrl: page.url, table: table.title, imageUrl, imageWarning: IMAGE_WARNINGS[0] || '' };
}
