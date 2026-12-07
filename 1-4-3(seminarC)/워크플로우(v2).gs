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
  saveToNotion(properties, title, topic, result, docUrl, images, sectionImages);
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
    ensureNotionColumns(token, parentId, db.properties || {});
    return { parent: { database_id: parentId }, titleKey: titleProp, isDatabase: true };
  }
  return { parent: { page_id: parentId }, titleKey: 'title', isDatabase: false };
}

function notionDocLink(docUrl) {
  return {
    object: 'block',
    type: 'paragraph',
    paragraph: {
      rich_text: [
        { type: 'text', text: { content: 'Google Docs (이미지 포함 원본): ' } },
        { type: 'text', text: { content: docUrl, link: { url: docUrl } } },
      ],
    },
  };
}

function notionColumn(children, ratio) {
  const column = { children };
  if (ratio) column.width_ratio = ratio;
  return { object: 'block', type: 'column', column };
}

// 이미지는 왼쪽 35%, 글은 오른쪽 65%로 나란히 놓는다. 이미지나 글이 없으면 한 칸으로 둔다.
function notionSideBySide(image, children, withRatio) {
  if (!image) return children;
  if (!children.length) return [image];
  return [{
    object: 'block',
    type: 'column_list',
    column_list: { children: [notionColumn([image], withRatio && 0.35), notionColumn(children, withRatio && 0.65)] },
  }];
}

function uploadImageBlock(token, blob, label) {
  return blob ? notionImageBlocks(token, [blob], label)[0] || null : null;
}

// content: { instagram: [글], blogTitle, blogIntro, sections: [{ heading, body, image }], x: [글], heroes: [대표 이미지] }
function prepareNotionContent(token, content, label) {
  const hero = index => content.heroes[index] || content.heroes[0] || null;
  return {
    instagram: content.instagram,
    instagramImage: uploadImageBlock(token, hero(0), label),
    blogTitle: content.blogTitle,
    blogIntro: content.blogIntro,
    blogImage: uploadImageBlock(token, hero(1), label),
    sections: content.sections.map(section => ({ heading: section.heading, body: section.body, image: uploadImageBlock(token, section.image, label) })),
    x: content.x,
  };
}

function notionBodyBlocks(prepared, docUrl, withRatio) {
  const text = lines => lines.filter(Boolean).map(line => notionBlock('paragraph', line));
  const blocks = [];
  if (docUrl) blocks.push(notionDocLink(docUrl));
  blocks.push(notionBlock('heading_1', '인스타그램'), ...notionSideBySide(prepared.instagramImage, text(prepared.instagram), withRatio));
  blocks.push(notionBlock('heading_1', '블로그'));
  if (prepared.blogTitle) blocks.push(notionBlock('heading_2', prepared.blogTitle));
  blocks.push(...notionSideBySide(prepared.blogImage, text([notionBreaks(prepared.blogIntro)]), withRatio));
  prepared.sections.forEach(section => {
    blocks.push(notionBlock('heading_3', section.heading), ...notionSideBySide(section.image, text([notionBreaks(section.body)]), withRatio));
  });
  blocks.push(notionBlock('heading_1', 'X(트위터) 스레드'), ...text(prepared.x));
  return blocks;
}

// 칸 너비 지정이 거부되면 같은 이미지로 너비 지정 없이 다시 시도한다.
function withRatioFallback(build) {
  try {
    return build(true);
  } catch (error) {
    return build(false);
  }
}

function appendNotionBlocks(token, pageId, blocks, start) {
  for (let i = start; i < blocks.length; i += 100) {
    notionRequest(token, 'patch', `/blocks/${pageId}/children`, { children: blocks.slice(i, i + 100) });
  }
}

function createNotionPage(token, parent, pageProperties, prepared, docUrl) {
  return withRatioFallback(withRatio => {
    const blocks = notionBodyBlocks(prepared, docUrl, withRatio);
    const page = notionRequest(token, 'post', '/pages', { parent, properties: pageProperties, children: blocks.slice(0, 100) });
    appendNotionBlocks(token, page.id, blocks, 100);
    return page;
  });
}

