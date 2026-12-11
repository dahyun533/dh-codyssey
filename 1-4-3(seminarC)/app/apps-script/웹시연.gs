// 웹 앱 요청 처리(뉴스·생성·카테고리·추천·릴스·작성 엔진). 로블록스 추천은 2026-12-09에 1-3-1 워크플로로 넘겨 여기서 뺐다. 워크플로우.gs와 같은 Apps Script 프로젝트에 넣는다.
// 뉴스 출처와 필터는 세미나 B(1-4-2) 뉴스 요약 자동화와 같다.
const NEWS_FEED = 'https://news.hada.io/rss/news';
const NEWS_KEYWORDS = /AI|인공지능|LLM|GPT|Claude|Gemini|OpenAI|Anthropic|AGI/;
// 웹 앱의 JSON 입구. studio.html(Docker·GitHub Pages), n8n, 구독 CLI 작성 서비스가 모두 여기로 요청한다.
// (예전 Apps Script 자체 시연 화면 doGet/웹시연화면.html은 studio.html로 대체되어 지웠다.)
function doPost(e) {
  let output;
  try {
    const { action, payload } = JSON.parse(e.postData.contents);
    var request = payload;
    chooseTable(payload); // Hacker News 글은 새 표, 예전 글은 예전 표
    addUsageFrom(payload?.usage); // 작성 서비스가 앞 단계(채점 등)에서 받아 둔 Gemini 사용량
    if (action === 'news') output = listNews();
    else if (action === 'generate') output = runDemo(payload);
    else if (action === 'categories') output = listCategories(payload);
    else if (action === 'suggest') output = suggestTopics(payload);
    else if (action === 'experiment') output = runExperiment(payload);     // 5단계 비교 실험
    else if (action === 'notionOverview') output = writeNotionOverview(payload); // 제출용: 프로젝트 개요·작업 과정 요약 페이지
    else if (action === 'reelsQueue') output = listReelsQueue(payload);    // 7단계 릴스 대기열
    else if (action === 'storyboard') output = makeStoryboard(payload);    // 7단계 스토리보드
    else if (action === 'attachVideo') output = attachVideo(payload);      // 7단계 영상 첨부
    else if (action === 'reelsStatus') output = setReelsStatus(payload);   // 7단계 상태 변경
    else if (action === 'doneReels') output = listDoneReels(payload);       // 인스타 업로드용 완성 릴스 목록
    else if (action === 'fixNewsSource') output = fixNewsSource(payload);   // 예전 AI 뉴스 글 출처 손질
    else if (action === 'seminarBNews') output = seminarBNews(payload);     // 세미나 B 뉴스 요약(예전 Make 아침 7시) → 세미나 B Notion 표
    else if (action === 'recordReel') output = recordReel(payload);         // 원래 글 Instagram 링크 + 릴스 모음에 기록
    else if (action === 'postLink') output = setPostLink(payload);          // 글별 게시 링크(Instagram·Blog·X) 넣기
    else if (action === 'migrateWriter') output = migrateWriter(payload);  // Writer 열 → '토큰'·'작성 시간(초)' 열로 옮기고 Writer 삭제
    else if (action === 'reelRow') output = addReelRow(payload);           // 글 없이 만든 릴스를 올릴 때 표에 새 줄 만들기
    else if (action === 'attachCards') output = attachCards(payload);     // 카드뉴스 사진 → Notion(+ 인스타용 임시 주소)
    else if (action === 'rowContent') output = rowContent(payload);       // 있는 줄 읽기(카드뉴스 다시 만들기) / caption:true면 인스타 캡션만 새 규칙으로 다시 쓰기
    else if (action === 'rowFix') output = rowFix(payload);       // 예전 줄 손보기(블로그 마무리 섹션·X 글)
    else if (action === 'prompt') output = writerPrompt(payload);          // 구독 CLI 작성: 프롬프트 받기
    else if (action === 'review') output = writerReview(payload);          // 구독 CLI 작성: 채점
    else if (action === 'publish') output = writerPublish(payload);        // 구독 CLI 작성: 이미지·Notion 저장
    else if (action === 'notionCategories') output = manageNotionCategories(payload); // 카테고리 정리(목록/변경)
    else if (action === 'draft') output = writerDraft(payload);
    else if (action === 'studioFeed') output = studioFeed(payload);       // 새 시연 화면: Notion 최근 글 목록
    else if (action === 'studioItem') output = studioItem(payload);       // 새 시연 화면: 한 줄의 글·카드뉴스·영상·스토리보드
    else if (action === 'studioLink') output = setStudioLink(payload);
    else if (action === 'comparePage') output = makeComparePage(payload); // 같은 주제 글 여러 개(A/B 톤 등)를 한 페이지에서 비교
    else if (action === 'relayoutRow') output = relayoutRow(payload);      // 이미 있는 줄을 새 본문 모양으로            // Gemini 글만(저장 없이): 이미지를 CLI로 만들 때
    else throw new Error('지원하지 않는 요청입니다.');
  } catch (error) {
    output = { error: error.message };
  }
  settleUsage(output, typeof request === 'undefined' ? null : request);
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
  return createContent(properties, demoJob(request));
}

