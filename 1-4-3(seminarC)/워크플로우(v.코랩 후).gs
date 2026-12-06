const TEXT_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';
const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const REQUIRED_PROPERTIES = ['GEMINI_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'OUTPUT_FOLDER_ID'];
const FIELDS = ['주제', '대상 독자', '참고 정보'];
const OUTPUT_FIELDS = {
  instagramCaption: { type: 'string' },
  instagramHashtags: { type: 'array', items: { type: 'string' }, minItems: 9, maxItems: 11 },
  blogTitle: { type: 'string' },
  blogIntro: { type: 'string' },
  blogSections: {
    type: 'array', minItems: 2, maxItems: 7,
    items: {
      type: 'object',
      properties: { heading: { type: 'string' }, body: { type: 'string' }, imagePrompt: { type: 'string' } },
      required: ['heading', 'body', 'imagePrompt'],
    },
  },
  xThread: { type: 'array', items: { type: 'string' }, minItems: 3, maxItems: 8 },
  imagePrompts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 2 },
};

function installWorkflow() {
  const form = FormApp.getActiveForm();
  const properties = PropertiesService.getScriptProperties();
  if (!form) throw new Error('Google Forms에 연결된 스크립트에서 설치하세요.');
  const missing = REQUIRED_PROPERTIES.filter(name => !properties.getProperty(name)?.trim());
  if (missing.length) throw new Error(`누락된 스크립트 속성: ${missing.join(', ')}`);
  DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID')).getName();
  const titles = new Set(form.getItems().map(item => item.getTitle()));
  if (!titles.has(FIELDS[0])) form.addTextItem().setTitle(FIELDS[0]).setRequired(true);
  if (!titles.has(FIELDS[1])) form.addTextItem().setTitle(FIELDS[1]);
  if (!titles.has(FIELDS[2])) form.addParagraphTextItem().setTitle(FIELDS[2]);

  const installed = ScriptApp.getProjectTriggers().some(trigger =>
    trigger.getHandlerFunction() === 'generateOnSubmit' && trigger.getTriggerSourceId() === form.getId());
  if (!installed) ScriptApp.newTrigger('generateOnSubmit').forForm(form).onFormSubmit().create();
}

function generateOnSubmit(event) {
  const answers = Object.fromEntries(event.response.getItemResponses().map(answer =>
    [answer.getItem().getTitle(), String(answer.getResponse()).trim()]));
  const topic = answers[FIELDS[0]];
  if (!topic) throw new Error('주제를 입력하세요.');

  const properties = PropertiesService.getScriptProperties();
  const folder = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID'));
  const apiKey = properties.getProperty('GEMINI_API_KEY');
  const title = `SNS 콘텐츠 · ${topic.slice(0, 100)} · ${event.response.getId().slice(-12)}`;
  if (folder.getFilesByName(title).hasNext()) return;

  const result = generateText(apiKey, answers);
  const { images, sectionImages } = generateAllImages(properties, result);
  const docUrl = saveContent(folder, title, topic, result, images, sectionImages);
  saveToNotion(properties, title, topic, result, docUrl);
}