function saveToNotion(properties, title, topic, output, docUrl, images = [], sectionImages = [], category = '') {
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) return '';

  const { parent, titleKey, isDatabase } = resolveNotionParent(token, extractNotionId(rawParentId));
  const content = {
    instagram: [output.instagramCaption, output.instagramHashtags.join(' ')],
    blogTitle: output.blogTitle,
    blogIntro: output.blogIntro,
    sections: output.blogSections.map((section, index) => ({ heading: section.heading, body: section.body, image: sectionImages[index] || null })),
    x: output.xThread.map((tweet, index) => `[${index + 1}/${output.xThread.length}] ${tweet}`),
    heroes: [].concat(images),
  };
  const page = createNotionPage(token, parent, {
    [titleKey]: { title: [{ type: 'text', text: { content: notionHeadline(title).slice(0, 200) } }] },
    ...(isDatabase ? { ...notionColumnProperties(notionColumnValues(output)), ...notionImageProperty(token, [].concat(images, sectionImages), title), ...notionCategoryProperty(category), ...notionIdProperty(title) } : {}),
  }, prepareNotionContent(token, content, title), docUrl);
  console.log(page.url);
  return page.url;
}

// 이미 만들어 둔 Google Docs를 Notion에 한 번 옮긴다. Apps Script 편집기에서 backfillNotion을 직접 실행한다.
// 옮긴 문서 ID는 NOTION_BACKFILLED 속성에 기록하므로 다시 실행해도 중복되지 않는다. 시간이 모자라면 남은 것만 이어서 옮긴다.
function backfillNotion() {
  const properties = PropertiesService.getScriptProperties();
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) throw new Error('NOTION_TOKEN, NOTION_PARENT_ID 속성을 먼저 설정하세요.');
  const { parent, titleKey, isDatabase } = resolveNotionParent(token, extractNotionId(rawParentId));
  const done = new Set(JSON.parse(properties.getProperty('NOTION_BACKFILLED') || '[]'));
  const started = Date.now();
  const files = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID')).getFilesByType(MimeType.GOOGLE_DOCS);
  const pending = [];
  while (files.hasNext()) {
    const file = files.next();
    if (!done.has(file.getId()) && file.getName().startsWith('SNS 콘텐츠')) pending.push(file);
  }
  pending.sort((a, b) => a.getDateCreated() - b.getDateCreated());
  let moved = 0;
  for (const file of pending) {
    if (Date.now() - started > 3.5 * 60 * 1000) break;
    const content = readDocContent(file.getId());
    const images = content.heroes.concat(content.sections.map(section => section.image).filter(Boolean));
    createNotionPage(token, parent, {
      [titleKey]: { title: [{ type: 'text', text: { content: notionHeadline(file.getName()).slice(0, 200) } }] },
      ...(isDatabase ? { ...notionColumnProperties(readDocSections(file.getId())), ...notionImageProperty(token, images, file.getName()), ...notionIdProperty(file.getName()) } : {}),
    }, prepareNotionContent(token, content, file.getName()), file.getUrl());
    done.add(file.getId());
    properties.setProperty('NOTION_BACKFILLED', JSON.stringify([...done]));
    moved++;
    Utilities.sleep(400);
  }
  console.log(`Notion으로 옮김 ${moved}건, 남음 ${pending.length - moved}건`);
}

// 표(데이터베이스)에 Instagram, Blog, X, Image 열을 두고 각 채널 글과 이미지를 보여 준다.
const NOTION_COLUMNS = ['Instagram', 'Blog', 'X'];
const NOTION_IMAGE_COLUMN = 'Image';
const NOTION_CATEGORY_COLUMN = 'Category';

// Notion 제목에서는 'SNS 콘텐츠 · ' 머리말을 뺀다. Google Docs 파일 이름은 그대로 둔다.
function notionTitle(name) {
  return String(name || '').replace(/^SNS 콘텐츠 · /, '');
}

function notionColumnValues(output) {
  const cut = text => String(text || '').slice(0, 1900);
  return {
    Instagram: cut(`${output.instagramCaption}\n${output.instagramHashtags.join(' ')}`),
    Blog: cut(`${output.blogTitle}\n${notionBreaks(output.blogIntro)}`),
    X: cut(output.xThread.map((tweet, index) => `[${index + 1}/${output.xThread.length}] ${tweet}`).join('\n')),
  };
}