// 화면·n8n·작성 엔진이 보낸 요청을 생성 작업으로 바꾼다(입력 길이 제한, 뉴스는 서버가 읽은 목록에서).
function demoJob(request) {
  const limits = [100, 100, 1000];
  const answers = Object.fromEntries(FIELDS.map((field, i) =>
    [field, String(request.answers?.[field] || '').trim().slice(0, limits[i])]));
  // 뉴스 내용은 브라우저가 보낸 값이 아니라 서버가 읽은 목록에서 가져온다.
  let news = null;
  if (isHnNews(request)) news = hnNews(request);
  else if (request.newsId) {
    news = listNews().find(item => item.id === request.newsId)
      // 피드(최신 10개)에서 빠진 예전 기사를 다시 쓸 때는 부른 쪽이 제목·소개글을 준다(GeekNews 페이지는 자동 요청을 막는다).
      || (/^https:\/\/news\.hada\.io\/topic\?id=\d+$/.test(request.newsId) && request.newsTitle && request.newsSummary
        ? { id: request.newsId, title: String(request.newsTitle).slice(0, 200), published: '', summary: String(request.newsSummary).slice(0, 1500) } : null);
    if (!news) throw new Error('선택한 뉴스를 찾지 못했습니다. 뉴스 목록을 새로 불러오세요.');
  }
  if (news) {
    answers[FIELDS[0]] = news.title.slice(0, 100);
    answers[FIELDS[2]] = `${answers[FIELDS[2]]}\n아래 뉴스 소개글에 있는 사실만 사용하고, 문장을 베끼지 않고 새로 쓴다. 소개글에 없는 수치·평가·사례는 만들지 않는다.\n뉴스 소개글: ${news.summary}`.trim();
  }
  if (!answers[FIELDS[0]]) throw new Error('주제를 입력하세요.');
  return {
    answers, news, mode: ['zero', 'static', 'dynamic'].includes(request.mode) ? request.mode : 'dynamic', channels: normalizeChannels(request.channels),
    tone: normalizeTone(request.tone),
    category: news ? (isHnNews(request) ? HN_CATEGORY : 'Geek News') : notionCategory(request.category), // 해커뉴스 글은 '해커뉴스', 예전 GeekNews 글은 'Geek News'
  };
}

