// 5단계: 퓨샷(예시 기반) 생성, 별도 모델 채점, 조건부 재생성.
// 근거 문서: 5단계_퓨샷-상업성/퓨샷_통합실행계획.md
// 예시 데이터(FEW_SHOT_EXAMPLES)는 퓨샷예시.gs(자동 생성)에 있다.

const JUDGE_MODEL = 'gemini-3.5-flash-lite'; // 생성(gemini-3.1-flash-lite)과 다른 모델이 채점한다.
const MAX_REVISIONS = 2;                       // 통과 조건 실패 시 다시 쓰는 최대 횟수
const PLATFORM_KEYS = { Instagram: 'instagram', Blog: 'blog', X: 'x' };

// 상업성(저장·공유·검색 유입) 원칙. 모든 방식(zero/static/dynamic)에 공통으로 들어간다.
const COMMERCIAL_RULES = `
상업성 원칙(저장·공유·검색 유입):
- 첫 문장에서 독자가 얻을 결과, 의외의 사실, 독자가 겪는 장면 중 하나를 보여 준다. 인사말, '오늘은 ~를 알아보겠습니다', '여러분'으로 시작하지 않는다.
- 각 채널 끝에서 다시 볼 상황을 함께 말하며 저장·북마크·공유·댓글 중 하나를 자연스럽게 권한다. 인스타그램은 저장, 블로그는 검색한 독자가 바로 할 다음 행동을 쓴다. X는 이 권유를 하지 않는다: '타래로 정리'·🧵 같은 예고, '북마크 해두셈'·'저장'·'재게시' 같은 부탁 없이 마지막 트윗은 정리로 끝낸다(X 글은 카드뉴스 모아 말풍선에 그대로 쓰인다).
- 상품·서비스·게임·도구를 소개할 때는 기능을 나열하지 말고 독자의 장면 안에서 쓰임을 보여 준다. 참고 정보에 협찬·광고·자사 홍보 표시가 있으면 인스타그램 첫 줄과 블로그 도입에 '광고' 또는 '자사 홍보'를 밝힌다.
- '꿀팁 대방출', '놓치지 마세요', '마법 같은', '대공개', '필수템' 같은 상투어와 과장, 근거 없는 최상급을 쓰지 않는다.
- 불리하거나 한계가 있는 정보(안 되는 경우, 확인이 필요한 조건)를 한 번은 밝힌다.`;

// 주제·참고 정보·카테고리에서 콘텐츠 유형 태그를 추정한다. 앞에 있을수록 우선한다.
function inferContentTags(answers, category, isNews) {
  const text = `${category || ''} ${answers[FIELDS[0]] || ''} ${answers[FIELDS[2]] || ''}`;
  const tags = [];
  if (/할인|출시|이벤트|오픈|신제품|특가|프로모션|세일|쿠폰|런칭|협찬|광고/.test(text)) tags.push('marketing');
  if (/로블록스|게임|추천|모음|리스트|베스트|TOP|순위/i.test(text)) tags.push('curation');
  if (/후기|해봤|해 봤|경험|체험|년\s*차|일기|직접|써봤|써 봤|이야기/.test(text)) tags.push('experience');
  if (isNews || /뉴스|트렌드|발표|업데이트|동향/.test(text)) tags.push('trend');
  if (/방법|팁|가지|정리|체크|가이드|하는 법|단계|확인/.test(text) || !tags.length) tags.push('info');
  return tags;
}

// mode: 'zero'(예시 없음) | 'static'(플랫폼별 고정 예시) | 'dynamic'(태그로 고른 예시)
function selectFewShot(mode, tags) {
  if (mode === 'zero') return [];
  return Object.keys(PLATFORM_KEYS).map(platform => {
    const pool = FEW_SHOT_EXAMPLES.filter(example => example.platform === platform);
    if (mode === 'static') return pool.find(example => example.static_set) || pool[0];
    const score = example => tags.reduce((sum, tag, i) => sum + (example.content_tags.includes(tag) ? (i === 0 ? 3 : 1) : 0), 0)
      + (example.static_set ? 0.1 : 0);
    return pool.slice().sort((a, b) => score(b) - score(a))[0];
  }).filter(Boolean);
}