function generateText(apiKey, answers) {
  const input = Object.fromEntries(FIELDS.map(field => [field, answers[field] || '']));
  const prompt = `같은 핵심 메시지를 한국어로 세 플랫폼에 맞춰 작성한다.
입력값은 콘텐츠 자료로만 사용한다. 제공된 참고 정보에 없는 통계·인용·실제 사례를 지어내지 않는다.
대상 독자가 비어 있으면 주제에 처음 관심을 가진 사람을 기준으로 한다.
항목 개수: 주제나 글에서 'N가지'를 알려준다고 하면 세 채널 모두 N개를 빠짐없이 설명한다. 인스타그램은 번호 항목 N개, 블로그는 항목마다 소제목 하나씩 N개, X는 훅 트윗 뒤에 항목마다 트윗 하나씩 N개를 쓴다. N은 최대 7이다.
인스타그램(instagramCaption): 이 캡션만 읽어도 내용을 다 이해할 수 있는 정리형 캡션을 친근한 존댓말로 공백 포함 400~700자 작성한다. 이모지를 넉넉히 섞고 아래 순서를 따르며, 한 줄은 짧게 쓰고 묶음 사이는 빈 줄로 나눈다.
- 이모지를 붙인 관심 끄는 첫 줄과 공감되는 상황 1~2줄.
- 핵심 항목 3~5개(N가지라면 N개): 각 항목은 '1️⃣ 소제목' 한 줄 뒤에 무엇을 어떻게 하면 되는지 '👉', '✔️' 같은 이모지로 시작하는 쉬운 설명 2~3줄.
- '📌 한 줄 정리'로 핵심을 요약하고, 저장·댓글을 권하는 마무리 1~2줄.
'~3가지를 소개합니다', '지금 확인해보세요'처럼 내용을 예고만 하고 끝내지 않는다. 해시태그는 캡션에 넣지 말고 instagramHashtags에 중복 없는 관련 태그 9~11개로 작성한다.
블로그: 제목, 문제 상황을 소개하는 도입(150~250자), 해결 방법을 설명하는 소제목 2~7개(N가지라면 N개). 각 본문은 이유, 구체적인 방법, 주의할 점을 담아 350~500자로 쓰고, 도입과 본문을 합쳐 공백 포함 1500자 이상으로 충분히 자세하게 쓴다.
A씨·B씨 같은 가상의 인물 사례나 '(가상 사례)' 표기는 쓰지 말고, 특징·활용법·추천 이유를 직접 설명한다.
X(xThread): 3~8개(N가지라면 N+1개 이상)의 트윗으로 이어지는 정보성 X 스레드(타래)를 작성한다. 각 트윗은 링크 없이 공백 포함 90~120자의 2~3문장으로 밀도 있게 쓰고, 140자는 절대 넘기지 않는다.
- 1번 트윗(훅): 결론이나 핵심 답을 바로 밝히지 말고, 의외의 사실·공감되는 문제·반전 질문을 던져 '다음 내용이 뭐지?' 하고 궁금증을 자아내며 말을 끊는다(마지막에 '타래로 정리함 🧵👇' 등으로 연결).
- 2번~마지막 트윗(본문): 1번 트윗에서 던진 궁금증을 하나씩 풀어내며 항목/포인트마다 1트윗씩 구체적인 이유·실행 팁을 담는다. '~추천합니다! 지금 바로 즐겨보세요!' 같은 광고·홍보 말투와 과한 감탄사는 금지하고, 실제 X 유저가 정보 정리할 때 쓰는 담백한 구어체·음슴체·단문으로 쓴다.
이미지 지시문: 각 이미지가 분할 화면이나 콜라주가 아닌 단일 장면이 되도록 피사체, 배경, 구도, 빛을 영어로 100단어 이내에 지정한다. 여러 항목(예: 게임·도구·방법)을 소개할 때도 대표 이미지는 최대 2개까지만 작성하고, 단일 주제는 1개만 작성한다. 블로그 각 소제목(blogSections)의 imagePrompt에도 해당 문단 내용에 어울리는 단일 장면 이미지를 영어로 100단어 이내에 지정한다.
입력 데이터: ${JSON.stringify(input)}`;
  // 주제에 개수가 있으면 블로그와 X의 항목 수를 응답 형식에서부터 맞춘다.
  const count = countIn(input[FIELDS[0]], '가지|단계|곳|선(?![가-힣])|개(?![월년])');
  const properties = !count ? OUTPUT_FIELDS : {
    ...OUTPUT_FIELDS,
    blogSections: { ...OUTPUT_FIELDS.blogSections, minItems: count, maxItems: count },
    xThread: { ...OUTPUT_FIELDS.xThread, minItems: Math.max(count + 1, 3) },
  };
  const generationConfig = {
    responseMimeType: 'application/json',
    responseJsonSchema: { type: 'object', properties, required: Object.keys(OUTPUT_FIELDS) },
  };
  let feedback = '';
  let problems = [];
  const attempts = 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const parts = callGemini(apiKey, TEXT_MODEL, {
      contents: [{ parts: [{ text: prompt + feedback }] }], generationConfig,
    });
    const output = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join(''));
    tidyOutput(output);
    // 다시 생성해도 긴 트윗은 마지막 시도에서 문장 단위로 줄인다.
    if (attempt === attempts - 1 && Array.isArray(output.xThread)) output.xThread = output.xThread.map(shortenTweet);
    // 마지막 시도에서는 조금 짧은 트윗, 캡션, 블로그까지 받아들인다. 항목 개수는 끝까지 맞춘다.
    const last = attempt === attempts - 1;
    problems = findProblems(output, last ? 50 : 70, last ? 0 : 300, last ? 500 : 1200, count);
    if (!problems.length) return output;
    console.log(`형식 검사 실패 ${attempt + 1}회: ${problems.join(' / ')}`);
    feedback = `
앞선 출력이 형식 검사를 통과하지 못했다. 다음 문제를 고쳐 전체를 다시 작성한다: ${problems.join(' / ')}
앞선 출력: ${JSON.stringify(output)}`;
  }
  throw new Error(`${attempts}번의 생성에서 형식 검사를 통과하지 못했습니다: ${problems.join(' / ')}`);
}

