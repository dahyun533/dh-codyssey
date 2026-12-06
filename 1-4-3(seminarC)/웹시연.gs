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
  const passcode = properties.getProperty('DEMO_PASSCODE') || '';
  if (passcode.length < 12) throw new Error('DEMO_PASSCODE 스크립트 속성을 12자 이상으로 설정하세요.');
  if (String(request?.passcode || '') !== passcode) throw new Error('시연 암호가 올바르지 않습니다.');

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
    notionUrl = saveToNotion(properties, title, topic, result, docUrl);
  } catch (error) {
    notionError = error.message;
  }
  return { result, imageUrl: imageUrls[0], imageUrls, sectionImageUrls, docUrl, notionUrl, notionError };
}