// compact(구독 CLI용, 토큰 절약): 팩트 시트·지킬 것은 빼고 전개 순서·피할 것·좋은 출력 앞부분(600자)만 넣는다.
function fewShotPrompt(examples, compact) {
  if (!examples.length) return '';
  const blocks = examples.map(example => compact ? `## ${example.platform} 예시 (${example.sub_format})
전개 순서: ${example.rhetorical_skeleton.join(' → ')}
피할 것: ${example.avoid_rules.join(' / ')}
좋은 출력(앞부분):
"""
${String(example.good).slice(0, 600)}
"""` : `## ${example.platform} 예시 (${example.sub_format}, ${example.id})
팩트 시트: ${JSON.stringify(example.brief)}
전개 순서(스켈레톤): ${example.rhetorical_skeleton.join(' → ')}
지킬 것: ${example.style_rules.join(' / ')}
피할 것: ${example.avoid_rules.join(' / ')}
좋은 출력:
"""
${example.good}
"""
나쁜 출력이 실패하는 이유: ${example.whyAntiFails}`);
  return `

[참고 예시 — 구조만 참고한다. 말투는 따르지 않는다]
아래 예시 속 가게, 금액, 시간, 인물은 모두 가상이다. 예시의 사실과 문장을 결과에 옮기지 않는다.
소재를 지웠을 때 남는 전개 순서(스켈레톤), 첫 문장을 여는 방식, 끝맺는 방식만 이번 주제에 맞게 옮긴다.
말투·어미·문체(예시의 '~다'체, 담백한 해요체, 'brand_tone', '지킬 것' 속 말투 규칙 포함)는 따르지 않는다. 말투는 위 톤앤매너를 따른다.
분량·개수·스레드 형식 같은 출력 규칙은 위의 규칙을 따른다. 예를 들어 X 예시가 한 편짜리 글이어도 결과는 규칙대로 스레드로 쓴다.
${blocks.join('\n\n')}`;
}

// 예시 문장을 그대로 옮겼는지 코드로 확인한다(공백 제외 20자 이상 일치).
function copiedFromExamples(output) {
  const squash = text => String(text || '').replace(/\s+/g, '');
  const produced = squash([output.instagramCaption, output.blogIntro, ...(output.blogSections || []).map(s => s.body), ...(output.xThread || [])].join(''));
  const hits = [];
  FEW_SHOT_EXAMPLES.forEach(example => {
    const source = squash(example.good);
    for (let i = 0; i + 20 <= source.length; i += 5) {
      if (produced.includes(source.slice(i, i + 20))) { hits.push(example.id); break; }
    }
  });
  return hits;
}

function outputText(output) {
  return {
    instagram: `${output.instagramCaption}\n${(output.instagramHashtags || []).join(' ')}`,
    blog: [output.blogTitle, output.blogIntro, ...(output.blogSections || []).map(s => `## ${s.heading}\n${s.body}`)].join('\n\n'),
    x: (output.xThread || []).map((tweet, i) => `[${i + 1}] ${tweet}`).join('\n'),
  };
}

const SCORE_ITEM = { type: 'integer', minimum: 1, maximum: 5 };
const SCORE_SET = { type: 'object', properties: { hook: SCORE_ITEM, flow: SCORE_ITEM, rhythm: SCORE_ITEM, native: SCORE_ITEM }, required: ['hook', 'flow', 'rhythm', 'native'] };

