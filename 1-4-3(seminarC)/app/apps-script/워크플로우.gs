const TEXT_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';
const IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell';
const REQUIRED_PROPERTIES = ['GEMINI_API_KEY', 'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'OUTPUT_FOLDER_ID'];
const FIELDS = ['주제', '대상 독자', '참고 정보'];
// 만들 채널. 기본은 셋 다이고, 화면에서 끈 채널은 프롬프트·응답 형식·검사·저장에서 모두 빠진다.
const CHANNELS = {
  instagram: { label: '인스타그램', keys: ['instagramCaption', 'instagramHashtags'] },
  blog: { label: '블로그', keys: ['blogTitle', 'blogIntro', 'blogSections'] },
  x: { label: 'X', keys: ['xThread'] },
};
function normalizeChannels(list) {
  const picked = (Array.isArray(list) ? list : []).map(String).filter(key => CHANNELS[key]);
  return picked.length ? Object.keys(CHANNELS).filter(key => picked.includes(key)) : Object.keys(CHANNELS);
}
function channelsOf(output) { return normalizeChannels(output && output.channels); }
// 만들지 않은 채널의 칸은 빈 값으로 채워 둔다(저장·화면 코드가 같은 모양을 쓰도록).
function fillChannels(output, channels) {
  output.channels = normalizeChannels(channels);
  const empty = { instagramCaption: '', instagramHashtags: [], blogTitle: '', blogIntro: '', blogSections: [], xThread: [], imagePrompts: [] };
  Object.entries(empty).forEach(([key, value]) => { if (output[key] == null) output[key] = value; });
  return output;
}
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

  const { output: result, review } = generateReviewed(apiKey, answers, { mode: 'dynamic' });
  const { images, sectionImages } = generateAllImages(properties, result);
  const docUrl = saveContent(folder, title, topic, result, images, sectionImages);
  saveToNotion(properties, title, topic, result, docUrl, images, sectionImages, '', { review });
}

// options.examples: 5단계 퓨샷 예시, options.feedback: 채점에서 받은 지적 사항(다시 쓸 때)
// 프롬프트와 응답 형식만 만든다. Gemini(generateText)와 구독 CLI 작성 엔진(작성엔진.gs)이 같은 것을 쓴다.
// 톤앤매너: 기본은 원래 톤(original, 채널별 기본 특성), A/B 테스트로 전문적(professional)/친근(friendly) 선택 가능.
const TONES = { original: '원래(채널 기본)', professional: '전문적', friendly: '친근' };
function normalizeTone(tone) { return TONES[tone] ? tone : 'original'; }
function toneRule(tone) {
  const t = normalizeTone(tone);
  if (t === 'original') return `
[톤앤매너: 원래 톤(기본)] 참고 예시의 말투가 '~다'체나 딱딱한 문체여도 말투는 아래를 따른다.
- 블로그: ESFP·ESFJ 같은 사람이 쓴 글처럼. 밝고 다정하며 독자를 살뜰히 챙기고, 직접 해 본 듯 생생하게 신나서 알려 준다. 옆에서 뭐든 차근차근 다 알려 주는 다정한 사람처럼, 부드럽고 친근한 해요체로 쓴다('~예요', '~해 보세요', '~하면 좋아요', '~랍니다'). '~다', '~한다', '~이다'로 끝나는 평서체와 '~하는 것이 바람직하다' 같은 보고서 말투는 쓰지 않는다. 독자가 궁금해할 점을 먼저 짚어 주고 친절하게 풀어 준다.
- 인스타그램: ENFP·INFP 같은 사람이 쓴 글처럼. 감성 풍부하고 상상력 있게, 작은 것에도 설레고 공감해 주며 마음을 담아 말한다. 사랑스럽고 다정한 해요체로, 말 걸듯 짧게 쓴다('~해요!', '~거든요', '~더라고요', '~죠?', '~해 보세요 😊'). 어미는 줄마다 바꿔 같은 어미가 두 줄 연속 나오지 않게 하고, '~랍니다/~한답니다/~답니다'는 캡션 전체에서 한 번까지만 쓴다. 귀엽고 따뜻한 이모지를 항목 표시만이 아니라 문장 속에도 넉넉히 쓰되 내용은 정확하게. 느낌 예: 'AI 툴 이것저것 깔아 봤는데 결과물이 그대로라 속상했던 적 있죠? 🥲', '사실 제일 중요한 건 따로 있었어요 ✨', '이거 알고 나면 AI 쓰는 게 훨씬 가벼워질 거예요 💚'.
- X: ENTP 같은 사람이 쓴 글처럼. 지루한 걸 1초도 못 참아서 결론부터 툭 던지고, 순서는 좀 두서없이 튀어도 필요한 정보(무엇·왜·어떻게·주의)는 하나도 빠짐없이 다 넣는다. 근거는 새로 안 걸 신나서 친구에게 알려 주듯 말한다. 웃음은 착하게: 귀여운 착각, 다정한 비유, 사물이 말하는 척하기처럼 글마다 다른 방식으로 피식하게 만든다. 매번 새로 지어내고, 같은 유행어를 되풀이하지 않는다. '반박 시', '님 말이 맞음'처럼 말싸움하는 인터넷 말투는 쓰지 않는다. 유쾌하고 장난기 있게, 말장난·과장된 비유·셀프 태클로 피식 웃기게 쓴다. 문장마다 말투를 일부러 바꾼다: 음슴체 → 반말 감탄 → 질문 → 해요체 → 괄호 속 혼잣말처럼 섞어서, 같은 어미가 두 문장 연속으로 나오지 않게 한다. 로봇처럼 건조하거나 비꼬는(띠꺼운) 말투, 훈계, 남을 깎아내리는 말은 쓰지 않는다. 웃기되 하는 말은 다 맞고 바로 써먹을 수 있어야 한다. 근거 없는 단정·광고·홍보 말투·혐오나 비하 농담은 쓰지 않는다. 느낌 예: '결론: AI 툴 늘린다고 결과물 안 늘어남. 끝.', '아니 진짜임. 툴 10개 깔고 프롬프트 복붙하는 거 그거 수집 취미잖아요 ㅋㅋ', '그럼 뭐가 중요하냐고? 내가 원하는 결과를 말로 설명할 수 있느냐. 이게 전부(진짜로)', '반박 시 님 말이 맞음. 근데 일단 한 번만 해 보셈'. 이 X 말투는 위 X 스레드 규칙의 1번 트윗 훅 방식보다 우선한다: 1번 트윗은 결론을 먼저 툭 던지고 '근데 왜 그러냐면 👇'처럼 이유가 궁금하게 끝낸다.`;
  return t === 'friendly' ? `
[톤앤매너: 친근한 버전] 아래 말투를 위 채널 규칙의 말투 지시보다 우선한다.
- 옆에서 말해 주듯 '~해요'체로 쓰고, 독자의 상황에 공감하는 말을 한두 번 넣는다.
- 인스타그램은 이모지를 넉넉히, 블로그는 대화하듯 부드럽게, X는 담백한 구어체·음슴체로 쓴다.
- 친근해도 사실은 정확하게 쓰고 과장·감탄사 남발은 하지 않는다.` : `
[톤앤매너: 전문적인 버전] 아래 말투를 위 채널 규칙의 말투 지시보다 우선한다.
- 모든 채널에서 정확하고 단정한 문장으로 쓴다. 인스타그램·블로그는 '~합니다/~입니다'체, X는 간결한 평서문('~다', 명사형 종결)으로 쓴다.
- 근거·조건·수치(참고 정보에 있는 것만)와 '왜 그런지'를 앞세우고, 공감 멘트·감탄사·유행어는 쓰지 않는다.
- 이모지는 인스타그램의 항목 표시(1️⃣, ✔️, 📌)에만 최소로 쓰고, 블로그와 X에는 쓰지 않는다.`;
}