// Hacker News 글: 제목·소개글은 작성 서비스(writer/hn.js)가 원문을 읽고 정리해 보낸다.
function hnNews(request) {
  const https = value => (/^https:\/\/[^\s<>"]+$/.test(String(value || '')) ? String(value).slice(0, 1000) : '');
  const id = https(request.newsId);
  const title = String(request.newsTitle || '').trim().slice(0, 200);
  const summary = String(request.newsSummary || '').trim().slice(0, 1500);
  if (!id || !title || !summary) throw new Error('Hacker News 글은 제목과 소개글이 필요합니다(작성 서비스에서 만드세요).');
  const hnUrl = /^https:\/\/news\.ycombinator\.com\/item\?id=\d+$/.test(id) ? id : '';
  const article = https(String(request.newsUrl || '').replace(/^http:/, 'https:')) && String(request.newsUrl).slice(0, 1000) || (hnUrl ? '' : id);
  const when = String(request.publishedLine || '').trim(); // 작성 서비스(writer.js publishedLine)가 원문에서 읽은 발행 일시
  return { id, title, summary, published: /^(발행 일시|발행일|해커뉴스 게시 일시): [\d년월일시분한국간 ()]+$/.test(when) ? when : '', hnUrl, articleUrl: article === hnUrl ? '' : article, geekUrl: /^https:\/\/news\.hada\.io\/topic\?id=\d+$/.test(request.geekUrl || '') ? request.geekUrl : '' };
}
// 출처 표시: 원문 사이트 이름을 먼저, 어디서 찾았는지(Hacker News)를 뒤에. GeekNews는 같은 글이 있을 때 참고 링크만.
function newsSource(news) {
  if (!news.hnUrl && !news.articleUrl) return { caption: '출처: GeekNews', blog: `GeekNews · ${news.title}\n${news.id}` };
  const host = (news.articleUrl.match(/^https?:\/\/(?:www\.)?([^\/]+)/) || [])[1] || '';
  return {
    caption: [`출처: ${[host, news.hnUrl ? 'Hacker News' : ''].filter(Boolean).join(' · ')}`, news.articleUrl ? `원문: ${news.articleUrl}` : '', news.hnUrl ? `해커뉴스: ${news.hnUrl}` : '', `제목: ${news.title}`, news.published].filter(Boolean).join('\n'), // 캡션 끝: 출처 → 원문 링크 → 해커뉴스 링크 → 제목 → 발행 일시 → 해시태그
    blog: [host ? `${host} · ${news.title}\n${news.articleUrl}` : news.title, news.hnUrl ? `Hacker News ${news.hnUrl}` : '', news.geekUrl ? `한국어 요약(GeekNews) ${news.geekUrl}` : ''].filter(Boolean).join('\n'),
  };
}

// 글 생성(5단계 퓨샷·채점) → 이미지 → Notion 저장까지 한 번에 한다. 웹 화면, n8n, 로블록스가 함께 쓴다.
// Google Docs 저장은 2026-12-07에 끊었다(Notion에만 저장). 1단계 Google Forms → Docs 흐름(워크플로우.gs)은 그대로 둔다.
// job: { answers, category, news, mode, heroImages(대표 이미지 대신 쓸 Blob), extraBlocks, sourceNote,
//        written({output, review}: 구독 CLI가 이미 쓴 글), writer(엔진 정보), images({hero, sections}: CLI가 만든 이미지) }
function createContent(properties, job) {
  const answers = job.answers;
  const topic = answers[FIELDS[0]];
  const { output: result, review } = job.written || generateReviewed(properties.getProperty('GEMINI_API_KEY'), answers, {
    mode: ['zero', 'static', 'dynamic'].includes(job.mode) ? job.mode : 'dynamic', category: job.category, isNews: !!job.news, channels: job.channels,
    tone: job.tone,
  });
  const channels = channelsOf(result);
  const news = job.news;
  if (news) {
    if (channels.includes('instagram')) result.instagramCaption += `\n\n${newsSource(news).caption}`; // 원문·해커뉴스 링크를 각각 적는다(2026-12-11 사용자 결정). 인스타에서는 눌리지 않고 글자로 보인다
    if (channels.includes('blog')) result.blogSections.push({ heading: '출처', body: newsSource(news).blog, imagePrompt: '' });
  }
  if (job.sourceNote) {
    if (channels.includes('instagram')) result.instagramCaption += `\n\n${job.sourceNote.caption}`;
    if (channels.includes('blog')) result.blogSections.push({ heading: '출처', body: job.sourceNote.blog, imagePrompt: '' });
  }
  const generated = job.images || generateAllImages(properties, { ...result, blogSections: result.blogSections.filter(s => s.imagePrompt) });
  const images = job.heroImages?.length ? job.heroImages : generated.images;
  const sectionImages = generated.sectionImages;
  const toDataUrl = image => `data:${image.getContentType()};base64,${Utilities.base64Encode(image.getBytes())}`;
  const imageUrls = images.map(toDataUrl);
  const sectionImageUrls = sectionImages.map(image => (image ? toDataUrl(image) : ''));
  const title = `SNS 콘텐츠 · ${job.titleTag ? `${job.titleTag} ` : ''}${topic} · ${Utilities.getUuid().slice(-12)}`;
  const docUrl = '';
  let notion = null;
  let notionError = '';
  try {
    notion = saveToNotion(properties, title, topic, result, docUrl, images, sectionImages, job.category, {
      review, extraBlocks: job.extraBlocks, writer: job.writer || { engine: 'gemini', model: TEXT_MODEL, image: 'cloudflare' },
      textAi: textAiLabel(job.writer), imageAi: imageAiLabel(job), tone: job.tone, sourceUrl: news?.id || '', hnUrl: news?.hnUrl, articleUrl: news?.articleUrl, geekUrl: news?.geekUrl,
    });
  } catch (error) {
    notionError = error.message;
  }
  return {
    result, review, imageUrl: imageUrls[0] || '', imageUrls, sectionImageUrls, docUrl, imageWarning: IMAGE_WARNINGS.join(' / '),
    notionUrl: notion?.url || '', notionPageId: notion?.id || '', notionError, tone: TONES[normalizeTone(job.tone)], title: notionHeadline(title), category: job.category,
  };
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

// 제출용 Notion 페이지: 데이터베이스 맨 위에 '프로젝트 개요 · 작업 과정 요약' 한 줄을 만든다(같은 제목이 있으면 보관하고 새로 만든다).
// payload.sections = [{ heading, lines: ['- 목록', '보통 문단'] }]
function writeNotionOverview(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = notionTable(properties);
  if (!table) throw new Error('NOTION_TOKEN과 NOTION_PARENT_ID(데이터베이스)를 설정하세요.');
  const { token, databaseId, titleKey } = table;
  const title = String(request.title || '📌 프로젝트 개요 · 작업 과정 요약').slice(0, 100);
  const old = notionRequest(token, 'post', `/databases/${databaseId}/query`, { filter: { property: titleKey, title: { equals: title } }, page_size: 10 }).results || [];
  old.forEach(page => notionRequest(token, 'patch', `/pages/${page.id}`, { archived: true }));
  const blocks = [];
  (request.sections || []).slice(0, 30).forEach(section => {
    blocks.push(notionBlock('heading_2', String(section.heading || '').slice(0, 200)));
    (section.lines || []).slice(0, 60).forEach(line => {
      const text = String(line || '');
      if (text.startsWith('- ')) blocks.push(notionBlock('bulleted_list_item', text.slice(2)));
      else if (/^\d+\. /.test(text)) blocks.push(notionBlock('numbered_list_item', text.replace(/^\d+\. /, '')));
      else if (text.trim()) blocks.push(notionBlock('paragraph', text));
    });
  });
  const page = notionRequest(token, 'post', '/pages', { parent: { database_id: databaseId }, icon: { type: 'emoji', emoji: '📌' },
    properties: { [titleKey]: { title: toNotionRichText(title) } }, children: blocks.slice(0, 100) });
  appendNotionBlocks(token, page.id, blocks, 100);
  return { url: page.url, archived: old.length, blocks: blocks.length };
}

// 카테고리 정리: changes가 없으면 전체 글의 제목·카테고리 목록을, 있으면 [{pageId, category}]대로 바꾼다.
function manageNotionCategories(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = notionTable(properties);
  if (!table) throw new Error('Notion 표 설정이 없습니다.');
  if (!Array.isArray(request.changes)) {
    return queryNotionDatabase(table.token, table.databaseId, { sorts: [{ timestamp: 'created_time', direction: 'ascending' }] }, 500).map(page => ({
      pageId: page.id, title: notionTopic(pageTitle(page, table.titleKey)), created: page.created_time,
      category: ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '',
    }));
  }
  let done = 0;
  request.changes.slice(0, 200).forEach(({ pageId, category }) => {
    const name = notionCategory(category);
    if (!pageId || !name) return;
    notionRequest(table.token, 'patch', `/pages/${pageId}`, { properties: { [NOTION_CATEGORY_COLUMN]: { select: { name } } } });
    done++;
    Utilities.sleep(350);
  });
  return { done };
}