function notionColumnProperties(values) {
  return Object.fromEntries(NOTION_COLUMNS.map(name => [name, { rich_text: [{ type: 'text', text: { content: values[name] || '' } }] }]));
}

function ensureNotionColumns(token, databaseId, existing) {
  const missing = {};
  NOTION_COLUMNS.filter(name => !existing[name]).forEach(name => { missing[name] = { rich_text: {} }; });
  if (!existing[NOTION_IMAGE_COLUMN]) missing[NOTION_IMAGE_COLUMN] = { files: {} };
  if (!existing[NOTION_ID_COLUMN]) missing[NOTION_ID_COLUMN] = { rich_text: {} };
  if (!existing[NOTION_CATEGORY_COLUMN]) missing[NOTION_CATEGORY_COLUMN] = { select: {} };
  if (!Object.keys(missing).length) return;
  notionRequest(token, 'patch', `/databases/${databaseId}`, { properties: missing });
}

// 이미지를 Notion에 직접 올려 Image 열에 붙인다. 공개 링크를 만들지 않고 Notion 안에 보관한다.
function uploadNotionImage(token, blob, name) {
  const created = notionRequest(token, 'post', '/file_uploads', { filename: name, content_type: blob.getContentType() || 'image/png' });
  const response = UrlFetchApp.fetch(created.upload_url, {
    method: 'post',
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
    payload: { file: blob.copyBlob().setName(name) },
    muteHttpExceptions: true,
  });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(`Notion 이미지 업로드 오류 (${code}): ${response.getContentText().slice(0, 200)}`);
  return created.id;
}

function notionImageProperty(token, blobs, label) {
  const files = [];
  blobs.forEach((blob, index) => {
    const name = `${index + 1}.png`;
    try {
      files.push({ name, type: 'file_upload', file_upload: { id: uploadNotionImage(token, blob, name) } });
    } catch (error) {
      console.error(`${label} ${name} 업로드 실패: ${error.message}`);
    }
  });
  return { [NOTION_IMAGE_COLUMN]: { files } };
}

function readDocImages(docId) {
  return DocumentApp.openById(docId).getBody().getImages().map(image => image.getBlob());
}

function readDocSections(docId) {
  const sections = { Instagram: [], Blog: [], X: [] };
  const names = { '인스타그램': 'Instagram', '블로그': 'Blog', 'X(트위터) 스레드': 'X', 'X(트위터)': 'X' };
  let current = null;
  let introTaken = false;
  DocumentApp.openById(docId).getBody().getParagraphs().forEach(paragraph => {
    const text = docParagraphText(paragraph);
    const heading = paragraph.getHeading();
    if (!text) return;
    if (heading === DocumentApp.ParagraphHeading.HEADING1) {
      current = names[text] || null;
      introTaken = false;
      return;
    }
    if (!current) return;
    if (current !== 'Blog') sections[current].push(text);
    else if (heading === DocumentApp.ParagraphHeading.HEADING2) sections.Blog.push(text);
    else if (heading === DocumentApp.ParagraphHeading.NORMAL && !introTaken) {
      sections.Blog.push(notionBreaks(text));
      introTaken = true;
    }
  });
  return Object.fromEntries(Object.entries(sections).map(([name, lines]) => [name, lines.join('\n').slice(0, 1900)]));
}

// 표의 모든 줄을 읽어 'SNS 콘텐츠 · '를 뺀 제목으로 찾을 수 있게 정리한다.
function listNotionPages(token, databaseId, titleKey) {
  const pages = {};
  let cursor;
  do {
    const result = notionRequest(token, 'post', `/databases/${databaseId}/query`, cursor ? { page_size: 100, start_cursor: cursor } : { page_size: 100 });
    result.results.forEach(page => {
      const title = ((page.properties[titleKey] || {}).title || []).map(part => part.plain_text).join('');
      pages[notionPageKey(page, titleKey)] = page;
    });
    cursor = result.has_more ? result.next_cursor : undefined;
  } while (cursor);
  return pages;
}