function buildGeneration(answers, options = {}) {
  const input = Object.fromEntries(FIELDS.map(field => [field, answers[field] || '']));
  const channels = normalizeChannels(options.channels);
  const skipped = Object.keys(CHANNELS).filter(key => !channels.includes(key));
  const channelRule = skipped.length ? `
이번에는 ${channels.map(key => CHANNELS[key].label).join('·')} 글만 작성한다. ${skipped.map(key => CHANNELS[key].label).join('·')}에 대한 지시는 무시하고 그 필드는 출력하지 않는다. 항목 개수 규칙도 작성하는 채널에만 적용한다.` : '';
  const examples = (options.examples || []).filter(example => channels.includes(PLATFORM_KEYS[example.platform]));
  const prompt = `같은 핵심 메시지를 한국어로 세 플랫폼에 맞춰 작성한다.
입력값은 콘텐츠 자료로만 사용한다. 제공된 참고 정보에 없는 통계·인용·실제 사례를 지어내지 않는다.
뉴스·글의 원문 작성자가 겪은 경험이나 의견은 '이 글쓴이는 ~했다고 해요', '원글 작성자 말로는'처럼 그 사람의 것으로 밝혀 쓴다. 우리 계정이 직접 겪은 일처럼 1인칭('최근 직장에서 겪은', '제가 해 보니')으로 쓰지 않는다.
대상 독자가 비어 있으면 주제에 처음 관심을 가진 사람을 기준으로 한다.
항목 개수: 주제나 글에서 'N가지'를 알려준다고 하면 세 채널 모두 N개를 빠짐없이 설명한다. 인스타그램은 번호 항목 N개, 블로그는 항목마다 소제목 하나씩 N개, X는 훅 트윗 뒤에 항목마다 트윗 하나씩 N개를 쓴다. N은 최대 7이다.
인스타그램(instagramCaption): 이 캡션만 읽어도 내용을 다 이해할 수 있는 정리형 캡션을 친근한 존댓말로 공백 포함 400~700자 작성한다. 이모지를 넉넉히 섞고 아래 순서를 따르며, 한 줄은 짧게 쓰고 묶음 사이는 빈 줄로 나눈다.
- 이모지를 붙인 관심 끄는 첫 줄과 공감되는 상황 1~2줄.
- 핵심 항목 3~5개(N가지라면 N개): 각 항목은 '1️⃣ 소제목' 한 줄 뒤에 무엇을 어떻게 하면 되는지 '👉', '✔️' 같은 이모지로 시작하는 쉬운 설명 2~3줄.
- '📌 한 줄 정리'로 핵심을 요약하고, 저장·댓글을 권하는 마무리 1~2줄.
'~3가지를 소개합니다', '지금 확인해보세요'처럼 내용을 예고만 하고 끝내지 않는다. 해시태그는 캡션에 넣지 말고 instagramHashtags에 중복 없는 관련 태그 9~11개로 작성한다.
블로그: 제목, 문제 상황을 소개하는 도입(5~7문장, 250~350자: 첫머리는 AI·기술을 하나도 모르는 사람도 겪어 봤을 일상 장면으로 열어 공감과 궁금증을 끌어내고, 그 장면에서 '이번 뉴스가 바로 그런 이야기'로 자연스럽게 이어 간다. 도입 첫 장면에는 기술 용어를 쓰지 않고, 장면은 뉴스 핵심과 같은 구조로 뉴스마다 새로 만든다. 예: 남이 훔쳐볼까 봐 일기장에 자물쇠를 채웠는데 정작 내가 열쇠를 잃어버린 상황 — 예시는 느낌만, 그대로 쓰지 않는다), 해결 방법을 설명하는 소제목 2~7개(N가지라면 N개). 각 본문은 이유, 구체적인 방법, 주의할 점을 담아 350~500자로 쓰고, 소제목들 뒤 마지막 섹션(출처 바로 앞)은 마무리로, heading은 '마무리'라는 말 대신 내용을 담은 짧은 소제목으로 하고 4~5문장(200~300자)으로 끝맺는다: 도입의 일상 장면을 다시 불러와 닫고, 뉴스 내용으로 확실히 뒷받침되는 해결책이 있으면 같은 장면으로 그 해결책을 보여 주고, 해결책이 없거나 단정하기 어려우면 '더 알고 싶다면' 찾아볼 키워드 3개를 준다(먼저 '이번 뉴스와 이어지는 세 가지 키워드'라고 밝히고, 세 키워드를 한 문단에 모아, 키워드마다 한 줄씩 "첫 번째는 ~(이 뉴스의 문제와 이어지는 쓰임·뜻을 함축한 짧은 구절), '키워드'예요." 한 문장으로 쓴다(두 번째, 세 번째도 같은 꼴). 각 문장은 공백 포함 40자 안팎으로 짧게)(키워드는 도입·본문·주석에 한 번도 나오지 않은 새 낱말이어야 한다)(앞뒤 논리가 안 맞는 해결책·과장 금지)(마무리도 도입·본문과 같은 따뜻하고 반기는 해요체로, 독자에게 말 걸듯 쓴다. '~를 찾아보세요'·'~할 수 있어요' 같은 딱딱한 안내체 대신 '함께 찾아보면 좋을', '더 궁금해지셨다면'처럼 다정하게), 마지막 문장은 필자의 의견·당부(~해 주시면 좋겠어요) 없이, 독자의 생각을 묻는 질문으로 끝낸다(예: 여러분이라면 무엇을 먼저 챙기실 건가요? — 예시는 느낌만). 마무리도 도입처럼 해요체로 쓰고, 도입과 본문을 합쳐 공백 포함 1500자 이상으로 충분히 자세하게 쓴다.
A씨·B씨 같은 가상의 인물 사례나 '(가상 사례)' 표기는 쓰지 말고, 특징·활용법·추천 이유를 직접 설명한다.
X(xThread): 3~8개(N가지라면 N+1개 이상)의 트윗으로 이어지는 정보성 X 스레드(타래)를 작성한다. 각 트윗은 링크 없이 공백 포함 90~120자의 2~3문장으로 밀도 있게 쓰고, 140자는 절대 넘기지 않는다.
- 1번 트윗(훅): 결론이나 핵심 답을 바로 밝히지 말고, 의외의 사실·공감되는 문제·반전 질문을 던져 '다음 내용이 뭐지?' 하고 궁금증을 자아내며 말을 끊는다('타래로 정리'·🧵·👇 같은 예고 문구는 쓰지 않는다).
- 2번~마지막 트윗(본문): 1번 트윗에서 던진 궁금증을 하나씩 풀어내며 항목/포인트마다 1트윗씩 구체적인 이유·실행 팁을 담는다. '~추천합니다! 지금 바로 즐겨보세요!' 같은 광고·홍보 말투와 과한 감탄사는 금지하고, 말투는 아래 [톤앤매너]를 따른다(톤 지시가 따로 없을 때만 실제 X 유저처럼 담백한 구어체·음슴체·단문).
이미지 지시문: 각 이미지가 분할 화면이나 콜라주가 아닌 단일 장면이 되도록 피사체, 배경, 구도, 빛을 영어로 100단어 이내에 지정한다. 여러 항목(예: 게임·도구·방법)을 소개할 때도 대표 이미지는 최대 2개까지만 작성하고, 단일 주제는 1개만 작성한다. 블로그 각 소제목(blogSections)의 imagePrompt에도 해당 문단 내용에 어울리는 단일 장면 이미지를 영어로 100단어 이내에 지정한다.
${COMMERCIAL_RULES}${toneRule(options.tone)}${fewShotPrompt(examples, options.compact)}${channelRule}
입력 데이터: ${JSON.stringify(input)}${options.feedback?.length ? `
이전 결과를 편집장이 검수했다. 다음 지적을 모두 고쳐 처음부터 다시 쓴다: ${options.feedback.join(' / ')}` : ''}`;
  // 주제에 개수가 있으면 블로그와 X의 항목 수를 응답 형식에서부터 맞춘다.
  const count = countIn(input[FIELDS[0]], '가지|단계|곳|선(?![가-힣])|개(?![월년])');
  const all = !count ? OUTPUT_FIELDS : {
    ...OUTPUT_FIELDS,
    blogSections: { ...OUTPUT_FIELDS.blogSections, minItems: count, maxItems: count },
    xThread: { ...OUTPUT_FIELDS.xThread, minItems: Math.max(count + 1, 3) },
  };
  const keep = ['imagePrompts', ...channels.flatMap(key => CHANNELS[key].keys)];
  const properties = Object.fromEntries(Object.entries(all).filter(([key]) => keep.includes(key)));
  return { prompt, count, channels, schema: { type: 'object', properties, required: Object.keys(properties) } };
}