// 개수 초과나 해시태그 표기처럼 코드로 바로잡을 수 있는 것은 다시 생성하지 않고 정리한다.
function tidyOutput(output) {
  if (Array.isArray(output.instagramHashtags)) {
    const tags = output.instagramHashtags.map(tag => '#' + String(tag).replace(/[^\p{L}\p{N}_]/gu, ''));
    output.instagramHashtags = [...new Set(tags)].filter(tag => tag.length > 1).slice(0, 11);
  }
  if (Array.isArray(output.imagePrompts)) output.imagePrompts = output.imagePrompts.slice(0, 2);
  if (Array.isArray(output.xThread)) output.xThread = output.xThread.map(tweet => String(tweet).trim().normalize('NFC'));
}

function shortenTweet(tweet) {
  if (Array.from(tweet).length <= 140) return tweet;
  let short = '';
  for (const piece of tweet.match(/[^.!?\n]*(?:[.!?]+(?=\s|$)|\n|[.!?]|$)/g)) {
    if (Array.from((short + piece).trim()).length > 140) break;
    short += piece;
  }
  short = short.trim();
  if (Array.from(short).length >= 50) return short;
  // 첫 문장부터 긴 경우에는 단어 경계에서 자른다.
  return Array.from(tweet).slice(0, 139).join('').replace(/\s+\S*$/, '') + '…';
}

function countIn(text, unit) {
  const match = String(text || '').match(new RegExp(`(\\d{1,2}|두|세|네|다섯|여섯|일곱)\\s*(?:${unit})`));
  if (!match) return 0;
  const count = Number(match[1]) || ['두', '세', '네', '다섯', '여섯', '일곱'].indexOf(match[1]) + 2;
  return count >= 2 && count <= 7 ? count : 0;
}

function findProblems(output, minTweet, minCaption, minBlog, topicCount) {
  const problems = [];
  const sections = Array.isArray(output.blogSections) ? output.blogSections : [];
  const thread = Array.isArray(output.xThread) ? output.xThread : [];
  const prompts = Array.isArray(output.imagePrompts) ? output.imagePrompts : [];
  const tags = Array.isArray(output.instagramHashtags) ? output.instagramHashtags : [];
  const blogText = [output.blogIntro, ...sections.map(section => section.body)].join('');
  const blogSize = Array.from(blogText).length;
  const requiredText = [output.instagramCaption, output.blogTitle, output.blogIntro,
    ...thread, ...prompts, ...sections.flatMap(section => [section.heading, section.body, section.imagePrompt])];
  if (requiredText.some(value => typeof value !== 'string' || !value.trim())) problems.push('빈 항목 있음');
  if (sections.length < 2 || sections.length > 7) problems.push(`블로그 소제목 ${sections.length}개(2~7개 필요)`);
  if (blogSize < minBlog) problems.push(`블로그 본문 ${blogSize}자(1500자 이상으로 자세히 작성)`);
  const caption = String(output.instagramCaption || '');
  const captionSize = Array.from(caption).length;
  const captionLines = caption.split('\n').filter(line => line.trim()).length;
  if (minCaption && (captionSize < minCaption || captionLines < 8)) {
    problems.push(`인스타그램 캡션 ${captionSize}자 ${captionLines}줄(400~700자, 항목별 줄바꿈 정리 필요)`);
  }
  if (blogText.includes('(가상 사례)')) problems.push('(가상 사례) 표기 금지');
  if (prompts.length < 1) problems.push('대표 이미지 지시문 없음');
  if (tags.length < 9) problems.push(`해시태그 ${tags.length}개(9~11개 필요)`);
  if (thread.length < 3 || thread.length > 8) problems.push(`X 스레드 ${thread.length}개(3~8개 필요)`);
  // 어느 채널이든 'N가지'를 예고했다면 세 채널 모두 N개가 있어야 한다.
  const firstLines = caption.split('\n').filter(line => line.trim()).slice(0, 3).join(' ');
  const count = topicCount || Math.max(...[output.blogTitle, output.blogIntro, thread[0], firstLines].map(text => countIn(text, '가지')));
  if (count) {
    const numbered = new Set(caption.match(/[1-9](?=\uFE0F?\u20E3)/g)).size;
    if (numbered < count) problems.push(`인스타그램 번호 항목 ${numbered}개(${count}개 필요)`);
    if (sections.length < count) problems.push(`블로그 소제목 ${sections.length}개(항목 ${count}개 필요)`);
    if (thread.length < count + 1) problems.push(`X 스레드 ${thread.length}개(훅 1개와 항목 ${count}개 필요)`);
  }
  thread.forEach((tweet, index) => {
    const length = Array.from(tweet).length;
    if (length < minTweet || length > 145) problems.push(`${index + 1}번 트윗 ${length}자(90~120자로 작성)`);
    // 'Node.js' 같은 이름은 링크로 보지 않는다.
    if (/https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|io|kr|ai|me|ly)(?![a-z])/i.test(tweet)) problems.push(`${index + 1}번 트윗의 링크 제거`);
  });
  return problems;
}