function openNotionTable() {
  const properties = PropertiesService.getScriptProperties();
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const databaseId = extractNotionId(properties.getProperty('NOTION_PARENT_ID'));
  const { titleKey, isDatabase } = resolveNotionParent(token, databaseId);
  if (!isDatabase) throw new Error('NOTION_PARENT_ID가 표(데이터베이스)가 아닙니다.');
  return { properties, token, titleKey, pages: listNotionPages(token, databaseId, titleKey) };
}

// 이미 옮긴 줄의 제목과 Instagram, Blog, X 열을 다시 채운다. 편집기에서 fillNotionColumns를 직접 실행한다.
function fillNotionColumns() {
  const { properties, token, titleKey, pages } = openNotionTable();
  const started = Date.now();
  const files = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID')).getFilesByType(MimeType.GOOGLE_DOCS);
  let filled = 0;
  while (files.hasNext() && Date.now() - started < 4.5 * 60 * 1000) {
    const file = files.next();
    const page = pages[notionTitle(file.getName())];
    if (!page) continue;
    notionRequest(token, 'patch', `/pages/${page.id}`, {
      properties: {
        [titleKey]: { title: [{ type: 'text', text: { content: notionHeadline(file.getName()).slice(0, 200) } }] },
        ...notionColumnProperties(readDocSections(file.getId())),
        ...notionIdProperty(file.getName()),
      },
    });
    filled++;
    Utilities.sleep(400);
  }
  console.log(`제목·열 채움 ${filled}건`);
}

// 이미 옮긴 줄에 문서 속 이미지를 Image 열로 올린다. 이미 이미지가 있는 줄은 건너뛰므로 시간이 모자라면 다시 실행한다.
function fillNotionImages() {
  const { properties, token, pages } = openNotionTable();
  const started = Date.now();
  const files = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID')).getFilesByType(MimeType.GOOGLE_DOCS);
  let filled = 0;
  let left = 0;
  while (files.hasNext()) {
    const file = files.next();
    const page = pages[notionTitle(file.getName())];
    if (!page || ((page.properties[NOTION_IMAGE_COLUMN] || {}).files || []).length) continue;
    if (Date.now() - started > 4 * 60 * 1000) { left++; continue; }
    const blobs = readDocImages(file.getId());
    if (!blobs.length) continue;
    notionRequest(token, 'patch', `/pages/${page.id}`, { properties: notionImageProperty(token, blobs, file.getName()) });
    filled++;
    Utilities.sleep(400);
  }
  console.log(`이미지 올림 ${filled}건, 남음 ${left}건`);
}

// 이미지를 본문에 진짜 이미지 블록으로 넣어, 줄을 열면 파일 이름이 아니라 그림이 보이게 한다.
function notionImageBlocks(token, blobs, label) {
  const blocks = [];
  blobs.forEach((blob, index) => {
    const name = `${index + 1}.png`;
    try {
      blocks.push({ object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: uploadNotionImage(token, blob, name) } } });
    } catch (error) {
      console.error(`${label} ${name} 본문 업로드 실패: ${error.message}`);
    }
  });
  return blocks;
}

// Google Docs 한 개를 글 순서와 이미지 위치까지 읽어 온다.
// Docs 문단 안의 줄바꿈을 줄바꿈 문자 하나로 통일해 Notion에서도 줄이 나뉘게 한다.
function docParagraphText(paragraph) {
  return paragraph.getText().replace(/\r\n?|[\u000b\u2028\u2029]/g, '\n').trim();
}