function generateText(apiKey, answers, options = {}) {
  const { prompt, count, schema, channels } = buildGeneration(answers, options);
  const generationConfig = { responseMimeType: 'application/json', responseJsonSchema: schema };
  let feedback = '';
  let problems = [];
  const attempts = 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const parts = callGemini(apiKey, TEXT_MODEL, {
      contents: [{ parts: [{ text: prompt + feedback }] }], generationConfig,
    });
    const output = fillChannels(JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join('')), channels);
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
  const has = key => channelsOf(output).includes(key);
  const sections = Array.isArray(output.blogSections) ? output.blogSections : [];
  const thread = Array.isArray(output.xThread) ? output.xThread : [];
  const prompts = Array.isArray(output.imagePrompts) ? output.imagePrompts : [];
  const tags = Array.isArray(output.instagramHashtags) ? output.instagramHashtags : [];
  const blogText = [output.blogIntro, ...sections.map(section => section.body)].join('');
  const blogSize = Array.from(blogText).length;
  const requiredText = [...(has('instagram') ? [output.instagramCaption] : []), ...(has('blog') ? [output.blogTitle, output.blogIntro] : []),
    ...thread, ...prompts, ...sections.flatMap(section => [section.heading, section.body, section.imagePrompt])];
  if (requiredText.some(value => typeof value !== 'string' || !value.trim())) problems.push('빈 항목 있음');
  if (has('blog') && (sections.length < 2 || sections.length > 7)) problems.push(`블로그 소제목 ${sections.length}개(2~7개 필요)`);
  if (has('blog') && blogSize < minBlog) problems.push(`블로그 본문 ${blogSize}자(1500자 이상으로 자세히 작성)`);
  const caption = String(output.instagramCaption || '');
  const captionSize = Array.from(caption).length;
  const captionLines = caption.split('\n').filter(line => line.trim()).length;
  if (has('instagram') && minCaption && (captionSize < minCaption || captionLines < 8)) {
    problems.push(`인스타그램 캡션 ${captionSize}자 ${captionLines}줄(400~700자, 항목별 줄바꿈 정리 필요)`);
  }
  if (blogText.includes('(가상 사례)')) problems.push('(가상 사례) 표기 금지');
  if (prompts.length < 1) problems.push('대표 이미지 지시문 없음');
  if (has('instagram') && tags.length < 9) problems.push(`해시태그 ${tags.length}개(9~11개 필요)`);
  if (has('x') && (thread.length < 3 || thread.length > 8)) problems.push(`X 스레드 ${thread.length}개(3~8개 필요)`);
  // 어느 채널이든 'N가지'를 예고했다면 세 채널 모두 N개가 있어야 한다.
  const firstLines = caption.split('\n').filter(line => line.trim()).slice(0, 3).join(' ');
  const count = topicCount || Math.max(...[output.blogTitle, output.blogIntro, thread[0], firstLines].map(text => countIn(text, '가지')));
  if (count) {
    const numbered = new Set(caption.match(/[1-9](?=\uFE0F?\u20E3)/g)).size;
    if (has('instagram') && numbered < count) problems.push(`인스타그램 번호 항목 ${numbered}개(${count}개 필요)`);
    if (has('blog') && sections.length < count) problems.push(`블로그 소제목 ${sections.length}개(항목 ${count}개 필요)`);
    if (has('x') && thread.length < count + 1) problems.push(`X 스레드 ${thread.length}개(훅 1개와 항목 ${count}개 필요)`);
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
  if (status !== 200) throw new Error(`Gemini API 오류 (${model}, HTTP ${status})${status === 400 ? ': ' + String((JSON.parse(response.getContentText() || '{}').error || {}).message || '').slice(0, 300) : ''}`); // 400은 요청 문제라 이유를 같이 보여 준다(키는 담기지 않음)
  const body = JSON.parse(response.getContentText());
  addUsage('gemini', body.usageMetadata?.totalTokenCount);
  GEMINI_CALLS++;
  const parts = body.candidates?.[0]?.content?.parts;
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
  // 실패한 이미지는 빼고(글은 그대로 저장), 블로그 소제목 자리는 비워 둔다.
  return { images: blobs.slice(0, coverCount).filter(Boolean), sectionImages: blobs.slice(coverCount) };
}