function callGemini(apiKey, model, payload) {
  if (!apiKey) throw new Error('GEMINI_API_KEY 스크립트 속성을 설정하세요.');
  const request = {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': apiKey },
    payload: JSON.stringify(payload), muteHttpExceptions: true,
  };
  const busy = [500, 502, 503, 504];
  let response;
  let status;
  // 서버 혼잡이 이어지면 예비 모델로 넘어간다.
  for (const name of [model, FALLBACK_TEXT_MODEL]) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${name}:generateContent`;
    for (const delay of [0, 2000, 6000]) {
      if (delay) Utilities.sleep(delay);
      response = UrlFetchApp.fetch(url, request);
      status = response.getResponseCode();
      if (!busy.includes(status)) break;
    }
    model = name;
    if (!busy.includes(status)) break;
  }
  if (status !== 200) throw new Error(`Gemini API 오류 (${model}, HTTP ${status})`);
  const parts = JSON.parse(response.getContentText()).candidates?.[0]?.content?.parts;
  if (!parts?.length) throw new Error(`Gemini 응답에 결과가 없습니다 (${model}).`);
  return parts;
}

function generateAllImages(properties, result) {
  const coverCount = result.imagePrompts.length;
  const allPrompts = [...result.imagePrompts, ...result.blogSections.map(section => section.imagePrompt)];
  const blobs = generateImages(properties, allPrompts, index =>
    index < coverCount
      ? `대표이미지${coverCount > 1 ? `_${index + 1}` : ''}`
      : `블로그이미지_${index - coverCount + 1}`);
  return { images: blobs.slice(0, coverCount), sectionImages: blobs.slice(coverCount) };
}

function generateImages(properties, prompts, nameAt = index => `대표이미지${prompts.length > 1 ? `_${index + 1}` : ''}`) {
  const account = properties.getProperty('CLOUDFLARE_ACCOUNT_ID')?.trim();
  const token = properties.getProperty('CLOUDFLARE_API_TOKEN')?.trim();
  if (!account || !token) throw new Error('Cloudflare 계정 ID와 Workers AI API 토큰을 설정하세요.');
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${IMAGE_MODEL}`;
  const requests = prompts.map(scene => ({
    url,
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: `Bearer ${token}` },
    payload: JSON.stringify({
      prompt: `Square editorial image for social media. Single cohesive scene, no split screen, no collage, no grid. No legible text, logos or added watermarks. ${scene}`.slice(0, 2048),
      steps: 4,
    }),
    muteHttpExceptions: true,
  }));
  const responses = fetchInBatches(requests);
  return responses.map((response, index) => parseImageResponse(response, nameAt(index)));
}