function readDocContent(docId) {
  const content = { instagram: [], blogTitle: '', blogIntro: '', sections: [], x: [], heroes: [] };
  const headings = DocumentApp.ParagraphHeading;
  let current = '';
  let section = null;
  DocumentApp.openById(docId).getBody().getParagraphs().forEach(paragraph => {
    for (let i = 0; i < paragraph.getNumChildren(); i++) {
      const child = paragraph.getChild(i);
      if (child.getType() === DocumentApp.ElementType.INLINE_IMAGE) {
        const blob = child.asInlineImage().getBlob();
        if (section) section.image = blob;
        else content.heroes.push(blob);
      }
    }
    const text = docParagraphText(paragraph);
    const heading = paragraph.getHeading();
    if (!text || heading === headings.TITLE) return;
    if (heading === headings.HEADING1) {
      current = text;
      section = null;
    } else if (current === '인스타그램') {
      content.instagram.push(text);
    } else if (current === '블로그') {
      if (heading === headings.HEADING2) content.blogTitle = text;
      else if (heading === headings.HEADING3) {
        section = { heading: text, body: '', image: null };
        content.sections.push(section);
      } else if (section) section.body += (section.body ? '\n' : '') + text;
      else content.blogIntro += (content.blogIntro ? '\n' : '') + text;
    } else if (current.startsWith('X(트위터)')) {
      content.x.push(text);
    }
  });
  return content;
}