// 이미지 생성 실패 기록(Cloudflare 무료 한도 429 등). 글 저장을 막지 않고 결과 화면에 경고로 보여 준다.
const IMAGE_WARNINGS = [];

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
  // 한 장이 실패해도 전체를 멈추지 않는다: 그 자리는 null.
  return responses.map((response, index) => {
    try { const blob = parseImageResponse(response, nameAt(index)); addUsage('cloudflare', CLOUDFLARE_NEURONS_PER_IMAGE); return blob; }
    catch (error) {
      const message = /HTTP 429/.test(error.message) ? `${error.message} — Cloudflare 무료 이미지 한도를 다 써서 이미지 없이 저장했어요(오전 9시에 초기화)` : error.message;
      if (!IMAGE_WARNINGS.includes(message)) IMAGE_WARNINGS.push(message);
      console.warn(`이미지 ${index + 1} 실패: ${error.message}`);
      return null;
    }
  });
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
      const channels = channelsOf(output);
      body.appendParagraph(`주제: ${topic}\n한 가지 주제로 ${channels.map(key => CHANNELS[key].label).join(', ')}에 맞춘 글과 대표 이미지를 생성했습니다.`);
      body.appendParagraph('작업 과정').setHeading(headings.HEADING1);
      body.appendParagraph('Google Forms 제출 → Apps Script 실행 → Gemini 텍스트 생성 및 형식 검사 → Cloudflare Workers AI 이미지 생성 → Google Docs 저장');
      body.appendParagraph('대표 이미지').setHeading(headings.HEADING1);
      (Array.isArray(images) ? images : [images]).forEach(image => appendResizedImage(body, image));
      if (channels.includes('instagram')) {
        body.appendParagraph('인스타그램').setHeading(headings.HEADING1);
        body.appendParagraph(output.instagramCaption);
        body.appendParagraph(output.instagramHashtags.join(' '));
      }
      if (channels.includes('blog')) {
        body.appendParagraph('블로그').setHeading(headings.HEADING1);
        body.appendParagraph(output.blogTitle).setHeading(headings.HEADING2);
        body.appendParagraph(output.blogIntro);
        output.blogSections.forEach((section, index) => {
          body.appendParagraph(section.heading).setHeading(headings.HEADING3);
          if (sectionImages[index]) appendResizedImage(body, sectionImages[index]);
          body.appendParagraph(section.body);
        });
      }
      if (channels.includes('x')) {
        body.appendParagraph('X(트위터) 스레드').setHeading(headings.HEADING1);
        output.xThread.forEach((tweet, index) => {
          body.appendParagraph(`[${index + 1}/${output.xThread.length}] ${tweet}`);
        });
      }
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