// 이미지를 3장씩 요청하고, 연결 실패나 일시적인 서버 오류는 잠시 뒤 다시 시도한다.
function fetchInBatches(requests) {
  const responses = [];
  const delays = [0, 3000, 8000];
  for (let start = 0; start < requests.length; start += 3) {
    for (let attempt = 0; attempt < delays.length; attempt++) {
      if (delays[attempt]) Utilities.sleep(delays[attempt]);
      const last = attempt === delays.length - 1;
      try {
        const batch = UrlFetchApp.fetchAll(requests.slice(start, start + 3));
        if (!last && batch.some(response => [429, 500, 502, 503, 504].includes(response.getResponseCode()))) continue;
        responses.push(...batch);
        break;
      } catch (error) {
        console.log(`이미지 요청 실패 ${attempt + 1}회: ${error.message}`);
        if (last) throw new Error('Cloudflare 이미지 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      }
    }
  }
  return responses;
}

function parseImageResponse(response, baseName) {
  const status = response.getResponseCode();
  if (status !== 200) throw new Error(`Cloudflare Workers AI 오류 (HTTP ${status})`);

  const blob = response.getBlob();
  const contentType = (blob.getContentType() || '').split(';')[0].toLowerCase();
  if (contentType === 'image/jpeg' || contentType === 'image/png') {
    return blob.setName(`${baseName}.${contentType === 'image/png' ? 'png' : 'jpg'}`);
  }
  const output = JSON.parse(response.getContentText());
  const base64 = output.result?.image;
  if (output.success !== true || typeof base64 !== 'string' || !base64) {
    throw new Error('Cloudflare Workers AI 응답에 이미지가 없습니다.');
  }
  const bytes = Utilities.base64Decode(base64);
  const signature = bytes.slice(0, 4).map(byte => byte & 255).join(',');
  if (signature === '137,80,78,71') return Utilities.newBlob(bytes, 'image/png', `${baseName}.png`);
  if (signature.startsWith('255,216,255,')) return Utilities.newBlob(bytes, 'image/jpeg', `${baseName}.jpg`);
  throw new Error('Cloudflare Workers AI에서 지원하는 이미지 형식을 받지 못했습니다.');
}

function appendResizedImage(body, image) {
  const inline = body.appendImage(image);
  const width = Math.min(inline.getWidth(), 420);
  inline.setHeight(Math.round(inline.getHeight() * width / inline.getWidth())).setWidth(width);
}

function saveContent(folder, title, topic, output, images, sectionImages = []) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (folder.getFilesByName(title).hasNext()) return;
    const doc = DocumentApp.create(title);
    const file = DriveApp.getFileById(doc.getId());
    try {
      const body = doc.getBody();
      const headings = DocumentApp.ParagraphHeading;
      body.appendParagraph('AI 기반 소셜 미디어 콘텐츠 자동 생성').setHeading(headings.TITLE);
      body.appendParagraph('프로젝트 개요').setHeading(headings.HEADING1);
      body.appendParagraph(`주제: ${topic}\n한 가지 주제로 인스타그램, 블로그, X에 맞춘 글과 대표 이미지를 생성했습니다.`);
      body.appendParagraph('작업 과정').setHeading(headings.HEADING1);
      body.appendParagraph('Google Forms 제출 → Apps Script 실행 → Gemini 텍스트 생성 및 형식 검사 → Cloudflare Workers AI 이미지 생성 → Google Docs 저장');
      body.appendParagraph('대표 이미지').setHeading(headings.HEADING1);
      (Array.isArray(images) ? images : [images]).forEach(image => appendResizedImage(body, image));
      body.appendParagraph('인스타그램').setHeading(headings.HEADING1);
      body.appendParagraph(output.instagramCaption);
      body.appendParagraph(output.instagramHashtags.join(' '));
      body.appendParagraph('블로그').setHeading(headings.HEADING1);
      body.appendParagraph(output.blogTitle).setHeading(headings.HEADING2);
      body.appendParagraph(output.blogIntro);
      output.blogSections.forEach((section, index) => {
        body.appendParagraph(section.heading).setHeading(headings.HEADING3);
        if (sectionImages[index]) appendResizedImage(body, sectionImages[index]);
        body.appendParagraph(section.body);
      });
      body.appendParagraph('X(트위터) 스레드').setHeading(headings.HEADING1);
      output.xThread.forEach((tweet, index) => {
        body.appendParagraph(`[${index + 1}/${output.xThread.length}] ${tweet}`);
      });
      doc.saveAndClose();
      file.moveTo(folder);
      console.log(file.getUrl());
      return file.getUrl();
    } catch (error) {
      file.setTrashed(true);
      throw error;
    }
  } finally {
    lock.releaseLock();
  }
}

