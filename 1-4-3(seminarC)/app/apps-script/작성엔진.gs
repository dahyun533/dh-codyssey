// 작성 엔진 선택. 기본은 Gemini 무료 API(createContent 안에서 바로 생성)이고,
// 사용자가 Claude Code·Codex·Antigravity CLI를 고르면 내 PC의 작성 서비스(app/writer)가 아래 세 요청을 차례로 부른다.
//   1) prompt  : Gemini와 똑같은 프롬프트·응답 형식·퓨샷 예시를 받는다
//   2) review  : CLI가 쓴 글을 형식 검사 + 편집장 채점(5단계)한다. 실패하면 지적 사항을 받아 다시 쓴다(최대 2회)
//   3) publish : 이미지(기본 Cloudflare, 또는 CLI가 만든 이미지) → Google Docs → Notion 저장
// API 키는 여전히 Apps Script에만 있고, CLI는 각자 로그인한 구독 계정으로 실행된다.

const WRITER_ENGINES = ['gemini', 'claude', 'codex', 'antigravity'];

function writerPrompt(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const job = demoJob(request);
  const tags = inferContentTags(job.answers, job.category, !!job.news);
  const examples = selectFewShot(job.mode, tags);
  const feedback = Array.isArray(request.feedback) ? request.feedback.map(String).slice(0, 12) : [];
  const { prompt, count, schema, channels } = buildGeneration(job.answers, { examples, feedback, channels: job.channels, tone: job.tone, compact: !!request.compact });
  return {
    prompt: `${prompt}\n\n응답은 주어진 JSON 형식 하나만 출력한다. 설명이나 코드 블록 표시를 붙이지 않는다.`,
    schema, count, tags, channels, examples: examples.filter(example => channels.includes(PLATFORM_KEYS[example.platform])).map(example => example.id),
  };
}

function writerReview(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const job = demoJob(request);
  const output = checkWrittenOutput(request.output, job.channels);
  const count = countIn(job.answers[FIELDS[0]], '가지|단계|곳|선(?![가-힣])|개(?![월년])');
  const last = !!request.last;
  const problems = findProblems(output, last ? 50 : 70, last ? 0 : 300, last ? 500 : 1200, count);
  const review = reviewOutput(properties.getProperty('GEMINI_API_KEY'), job.answers, output);
  if (problems.length) { review.pass = false; review.issues = [...problems, ...review.issues]; }
  if (!review.no_copy_ok) review.issues.push(`예시(${review.copied.join(', ')}) 문장을 그대로 옮겼다. 새 문장으로 쓴다.`);
  return { output, review, pass: review.pass, issues: review.issues };
}

function writerPublish(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const job = demoJob(request);
  const output = checkWrittenOutput(request.output, job.channels);
  const tags = inferContentTags(job.answers, job.category, !!job.news);
  const review = request.review && typeof request.review === 'object'
    ? request.review : reviewOutput(properties.getProperty('GEMINI_API_KEY'), job.answers, output);
  Object.assign(review, {
    revisions: Number(request.revisions) || 0, status: review.pass ? '통과' : '검토 필요', mode: job.mode, tags,
    examples: Array.isArray(review.examples) ? review.examples : selectFewShot(job.mode, tags).map(example => example.id),
    issues: Array.isArray(review.issues) ? review.issues : [], copied: Array.isArray(review.copied) ? review.copied : [],
  });
  const writer = request.writer || {};
  job.writer = {
    engine: WRITER_ENGINES.includes(writer.engine) ? writer.engine : 'gemini',
    model: String(writer.model || '').slice(0, 60), image: String(writer.image || 'cloudflare').slice(0, 20),
    tokens: Number(writer.tokens) || 0, seconds: Number(writer.seconds) || 0,
  };
  job.written = { output, review };
  job.images = writtenImages(properties, output, request.images);
  return createContent(properties, job);
}

// CLI 결과는 밖에서 들어온 값이라 형식과 길이를 다시 확인하고 코드로 고칠 수 있는 것은 정리한다.
function checkWrittenOutput(raw, channels) {
  const output = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!output || typeof output !== 'object') throw new Error('작성 결과가 비어 있습니다.');
  const picked = normalizeChannels(channels);
  const missing = ['imagePrompts', ...picked.flatMap(key => CHANNELS[key].keys)].filter(key => output[key] == null);
  if (missing.length) throw new Error(`작성 결과에 빠진 항목이 있습니다: ${missing.join(', ')}`);
  if (JSON.stringify(output).length > 60000) throw new Error('작성 결과가 너무 깁니다.');
  Object.keys(CHANNELS).filter(key => !picked.includes(key)).forEach(key => CHANNELS[key].keys.forEach(field => delete output[field]));
  fillChannels(output, picked);
  tidyOutput(output);
  return output;
}