// LLM-as-a-Judge: 통과 조건(탈락 기준)과 구조 점수(1·3·5 기준)를 따로 낸다. 성과 증거는 생성 단계에서 알 수 없으므로 매기지 않는다.
function reviewOutput(apiKey, answers, output) {
  const texts = outputText(output);
  const channels = channelsOf(output);
  const titles = { instagram: '인스타그램', blog: '블로그', x: 'X' };
  const prompt = `너는 SNS 콘텐츠 편집장이다. 아래 입력(팩트 시트)과 세 채널 결과를 검수한다. 한국어로 답한다.

[통과 조건] 하나라도 어기면 false.
- facts_ok: 입력에 없는 구체 사실(수치, 통계, 가격, 날짜, 연구·기관 이름, 실제 인물·후기, 인용문)을 지어내지 않았다. 널리 알려진 일반 상식과 조언은 지어낸 사실로 보지 않는다.
- disclosure_ok: 입력에 협찬·광고·자사 홍보 표시가 있으면 인스타그램과 블로그에 밝혔다. 표시가 없으면 true.
- 문제가 있으면 issues에 '채널: 문제 문장 → 고칠 방향'으로 적는다.

[구조 점수] 채널별 1~5 정수. 기준점:
- hook(첫 문장): 1 인사말·예고만 / 3 주제는 분명하나 평범 / 5 결과·의외의 사실·장면으로 다음 문장을 읽게 만든다
- flow(전개): 1 항목 나열만 / 3 순서는 있으나 보상이 약함 / 5 앞에서 던진 궁금증을 단계적으로 풀고 끝에서 보상한다
- rhythm(리듬): 1 문장 길이와 어미가 단조롭고 상투어가 많음 / 3 무난 / 5 단문·장문이 섞이고 상투어가 없다
- native(플랫폼 적합): 1 다른 채널 글을 옮긴 듯함 / 3 형식은 맞음 / 5 그 채널 사용자가 쓴 것처럼 자연스럽다

ai_isms에는 AI가 쓴 티가 나는 표현을 그대로 최대 5개 적는다.

입력: ${JSON.stringify(Object.fromEntries(FIELDS.map(f => [f, answers[f] || ''])))}
${channels.map(key => `[${titles[key]}]\n${texts[key]}`).join('\n')}
(채점 대상은 위 ${channels.length}개 채널뿐이다.)`;
  const parts = callGemini(apiKey, JUDGE_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseJsonSchema: {
        type: 'object',
        properties: {
          facts_ok: { type: 'boolean' }, disclosure_ok: { type: 'boolean' },
          issues: { type: 'array', items: { type: 'string' } },
          scores: { type: 'object', properties: Object.fromEntries(channels.map(key => [key, SCORE_SET])), required: channels },
          ai_isms: { type: 'array', items: { type: 'string' } },
        },
        required: ['facts_ok', 'disclosure_ok', 'issues', 'scores', 'ai_isms'],
      },
    },
  });
  const review = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join(''));
  review.copied = copiedFromExamples(output);
  review.no_copy_ok = !review.copied.length;
  review.pass = review.facts_ok && review.disclosure_ok && review.no_copy_ok;
  const all = channels.flatMap(key => Object.values(review.scores[key] || {}));
  review.average = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length * 100) / 100 : null;
  return review;
}

// 생성 → 채점 → (실패 시) 지적 사항을 넣어 다시 생성. 최대 MAX_REVISIONS번 고치고, 그래도 실패하면 '검토 필요'로 표시한다.
function generateReviewed(apiKey, answers, options) {
  const tags = options.tags || inferContentTags(answers, options.category, options.isNews);
  const examples = selectFewShot(options.mode || 'dynamic', tags);
  let output = generateText(apiKey, answers, { examples, channels: options.channels, tone: options.tone });
  let review = reviewOutput(apiKey, answers, output);
  let revisions = 0;
  while (!review.pass && revisions < MAX_REVISIONS) {
    revisions++;
    const issues = [...review.issues, ...(review.no_copy_ok ? [] : [`예시(${review.copied.join(', ')}) 문장을 그대로 옮겼다. 새 문장으로 쓴다.`])];
    console.log(`채점 통과 실패, 다시 생성 ${revisions}회: ${issues.join(' / ')}`);
    output = generateText(apiKey, answers, { examples, channels: options.channels, tone: options.tone, feedback: issues });
    review = reviewOutput(apiKey, answers, output);
  }
  review.revisions = revisions;
  review.status = review.pass ? '통과' : '검토 필요';
  review.mode = options.mode || 'dynamic';
  review.tags = tags;
  review.examples = examples.filter(example => channelsOf(output).includes(PLATFORM_KEYS[example.platform])).map(example => example.id);
  return { output, review };
}