function extractNotionId(raw) {
  const cleaned = String(raw || '').trim().replace(/-/g, '');
  const match = cleaned.match(/([0-9a-fA-F]{32})(?:[?#]|$)/) || cleaned.match(/([0-9a-fA-F]{32})/);
  return match ? match[1] : String(raw || '').trim();
}

function toNotionRichText(text) {
  const str = String(text || '');
  if (!str) return [{ type: 'text', text: { content: '' } }];
  const chunks = [];
  for (let i = 0; i < str.length; i += 1900) {
    chunks.push({ type: 'text', text: { content: str.slice(i, i + 1900) } });
  }
  return chunks;
}

function notionBlock(type, text) {
  return { object: 'block', type, [type]: { rich_text: toNotionRichText(text) } };
}

function notionRequest(token, method, path, payload) {
  const options = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': '2022-06-28',
      'Content-Type': 'application/json',
    },
    muteHttpExceptions: true,
  };
  if (payload !== undefined) options.payload = JSON.stringify(payload);
  const response = UrlFetchApp.fetch(`https://api.notion.com/v1${path}`, options);
  const code = response.getResponseCode();
  const data = JSON.parse(response.getContentText() || '{}');
  if (code < 200 || code >= 300) {
    throw new Error(`Notion API 오류 (${code}): ${data.message || response.getContentText()}`);
  }
  return data;
}

function resolveNotionParent(token, parentId) {
  const response = UrlFetchApp.fetch(`https://api.notion.com/v1/databases/${parentId}`, {
    method: 'get',
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() === 200) {
    const db = JSON.parse(response.getContentText() || '{}');
    const titleProp = Object.entries(db.properties || {}).find(([, v]) => v.type === 'title')?.[0] || 'Name';
    return { parent: { database_id: parentId }, titleKey: titleProp };
  }
  return { parent: { page_id: parentId }, titleKey: 'title' };
}

function saveToNotion(properties, title, topic, output, docUrl) {
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) return '';

  const parentId = extractNotionId(rawParentId);
  const { parent, titleKey } = resolveNotionParent(token, parentId);
  const blocks = [
    notionBlock('heading_1', '프로젝트 개요'),
    notionBlock('paragraph', `주제: ${topic}\n한 가지 주제로 인스타그램, 블로그, X에 맞춘 글과 대표 이미지를 생성했습니다.`),
    notionBlock('heading_1', '작업 과정'),
    notionBlock('paragraph', '입력 → Apps Script 실행 → Gemini 텍스트 생성 및 형식 검사 → Cloudflare Workers AI 이미지 생성 → Google Docs · Notion 저장'),
  ];
  if (docUrl) {
    blocks.push({
      object: 'block',
      type: 'paragraph',
      paragraph: {
        rich_text: [
          { type: 'text', text: { content: 'Google Docs (이미지 포함 원본): ' } },
          { type: 'text', text: { content: docUrl, link: { url: docUrl } } },
        ],
      },
    });
  }
  blocks.push(
    notionBlock('heading_1', '인스타그램'),
    notionBlock('paragraph', output.instagramCaption),
    notionBlock('paragraph', output.instagramHashtags.join(' ')),
    notionBlock('heading_1', '블로그'),
    notionBlock('heading_2', output.blogTitle),
    notionBlock('paragraph', output.blogIntro),
  );
  output.blogSections.forEach(section => {
    blocks.push(notionBlock('heading_3', section.heading), notionBlock('paragraph', section.body));
  });
  blocks.push(notionBlock('heading_1', 'X(트위터) 스레드'));
  output.xThread.forEach((tweet, index) => {
    blocks.push(notionBlock('paragraph', `[${index + 1}/${output.xThread.length}] ${tweet}`));
  });

  const page = notionRequest(token, 'post', '/pages', {
    parent,
    properties: { [titleKey]: { title: [{ type: 'text', text: { content: title.slice(0, 200) } }] } },
    children: blocks.slice(0, 100),
  });
  for (let i = 100; i < blocks.length; i += 100) {
    notionRequest(token, 'patch', `/blocks/${page.id}/children`, { children: blocks.slice(i, i + 100) });
  }
  console.log(page.url);
  return page.url;
}