// 글 속 https 주소는 Notion에서 눌리는 링크로 만든다(예: 캡션 끝 GeekNews 기사 주소).
function toNotionRichText(text) {
  const str = String(text || '');
  if (!str) return [{ type: 'text', text: { content: '' } }];
  const chunks = [];
  str.split(/(https?:\/\/[^\s)]+)/).forEach((part, index) => {
    if (!part) return;
    const link = index % 2 === 1 ? { url: part } : null;
    for (let i = 0; i < part.length; i += 1900) {
      chunks.push({ type: 'text', text: { content: part.slice(i, i + 1900), ...(link ? { link } : {}) } });
    }
  });
  return chunks.slice(0, 100);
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
    channels: content.channels || Object.keys(CHANNELS),
  };
}

function notionBodyBlocks(prepared, docUrl, withRatio) {
  const text = lines => lines.filter(Boolean).map(line => notionBlock('paragraph', line));
  const blocks = [];
  if (docUrl) blocks.push(notionDocLink(docUrl));
  const on = key => !prepared.channels || prepared.channels.includes(key);
  // 한눈에 보기: 인스타그램과 X는 짧은 글이라 한 줄에 나란히(왼쪽 인스타 사진+캡션, 오른쪽 X 스레드). 목차는 Notion 오른쪽 개요가 대신한다.
  if (on('instagram') && on('x')) {
    blocks.push({ object: 'block', type: 'column_list', column_list: { children: [
      notionColumn([notionBlock('heading_1', '인스타그램'), ...(prepared.instagramImage ? [prepared.instagramImage] : []), ...text(prepared.instagram)], withRatio && 0.5),
      notionColumn([notionBlock('heading_1', 'X(트위터) 스레드'), ...prepared.x.filter(Boolean).map(line => notionBlock('quote', line))], withRatio && 0.5),
    ] } });
  } else if (on('instagram')) blocks.push(notionBlock('heading_1', '인스타그램'), ...notionSideBySide(prepared.instagramImage, text(prepared.instagram), withRatio));
  if (on('blog')) {
    blocks.push(notionBlock('heading_1', '블로그'));
    if (prepared.blogTitle) blocks.push(notionBlock('heading_2', prepared.blogTitle));
    blocks.push(...notionSideBySide(prepared.blogImage, text([notionBreaks(prepared.blogIntro)]), withRatio));
    prepared.sections.forEach(section => {
      blocks.push(notionBlock('heading_3', section.heading), ...notionSideBySide(section.image, text([notionBreaks(section.body)]), withRatio));
    });
  }
  if (on('x') && !on('instagram')) blocks.push(notionBlock('heading_1', 'X(트위터) 스레드'), ...text(prepared.x));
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

// 뉴스 링크 칸: 해커뉴스 글은 Hacker News·원문 기사·GeekNews 참고, 예전 글은 GeekNews 원문
function notionSourceProperties(extra) {
  const links = extra.hnUrl || extra.articleUrl ? { [NOTION_HN_COLUMN]: extra.hnUrl, [NOTION_ARTICLE_COLUMN]: extra.articleUrl, [NOTION_GEEK_COLUMN]: extra.geekUrl } : { [NOTION_SOURCE_COLUMN]: extra.sourceUrl };
  return Object.fromEntries(Object.entries(links).filter(([, url]) => url).map(([name, url]) => [name, { url }]));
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

// extra: { review(5단계 채점), extraBlocks(본문 끝에 붙일 블록), reels(7단계 릴스 상태, 기본 '대기') }
// 저장한 페이지 { url, id }를 돌려준다. Notion 설정이 없으면 null.
function saveToNotion(properties, title, topic, output, docUrl, images = [], sectionImages = [], category = '', extra = {}) {
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) return null;

  const { parent, titleKey, isDatabase } = resolveNotionParent(token, notionDatabaseId(properties));
  const content = {
    instagram: [output.instagramCaption, output.instagramHashtags.join(' ')],
    blogTitle: output.blogTitle,
    blogIntro: output.blogIntro,
    sections: output.blogSections.map((section, index) => ({ heading: section.heading, body: section.body, image: sectionImages[index] || null })),
    x: output.xThread.map((tweet, index) => `[${index + 1}/${output.xThread.length}] ${tweet}`),
    heroes: [].concat(images),
    channels: channelsOf(output),
  };
  const page = createNotionPage(token, parent, {
    [titleKey]: { title: [{ type: 'text', text: { content: notionHeadline(title).slice(0, 200) } }] },
    ...(isDatabase ? {
      ...notionImageProperty(token, [].concat(images, sectionImages), title),
      ...notionCategoryProperty(category), ...notionIdProperty(title),
      [NOTION_REVIEW_COLUMN]: { rich_text: [{ type: 'text', text: { content: reviewSummary(extra.review) } }] },
      // 릴스는 인스타그램 캡션으로 만들므로 인스타그램을 만든 글만 대기열에 넣는다.
      ...(channelsOf(output).includes('instagram') ? { [NOTION_REELS_COLUMN]: { select: { name: extra.reels || REELS_STATUS.waiting } } } : {}),
      ...(extra.writer?.tokens ? { [NOTION_TOKENS_COLUMN]: { number: Number(extra.writer.tokens) } } : {}),
      ...(extra.writer?.seconds ? { [NOTION_SECONDS_COLUMN]: { number: Math.round(Number(extra.writer.seconds)) } } : {}),
      [NOTION_TONE_COLUMN]: { select: { name: TONES[normalizeTone(extra.tone)] } },
      ...notionSourceProperties(extra),
      ...(extra.textAi ? { [NOTION_TEXT_AI_COLUMN]: { select: { name: extra.textAi } } } : {}),
      ...(extra.imageAi ? { [NOTION_IMAGE_AI_COLUMN]: { select: { name: extra.imageAi } } } : {}),
    } : {}),
  }, prepareNotionContent(token, content, title), docUrl);
  if (extra.extraBlocks?.length) appendNotionBlocks(token, page.id, extra.extraBlocks, 0);
  // 구독 CLI가 쓴 토큰(글 작성 엔진, Gemini 글이면 CLI 이미지 엔진)을 엔진 열에 더한다
  if (extra.writer?.tokens) addUsage(extra.writer.engine === 'gemini' ? extra.writer.image : extra.writer.engine, extra.writer.tokens);
  console.log(page.url);
  return { url: page.url, id: page.id };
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
const NOTION_REVIEW_COLUMN = 'Review';         // 5단계 채점 결과
const NOTION_REELS_COLUMN = 'Reels';           // 7단계 릴스 제작 상태
const NOTION_STORYBOARD_COLUMN = 'Storyboard'; // 7단계 스토리보드 요약
const NOTION_VIDEO_COLUMN = 'Video';           // 7단계 완성 영상
const NOTION_WRITER_COLUMN = 'Writer';         // 예전 열(엔진·모델·이미지·토큰·시간을 한 줄로). '글 작성 AI'·'이미지 AI'·'토큰'·'작성 시간(초)'로 나눠 지웠다. migrateWriter가 옮길 때만 쓴다.
const NOTION_TOKENS_COLUMN = '토큰';             // 글 작성에 쓴 토큰 수(숫자)
const NOTION_SECONDS_COLUMN = '작성 시간(초)';   // 글 작성에 걸린 시간(숫자)
const NOTION_TEXT_AI_COLUMN = '글 작성 AI';    // 선택 열: 예) Gemini API · gemini-3.1-flash-lite
const NOTION_IMAGE_AI_COLUMN = '이미지 AI';
const NOTION_SOURCE_COLUMN = 'GeekNews 원문'; // 뉴스 글의 원문(GeekNews 기사) 링크. 공개 목록에서 눌러 이동한다.
const NOTION_TONE_COLUMN = '톤';               // A/B 테스트: 전문적(기본) / 친근    // 선택 열: 예) Cloudflare FLUX.1 schnell
const REELS_STATUS = { waiting: '대기', working: '제작 중', done: '완료', failed: '실패' };

// Notion 제목에서는 'SNS 콘텐츠 · ' 머리말을 뺀다. Google Docs 파일 이름은 그대로 둔다.
function notionTitle(name) {
  return String(name || '').replace(/^SNS 콘텐츠 · /, '');
}

function notionColumnValues(output) {
  const cut = text => String(text || '').slice(0, 1900);
  return {
    Instagram: cut(`${output.instagramCaption}\n${output.instagramHashtags.join(' ')}`.trim()),
    Blog: cut(`${output.blogTitle}\n${notionBreaks(output.blogIntro)}`.trim()),
    X: cut(output.xThread.map((tweet, index) => `[${index + 1}/${output.xThread.length}] ${tweet}`).join('\n')),
  };
}

function notionColumnProperties(values) {
  return Object.fromEntries(NOTION_COLUMNS.map(name => [name, { rich_text: toNotionRichText(values[name] || '') }]));
}

function ensureNotionColumns(token, databaseId, existing) {
  const missing = {};
  NOTION_COLUMNS.filter(name => existing[name]).forEach(name => { missing[name] = null; });
  if (!existing[NOTION_IMAGE_COLUMN]) missing[NOTION_IMAGE_COLUMN] = { files: {} };
  if (!existing[NOTION_ID_COLUMN]) missing[NOTION_ID_COLUMN] = { rich_text: {} };
  if (!existing[NOTION_CATEGORY_COLUMN]) missing[NOTION_CATEGORY_COLUMN] = { select: {} };
  if (!existing[NOTION_REVIEW_COLUMN]) missing[NOTION_REVIEW_COLUMN] = { rich_text: {} };
  if (!existing[NOTION_REELS_COLUMN]) missing[NOTION_REELS_COLUMN] = { select: { options: Object.values(REELS_STATUS).map(name => ({ name })) } };
  if (!existing[NOTION_STORYBOARD_COLUMN]) missing[NOTION_STORYBOARD_COLUMN] = { rich_text: {} };
  if (!existing[NOTION_VIDEO_COLUMN]) missing[NOTION_VIDEO_COLUMN] = { files: {} };
  if (!existing[NOTION_TOKENS_COLUMN]) missing[NOTION_TOKENS_COLUMN] = { number: { format: 'number_with_commas' } };
  if (!existing[NOTION_SECONDS_COLUMN]) missing[NOTION_SECONDS_COLUMN] = { number: { format: 'number' } };
  if (!existing[NOTION_TEXT_AI_COLUMN]) missing[NOTION_TEXT_AI_COLUMN] = { select: {} };
  if (!existing[NOTION_IMAGE_AI_COLUMN]) missing[NOTION_IMAGE_AI_COLUMN] = { select: {} };
  [NOTION_HN_COLUMN, NOTION_ARTICLE_COLUMN, NOTION_GEEK_COLUMN, NOTION_SOURCE_COLUMN].forEach(name => { if (!existing[name]) missing[name] = { url: {} }; });
  if (!existing[NOTION_TONE_COLUMN]) missing[NOTION_TONE_COLUMN] = { select: { options: Object.values(TONES).map(name => ({ name })) } };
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
// ---------- Hacker News 글(2026-12-11 사용자 결정: 따로 만든 표를 쓰지 않고 원래 표에 '해커뉴스' 카테고리로 저장한다) ----------
const HN_CATEGORY = '해커뉴스';
let ACTIVE_DB = '';
const NOTION_HN_COLUMN = 'Hacker News', NOTION_ARTICLE_COLUMN = '원문 기사', NOTION_GEEK_COLUMN = 'GeekNews 참고';
function hnDatabaseId() { return ''; } // 따로 만든 표는 더 쓰지 않는다(늘 원래 표)
function notionDatabaseId(properties) { return ACTIVE_DB || extractNotionId((properties.getProperty('NOTION_PARENT_ID') || '').trim()); }
function isHnNews(payload) { return !!(payload && payload.newsId && !/^https:\/\/news\.hada\.io\//.test(payload.newsId)); }
function pageSourceUrl(page) { return [NOTION_ARTICLE_COLUMN, NOTION_HN_COLUMN, NOTION_SOURCE_COLUMN].map(name => (page.properties[name] || {}).url).find(Boolean) || ''; }
function chooseTable(payload) {
  ACTIVE_DB = '';
  const properties = PropertiesService.getScriptProperties();
  const hn = hnDatabaseId(properties);
  if (!hn || !payload || String(payload.passcode || '') !== (properties.getProperty('DEMO_PASSCODE') || '')) return;
  if (payload.table === 'hn' || isHnNews(payload)) { ACTIVE_DB = hn; return; }
  if (!/^[0-9a-f-]{32,36}$/i.test(String(payload.pageId || ''))) return;
  const page = notionRequest((properties.getProperty('NOTION_TOKEN') || '').trim(), 'get', `/pages/${String(payload.pageId).replace(/-/g, '')}`);
  if ((page.parent?.database_id || '').replace(/-/g, '') === hn.replace(/-/g, '')) ACTIVE_DB = hn;
}
function notionTable(properties) {
  const token = (properties.getProperty('NOTION_TOKEN') || '').trim();
  const rawParentId = (properties.getProperty('NOTION_PARENT_ID') || '').trim();
  if (!token || !rawParentId) return null;
  const databaseId = notionDatabaseId(properties);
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

// ---------- 엔진별 사용량을 Notion 열에 자동 기록 ----------
// 한 번의 요청(doPost) 동안 쓴 양을 모았다가, 그 요청이 다룬 줄(pageId)에 더한다. 줄이 없으면(채점 등) 응답의 usage로 돌려준다.
// Cloudflare 이미지는 토큰이 아니라 뉴런 단위: FLUX.1 schnell 1024×1024·4단계 ≈ 512 타일 4개×4.8 + 단계 4개×9.6 ≈ 58 뉴런(가격표로 계산한 추정).
const USAGE = {};
const CLOUDFLARE_NEURONS_PER_IMAGE = 58;
const USAGE_COLUMNS = { gemini: 'Gemini 토큰', cloudflare: 'Cloudflare 뉴런', antigravity: 'Antigravity 토큰', codex: 'Codex 토큰', claude: 'Claude Code 토큰' };
function addUsage(key, amount) {
  const n = Math.round(Number(amount) || 0);
  if (n > 0 && USAGE_COLUMNS[key]) USAGE[key] = (USAGE[key] || 0) + n;
}
function addUsageFrom(usage) {
  if (usage && typeof usage === 'object') Object.entries(usage).forEach(([key, n]) => addUsage(key, n));
}
// 무료 한도가 공개된 것은 하루 누적으로 %를 계산한다. Cloudflare Workers AI 무료: 하루 10,000 뉴런(UTC 0시 = 한국 오전 9시 초기화).
// Gemini API 무료 한도는 모델마다 '하루 요청 수'라 GEMINI_DAILY_REQUESTS 스크립트 속성을 넣었을 때만 %로 적고, 없으면 오늘 쓴 횟수·토큰만 적는다.
const CLOUDFLARE_DAILY_NEURONS = 10000;
let GEMINI_CALLS = 0;
function dailyUsage() {
  const properties = PropertiesService.getScriptProperties();
  const day = new Date().toISOString().slice(0, 10);
  let saved = {};
  try { saved = JSON.parse(properties.getProperty('USAGE_TODAY') || '{}'); } catch (error) { saved = {}; }
  if (saved.day !== day) saved = { day, cloudflare: 0, gemini: 0, geminiCalls: 0 };
  saved.cloudflare += USAGE.cloudflare || 0; saved.gemini += USAGE.gemini || 0; saved.geminiCalls += GEMINI_CALLS;
  properties.setProperty('USAGE_TODAY', JSON.stringify(saved));
  const lines = {};
  if (USAGE.cloudflare) lines.cloudflare = `오늘 ${Math.round(saved.cloudflare / CLOUDFLARE_DAILY_NEURONS * 100)}% 사용 (${saved.cloudflare.toLocaleString()} / 10,000 뉴런, 추정)`;
  if (USAGE.gemini) {
    const limit = Number(properties.getProperty('GEMINI_DAILY_REQUESTS')) || 0;
    lines.gemini = limit ? `오늘 ${Math.round(saved.geminiCalls / limit * 100)}% 사용 (${saved.geminiCalls}회 / ${limit}회)` : `오늘 ${saved.geminiCalls}회 · ${saved.gemini.toLocaleString()} 토큰 (무료 한도는 요청 수 기준)`;
  }
  return lines;
}
const PLAN_LABELS = { antigravity: 'Antigravity', codex: 'Codex', claude: 'Claude Code', gemini: 'Gemini API', cloudflare: 'Cloudflare' };
const NOTION_PLAN_COLUMN = '요금제 사용률';
function recordUsage(pageId, plan) {
  plan = plan && typeof plan === 'object' ? plan : {};
  if (!Object.keys(USAGE).length && !Object.keys(plan).length) return null;
  const properties = PropertiesService.getScriptProperties();
  const table = notionTable(properties);
  if (!table) return null;
  const page = notionRequest(table.token, 'get', `/pages/${String(pageId).replace(/-/g, '')}`);
  if ((page.parent?.database_id || '').replace(/-/g, '') !== String(table.databaseId).replace(/-/g, '')) return null; // 다른 표(세미나 B 등)는 기록하지 않는다
  const missing = Object.fromEntries(Object.keys(USAGE).map(k => USAGE_COLUMNS[k]).filter(name => !page.properties[name]).map(name => [name, { number: { format: 'number_with_commas' } }]));
  if (!page.properties[NOTION_PLAN_COLUMN]) missing[NOTION_PLAN_COLUMN] = { rich_text: {} };
  if (Object.keys(missing).length) notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { properties: missing });
  const patch = {};
  Object.entries(USAGE).forEach(([key, n]) => { const name = USAGE_COLUMNS[key]; patch[name] = { number: ((page.properties[name] || {}).number || 0) + n }; });
  // 요금제 사용률: 엔진마다 한 줄, 그 엔진을 마지막으로 쓴 때의 값으로 바꿔 적는다(예: 'Codex: 주간 56% · 5시간 3% 사용 (12/09 23:50)')
  const now = Utilities.formatDate(new Date(), 'Asia/Seoul', 'MM/dd HH:mm');
  const fresh = { ...dailyUsage(), ...plan };
  const old = ((page.properties[NOTION_PLAN_COLUMN] || {}).rich_text || []).map(t => t.plain_text).join('').split('\n').filter(Boolean);
  const byName = Object.fromEntries(old.map(line => [line.split(':')[0], line]));
  Object.entries(fresh).forEach(([key, text]) => { if (PLAN_LABELS[key] && text) byName[PLAN_LABELS[key]] = `${PLAN_LABELS[key]}: ${String(text).slice(0, 120)} (${now})`; });
  const order = Object.values(PLAN_LABELS);
  const text = Object.keys(byName).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(k => byName[k]).join('\n');
  if (text) patch[NOTION_PLAN_COLUMN] = { rich_text: toNotionRichText(text.slice(0, 1900)) };
  notionRequest(table.token, 'patch', `/pages/${page.id}`, { properties: patch });
  return { ...USAGE };
}
// doPost 끝에서 부른다: 다룬 줄이 있으면 그 줄에 기록, 없으면 응답에 usage를 붙여 작성 서비스가 나중 저장 때 넘기게 한다.
function settleUsage(output, payload) {
  try {
    const plan = payload && payload.plan;
    if ((!Object.keys(USAGE).length && !(plan && Object.keys(plan).length)) || !output || typeof output !== 'object' || Array.isArray(output) || output.error) return;
    const pageId = output.notionPageId || output.pageId || payload?.pageId;
    if (pageId) recordUsage(pageId, plan); else output.usage = { ...USAGE };
  } catch (error) { console.warn(`사용량 기록 실패: ${error.message}`); }
}