function listNotionChildren(token, blockId) {
  const blocks = [];
  let cursor;
  do {
    const result = notionRequest(token, 'get', `/blocks/${blockId}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    blocks.push(...result.results);
    cursor = result.has_more ? result.next_cursor : undefined;
  } while (cursor);
  return blocks;
}

// 이미 옮긴 줄의 본문을 '글 옆에 이미지가 나란히 있는' 형태로 다시 만든다. 새 본문을 먼저 붙인 뒤 예전 본문을 지운다.
// 예전 형태(프로젝트 개요 제목이 있는 줄)만 바꾸므로 시간이 모자라면 다시 실행한다.
function rebuildNotionBodies() {
  const { properties, token, pages } = openNotionTable();
  const started = Date.now();
  const files = DriveApp.getFolderById(properties.getProperty('OUTPUT_FOLDER_ID')).getFilesByType(MimeType.GOOGLE_DOCS);
  let rebuilt = 0;
  let left = 0;
  const doneIds = JSON.parse(properties.getProperty('NOTION_REBUILT3') || '[]');
  while (files.hasNext()) {
    const file = files.next();
    const page = pages[notionTitle(file.getName())];
    if (!page || doneIds.includes(page.id)) continue;
    const old = listNotionChildren(token, page.id);
    if (Date.now() - started > 3.5 * 60 * 1000) { left++; continue; }
    const prepared = prepareNotionContent(token, readDocContent(file.getId()), file.getName());
    withRatioFallback(withRatio => appendNotionBlocks(token, page.id, notionBodyBlocks(prepared, file.getUrl(), withRatio), 0));
    old.forEach(block => notionRequest(token, 'delete', `/blocks/${block.id}`));
    doneIds.push(page.id);
    properties.setProperty('NOTION_REBUILT3', JSON.stringify(doneIds));
    rebuilt++;
    Utilities.sleep(400);
  }
  console.log(`본문 다시 만듦 ${rebuilt}건, 남음 ${left}건`);
}

// ---- 카테고리: 표의 Category 열에 저장하고, 카테고리별 주제를 읽어 온다.
// Notion 선택 항목 이름에는 쉼표를 쓸 수 없으므로 공백으로 바꾼다.
function notionCategory(name) {
  return String(name || '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
}

function notionCategoryProperty(category) {
  const name = notionCategory(category);
  return name ? { [NOTION_CATEGORY_COLUMN]: { select: { name } } } : {};
}

// 제목 뒤에 붙는 중복 방지용 12자리 값을 뺀 주제 문장.
function notionTopic(name) {
  return notionTitle(name).replace(/ · [A-Za-z0-9_-]{12}$/, '').trim();
}

function pageTitle(page, titleKey) {
  return ((page.properties[titleKey] || {}).title || []).map(part => part.plain_text).join('');
}

// NOTION_TOKEN, NOTION_PARENT_ID가 없거나 표가 아니면 null.
function notionTable(properties) {
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) return null;
  const databaseId = extractNotionId(rawParentId);
  const { titleKey, isDatabase } = resolveNotionParent(token, databaseId);
  return isDatabase ? { token, databaseId, titleKey } : null;
}

function queryNotionDatabase(token, databaseId, body, limit) {
  const pages = [];
  let cursor;
  do {
    const result = notionRequest(token, 'post', `/databases/${databaseId}/query`, { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    pages.push(...result.results);
    cursor = result.has_more && pages.length < limit ? result.next_cursor : undefined;
  } while (cursor);
  return pages.slice(0, limit);
}

// 카테고리가 비어 있는 줄을 Gemini가 한 번에 분류한다. 편집기에서 categorizeNotionRows를 직접 실행한다.
function categorizeNotionRows() {
  const properties = PropertiesService.getScriptProperties();
  const table = notionTable(properties);
  if (!table) throw new Error('NOTION_TOKEN과 표 형태의 NOTION_PARENT_ID가 필요합니다.');
  const known = [...new Set(queryNotionDatabase(table.token, table.databaseId, {}, 500)
    .map(page => ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name).filter(Boolean))];
  const pages = queryNotionDatabase(table.token, table.databaseId, { filter: { property: NOTION_CATEGORY_COLUMN, select: { is_empty: true } } }, 200);
  if (!pages.length) { console.log('분류할 줄이 없습니다.'); return; }
  const topics = pages.map(page => notionTopic(pageTitle(page, table.titleKey)));
  const prompt = `SNS 콘텐츠 주제 목록을 비슷한 주제끼리 묶어 카테고리를 붙인다.
카테고리 이름은 2~8자의 짧은 한글로 쓰고 쉼표는 쓰지 않는다. 전체 카테고리는 3~6개로 제한한다.
이미 있는 카테고리가 맞으면 새로 만들지 말고 그대로 쓴다. 이미 있는 카테고리: ${known.join(', ') || '없음'}
주제 목록:
${topics.map((topic, index) => `${index}. ${topic}`).join('\n')}`;
  const parts = callGemini(properties.getProperty('GEMINI_API_KEY'), TEXT_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: { assignments: { type: 'array', items: { type: 'object', properties: { index: { type: 'integer' }, category: { type: 'string' } }, required: ['index', 'category'] } } },
        required: ['assignments'],
      },
    },
  });
  const assignments = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join('')).assignments;
  let done = 0;
  assignments.forEach(({ index, category }) => {
    const page = pages[index];
    const name = notionCategory(category);
    if (!page || !name) return;
    notionRequest(table.token, 'patch', `/pages/${page.id}`, { properties: { [NOTION_CATEGORY_COLUMN]: { select: { name } } } });
    done++;
    Utilities.sleep(400);
  });
  console.log(`카테고리 지정 ${done}건`);
}

// 제목 끝의 12자리 중복 방지 코드는 제목에서 빼고 ID 열에 둔다.
const NOTION_ID_COLUMN = 'ID';
const NOTION_CODE_PATTERN = / · ([A-Za-z0-9_-]{12})$/;

function notionHeadline(name) {
  return notionTitle(name).replace(NOTION_CODE_PATTERN, '').trim();
}

function notionIdProperty(name) {
  const match = notionTitle(name).match(NOTION_CODE_PATTERN);
  return { [NOTION_ID_COLUMN]: { rich_text: [{ type: 'text', text: { content: match ? match[1] : '' } }] } };
}

// 제목이 코드를 가졌든(예전 방식) 코드가 ID 열에 있든 같은 키(문서 이름)로 찾을 수 있게 한다.
function notionPageKey(page, titleKey) {
  const title = notionTitle(pageTitle(page, titleKey));
  const code = (((page.properties[NOTION_ID_COLUMN] || {}).rich_text) || []).map(part => part.plain_text).join('').trim();
  return NOTION_CODE_PATTERN.test(title) || !code ? title : `${title} · ${code}`;
}

// 길게 이어진 문단을 두 문장씩 줄을 바꿔 읽기 쉽게 한다. 이미 줄바꿈이 있으면 그대로 둔다.
function notionBreaks(text) {
  const value = String(text || '');
  if (value.includes('\n')) return value;
  const sentences = value.split(/(?<=[.!?])\s+/);
  const lines = [];
  for (let i = 0; i < sentences.length; i += 2) lines.push(sentences.slice(i, i + 2).join(' '));
  return lines.join('\n');
}