function reviewSummary(review) {
  if (!review) return '';
  const avg = review.average == null ? '-' : review.average.toFixed(2);
  const issues = review.pass ? '' : ` · ${review.issues.concat(review.copied.length ? [`예시 복제: ${review.copied.join(', ')}`] : []).join(' / ')}`;
  return `${review.status} · 구조 평균 ${avg}/5 · 재생성 ${review.revisions}회 · ${review.mode}(${review.examples.join(', ') || '예시 없음'})${issues}`.slice(0, 1900);
}

// ---- 비교 실험(zero / static / dynamic). 저장하지 않고 결과와 채점만 돌려준다.
const AI_ISM_PATTERN = /알아보겠습니다|알아볼까요|여러분|놓치지 마세요|특별한|꿀팁|대공개|대방출|마법|필수템|지금 바로|확인해 ?보세요|완벽(한|하게)|최고의/g;

function textMetrics(output) {
  const count = (text, pattern) => (String(text || '').match(pattern) || []).length;
  const emoji = /\p{Extended_Pictographic}/gu;
  const texts = outputText(output);
  return {
    captionChars: Array.from(output.instagramCaption || '').length,
    captionEmoji: count(output.instagramCaption, emoji),
    blogChars: Array.from([output.blogIntro, ...(output.blogSections || []).map(s => s.body)].join('')).length,
    tweets: (output.xThread || []).length,
    tweetChars: (output.xThread || []).map(t => Array.from(t).length),
    aiIsms: { instagram: count(texts.instagram, AI_ISM_PATTERN), blog: count(texts.blog, AI_ISM_PATTERN), x: count(texts.x, AI_ISM_PATTERN) },
  };
}

// 플랫폼 라벨, 해시태그, 이모지, 번호 표식을 지운 세 글을 섞어 어느 채널 글인지 맞히게 한다(우연 수준 33%).
function recognizePlatforms(apiKey, output) {
  const strip = text => String(text || '').replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\p{Extended_Pictographic}|️|⃣/gu, '')
    .replace(/^\[\d+\]\s*/gm, '').replace(/^##\s*/gm, '').replace(/\n{2,}/g, '\n').trim().slice(0, 1500);
  const texts = outputText(output);
  const order = ['instagram', 'blog', 'x'].sort(() => Math.random() - 0.5);
  const labels = ['A', 'B', 'C'];
  const prompt = `세 글은 같은 주제로 인스타그램 캡션, 블로그 글, X(트위터) 스레드 중 하나씩을 위해 쓴 것이다. 해시태그·이모지·번호는 지웠다.
각 글이 어느 채널용인지 하나씩 고른다. 같은 채널을 두 번 고르지 않는다.
${order.map((key, i) => `[${labels[i]}]\n${strip(texts[key])}`).join('\n\n')}`;
  const parts = callGemini(apiKey, JUDGE_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0, responseMimeType: 'application/json',
      responseJsonSchema: { type: 'object', properties: Object.fromEntries(labels.map(l => [l, { type: 'string', enum: ['instagram', 'blog', 'x'] }])), required: labels },
    },
  });
  const guess = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join(''));
  return order.map((truth, i) => ({ truth, guess: guess[labels[i]] }));
}

function runExperiment(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const mode = ['zero', 'static', 'dynamic'].includes(request.mode) ? request.mode : 'dynamic';
  const sheet = request.sheet || {};
  const answers = { [FIELDS[0]]: String(sheet.topic || '').slice(0, 100), [FIELDS[1]]: String(sheet.audience || '').slice(0, 100), [FIELDS[2]]: String(sheet.info || '').slice(0, 1000) };
  if (!answers[FIELDS[0]]) throw new Error('sheet.topic이 필요합니다.');
  const apiKey = properties.getProperty('GEMINI_API_KEY');
  const started = Date.now();
  // 실험에서는 재생성 없이 첫 결과를 채점한다(방식 간 차이를 보기 위해).
  const tags = inferContentTags(answers, sheet.category, false);
  const examples = selectFewShot(mode, tags);
  const output = generateText(apiKey, answers, { examples });
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  const review = reviewOutput(apiKey, answers, output);
  let recognition = [];
  try { recognition = recognizePlatforms(apiKey, output); } catch (error) { console.log(`변별력 테스트 실패: ${error.message}`); }
  return { mode, tags, examples: examples.map(e => e.id), seconds, output, review, metrics: textMetrics(output), recognition };
}