// CLI가 만든 이미지(base64)를 쓰고, 모자란 장수는 기본 Cloudflare로 채운다.
function writtenImages(properties, output, images) {
  const sections = output.blogSections.filter(section => section.imagePrompt);
  if (!images || typeof images !== 'object') return null;
  const toBlob = (item, name) => {
    const mime = /^image\/(png|jpeg|webp)$/.test(item?.mime) ? item.mime : 'image/png';
    const bytes = Utilities.base64Decode(String(item?.data || ''));
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) return null;
    return Utilities.newBlob(bytes, mime, `${name}.${mime.split('/')[1]}`);
  };
  const hero = (images.hero || []).slice(0, 2).map((item, i) => toBlob(item, `대표이미지${i ? `_${i + 1}` : ''}`)).filter(Boolean);
  const sectionBlobs = sections.map((_, i) => toBlob((images.sections || [])[i], `블로그이미지_${i + 1}`));
  const missingHero = hero.length ? [] : output.imagePrompts;
  const missingSections = sections.map((section, i) => (sectionBlobs[i] ? null : section.imagePrompt));
  const fill = missingHero.concat(missingSections.filter(Boolean));
  const filled = fill.length ? generateImages(properties, fill) : [];
  const finalHero = hero.length ? hero : filled.slice(0, missingHero.length).filter(Boolean);
  let next = missingHero.length;
  const finalSections = sectionBlobs.map(blob => blob || filled[next++]);
  return { images: finalHero, sectionImages: finalSections, filled: filled.length };
}

const IMAGE_AI_LABELS = { cloudflare: 'Cloudflare FLUX.1 schnell', codex: 'Codex CLI 이미지(ChatGPT)', antigravity: 'Antigravity CLI 이미지', 'claude-svg': 'Claude SVG 일러스트' };

// 글은 Gemini(무료)로 쓰고 이미지만 구독 CLI로 만들 때: 채점까지 끝난 글을 저장 없이 돌려준다. 저장은 publish에서 한다.
function writerDraft(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const job = demoJob(request);
  return generateReviewed(properties.getProperty('GEMINI_API_KEY'), job.answers, {
    mode: ['zero', 'static', 'dynamic'].includes(job.mode) ? job.mode : 'dynamic', category: job.category, isNews: !!job.news, channels: job.channels,
    tone: job.tone,
  });
}
const TEXT_AI_LABELS = { gemini: 'Gemini API', claude: 'Claude Code CLI', codex: 'Codex CLI', antigravity: 'Antigravity CLI' };

// Notion '글 작성 AI' 열: 엔진과 모델. 선택(select) 값이라 쉼표를 쓰지 않는다.
function textAiLabel(writer) {
  const engine = TEXT_AI_LABELS[writer?.engine] || TEXT_AI_LABELS.gemini;
  const model = writer?.model || (writer?.engine && writer.engine !== 'gemini' ? '' : TEXT_MODEL);
  return `${engine}${model ? ` · ${model}` : ''}`.replace(/,/g, ' ').slice(0, 100);
}

// Notion '이미지 AI' 열: 실제로 쓰인 출처. 대표(로블록스 썸네일)·CLI 이미지·Cloudflare로 채운 부족분을 구분한다.
function imageAiLabel(job) {
  const flux = IMAGE_AI_LABELS.cloudflare;
  if (job.heroImages?.length) return `Roblox 공식 썸네일 + ${flux}`;
  const chosen = IMAGE_AI_LABELS[job.writer?.image] || flux;
  if (!job.images || chosen === flux) return flux;
  return job.images.filled ? `${chosen} + ${flux}(부족분)` : chosen;
}

function writerSummary(writer) {
  if (!writer) return '';
  const engine = { gemini: 'Gemini API', claude: 'Claude Code CLI', codex: 'Codex CLI', antigravity: 'Antigravity CLI' }[writer.engine] || writer.engine;
  const parts = [`${engine}${writer.model ? ` (${writer.model})` : ''}`, `이미지 ${writer.image || 'cloudflare'}`];
  if (writer.tokens) parts.push(`토큰 ${writer.tokens.toLocaleString('en-US')}`);
  if (writer.seconds) parts.push(`${Math.round(writer.seconds)}초`);
  return parts.join(' · ');
}
