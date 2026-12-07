// 실시간 웹 시연용. 워크플로우.gs와 같은 Apps Script 프로젝트에 넣는다.
// 뉴스 출처와 필터는 세미나 B(1-4-2) 뉴스 요약 자동화와 같다.
const NEWS_FEED = 'https://news.hada.io/rss/news';
const NEWS_KEYWORDS = /AI|인공지능|LLM|GPT|Claude|Gemini|OpenAI|Anthropic|AGI/;
function doGet() {
  return HtmlService.createHtmlOutputFromFile('웹시연화면')
    .setTitle('SNS 콘텐츠 자동 생성 · 실시간 시연')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// Docker 화면처럼 Apps Script 밖에서 부를 때 쓰는 JSON 입구.
function doPost(e) {
  let output;
  try {
    const { action, payload } = JSON.parse(e.postData.contents);
    if (action === 'news') output = listNews();
    else if (action === 'generate') output = runDemo(payload);
    else if (action === 'categories') output = listCategories(payload);
    else if (action === 'suggest') output = suggestTopics(payload);
    else throw new Error('지원하지 않는 요청입니다.');
  } catch (error) {
    output = { error: error.message };
  }
  return ContentService.createTextOutput(JSON.stringify(output)).setMimeType(ContentService.MimeType.JSON);
}

function listNews() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get('news');
  if (cached) return JSON.parse(cached);
  const response = UrlFetchApp.fetch(NEWS_FEED, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error(`뉴스를 가져오지 못했습니다 (HTTP ${response.getResponseCode()}).`);
  const root = XmlService.parse(response.getContentText()).getRootElement();
  const ns = root.getNamespace();
  const news = root.getChildren('entry', ns).map(entry => ({
    id: entry.getChildText('id', ns),
    title: entry.getChildText('title', ns).trim(),
    published: (entry.getChildText('published', ns) || '').slice(0, 10),
    summary: (entry.getChildText('content', ns) || '')
      .replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ').replace(/\s+/g, ' ').trim(),
  })).filter(item => /^https:\/\/news\.hada\.io\//.test(item.id) && NEWS_KEYWORDS.test(`${item.title} ${item.summary}`))
    .slice(0, 10)
    .map(item => ({ ...item, summary: item.summary.slice(0, 800) }));
  const text = JSON.stringify(news);
  if (Utilities.newBlob(text).getBytes().length < 100000) cache.put('news', text, 600);
  return news;
}

function runDemo(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);

  const limits = [100, 100, 1000];
  const answers = Object.fromEntries(FIELDS.map((field, i) =>
    [field, String(request.answers?.[field] || '').trim().slice(0, limits[i])]));
  // 뉴스 내용은 브라우저가 보낸 값이 아니라 서버가 읽은 목록에서 가져온다.
  let news = null;
  if (request.newsId) {
    news = listNews().find(item => item.id === request.newsId);
    if (!news) throw new Error('선택한 뉴스를 찾지 못했습니다. 뉴스 목록을 새로 불러오세요.');
    answers[FIELDS[0]] = news.title.slice(0, 100);
    answers[FIELDS[2]] = `${answers[FIELDS[2]]}\n아래 뉴스 소개글에 있는 사실만 사용하고, 문장을 베끼지 않고 새로 쓴다. 소개글에 없는 수치·평가·사례는 만들지 않는다.\n뉴스 소개글: ${news.summary}`.trim();
  }
  const topic = answers[FIELDS[0]];
  if (!topic) throw new Error('주제를 입력하세요.');

  const folder = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID'));
  const result = generateText(properties.getProperty('GEMINI_API_KEY'), answers);
  if (news) {
    result.instagramCaption += '\n\n출처: GeekNews';
    result.blogSections.push({ heading: '출처', body: `GeekNews · ${news.title}\n${news.id}` });
  }
  const { images, sectionImages } = generateAllImages(properties, result);
  const toDataUrl = image => `data:${image.getContentType()};base64,${Utilities.base64Encode(image.getBytes())}`;
  const imageUrls = images.map(toDataUrl);
  const sectionImageUrls = sectionImages.map(toDataUrl);
  const title = `SNS 콘텐츠 · ${topic} · ${Utilities.getUuid().slice(-12)}`;
  const docUrl = saveContent(folder, title, topic, result, images, sectionImages);
  let notionUrl = '';
  let notionError = '';
  try {
    notionUrl = saveToNotion(properties, title, topic, result, docUrl, images, sectionImages, notionCategory(request.category) || (news ? 'AI 뉴스' : ''));
  } catch (error) {
    notionError = error.message;
  }
  return { result, imageUrl: imageUrls[0], imageUrls, sectionImageUrls, docUrl, notionUrl, notionError };
}

function requirePasscode(properties, passcode) {
  const expected = properties.getProperty('DEMO_PASSCODE') || '';
  if (expected.length < 12) throw new Error('DEMO_PASSCODE 스크립트 속성을 12자 이상으로 설정하세요.');
  if (String(passcode || '') !== expected) throw new Error('시연 암호가 올바르지 않습니다.');
}

// 화면의 카테고리 목록: Notion 표에 이미 있는 카테고리와 그 안의 글 수.
function listCategories(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = notionTable(properties);
  if (!table) return [];
  const counts = {};
  queryNotionDatabase(table.token, table.databaseId, {}, 500).forEach(page => {
    const name = ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name;
    if (name) counts[name] = (counts[name] || 0) + 1;
  });
  return Object.entries(counts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

function normalizeTopic(text) {
  return String(text || '').replace(/[\s\p{P}]/gu, '').toLowerCase();
}

// 주제 추천: 같은 카테고리에 이미 만든 주제를 읽고, 겹치지 않는 파생·관련·새 관점 주제를 제안한다.
function suggestTopics(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const category = notionCategory(request?.category);
  if (!category) throw new Error('카테고리를 입력하세요.');
  const hint = String(request?.hint || '').trim().slice(0, 100);
  const table = notionTable(properties);
  const existing = !table ? [] : queryNotionDatabase(table.token, table.databaseId, {
    filter: { property: NOTION_CATEGORY_COLUMN, select: { equals: category } },
    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
  }, 40).map(page => notionTopic(pageTitle(page, table.titleKey)));
  let news = [];
  if (/AI|인공지능/i.test(category)) {
    try { news = listNews().slice(0, 6).map(item => item.title); } catch (error) { console.log(`뉴스 참고 실패: ${error.message}`); }
  }
  const prompt = `SNS 콘텐츠(인스타그램, 블로그, X)로 만들 주제를 추천한다. 한국어로 쓴다.
카테고리: ${category}
이미 만든 주제(최근 순, 같은 주제를 다시 내지 않는다): ${existing.join(' / ') || '아직 없음'}
${hint ? `사용자가 적고 있는 주제(참고): ${hint}\n` : ''}${news.length ? `최근 관련 뉴스 제목(소재로 참고): ${news.join(' / ')}\n` : ''}
주제 8개를 다음 세 종류로 섞어 제안한다.
- 파생: 이미 만든 주제를 더 깊게 다루거나, 다음 단계·반대 관점·실패 사례로 이어지는 주제. 이미 만든 주제가 없으면 이 종류는 만들지 않는다.
- 관련: 같은 카테고리에서 독자가 이어서 궁금해할 이웃 주제.
- 새 관점: 질문형, 비교형, 체크리스트형처럼 형식을 달리한 주제.
각 주제는 40자 이내의 하나의 문장으로 쓰고, 'N가지'를 쓸 때 N은 최대 7로 한다. 광고 문구와 과장은 쓰지 않는다.
reason에는 왜 이 주제를 추천하는지 30자 이내로 쓴다.`;
  const parts = callGemini(properties.getProperty('GEMINI_API_KEY'), TEXT_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: { topics: { type: 'array', minItems: 6, maxItems: 10, items: {
          type: 'object',
          properties: { topic: { type: 'string' }, kind: { type: 'string', enum: ['파생', '관련', '새 관점'] }, reason: { type: 'string' } },
          required: ['topic', 'kind', 'reason'],
        } } },
        required: ['topics'],
      },
    },
  });
  const seen = new Set([...existing, hint].map(normalizeTopic));
  const suggestions = [];
  JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join('')).topics.forEach(item => {
    const topic = String(item.topic || '').trim().slice(0, 100);
    const key = normalizeTopic(topic);
    if (!key || seen.has(key)) return;
    seen.add(key);
    suggestions.push({ topic, kind: item.kind, reason: String(item.reason || '').trim().slice(0, 60) });
  });
  return suggestions.slice(0, 8);
}
