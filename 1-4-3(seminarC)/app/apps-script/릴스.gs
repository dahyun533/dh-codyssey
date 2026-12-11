// 7단계: Notion에 저장된 인스타그램 캡션 → 릴스 스토리보드 → (n8n·렌더러가 만든) 영상을 다시 Notion에 붙인다.
// 스토리보드 규칙은 7단계_릴스-스토리보드-영상/skill/*.md 이고, n8n이 렌더러에서 읽어 guide로 보낸다.
// 장면 값(setting, props 등)은 렌더러(app/renderer)가 그릴 수 있는 목록으로 제한한다. 목록을 바꾸면 양쪽을 같이 바꾼다.

const REELS = {
  palettes: ['peach', 'mint', 'lavender', 'sky', 'lemon'],
  settings: ['desk', 'room', 'city', 'island', 'space', 'stage', 'lab', 'shop', 'park', 'game'],
  props: ['phone', 'laptop', 'book', 'magnifier', 'check', 'question', 'clock', 'coin', 'chart', 'lightbulb', 'shield',
    'gift', 'house', 'controller', 'cup', 'plant', 'star', 'heart', 'rocket', 'document'],
  actions: ['wave', 'think', 'surprised', 'point', 'jump', 'nod', 'walk', 'celebrate'],
  cameras: ['push_in', 'pull_out', 'orbit', 'pan_left', 'pan_right', 'rise', 'static_wobble'],
  motions: ['pop', 'float', 'spin', 'stack', 'burst', 'none'],
  beats: ['hook', 'setup', 'point', 'twist', 'payoff', 'cta'],
  graphics: ['none', 'compare', 'flow', 'emoji', 'count', 'list'],
  styles: ['classic', 'cosmos'],
  // cosmos: 문장마다 바뀌는 디오라마(moment). 소품은 cosmos 전용 소품까지.
  momentProps: ['phone', 'laptop', 'book', 'magnifier', 'check', 'question', 'clock', 'coin', 'chart', 'lightbulb', 'shield', 'gift', 'house', 'controller', 'cup', 'plant', 'star', 'heart', 'rocket', 'document', 'robot', 'pizza', 'cloud', 'bolt', 'screw', 'trophy'],
  fx: ['burst', 'rain', 'spin', 'grow', 'pop'],
  // cosmos: 문장마다 모아 표정(face)과 개그 연출(gag). 렌더러 템플릿과 1:1.
  faces: ['normal', 'happy', 'surprised', 'scream', 'wow', 'dazed', 'cool', 'tease', 'oops', 'sad', 'think', 'love', 'angry'],
  gags: ['none', 'pile', 'snatch', 'tease', 'regret', 'dive'],
};

// moments.act('표정|개그|물건|cue')를 렌더러 값(face·gag·item·cue)으로 푼다. 모르는 값은 버린다.
function parseMoment(line) {
  // 이미 정리된 객체(사실 검사 뒤 다시 정리할 때)면 표정·개그 값을 act로 되살린다. 안 그러면 두 번째 정리에서 모두 normal이 된다.
  if (line && typeof line === 'object') return line.act ? line : { ...line, act: [line.face || '', line.gag || '', line.item || '', line.cue || ''].join('|') };
  const [props, fx, setting, face, gag, item, cue, sign, focus, gloss, screen] = String(line || '').split('|').map(v => v.trim());
  return { props: String(props || '').split(',').map(v => v.trim()).filter(Boolean), fx, setting, act: [face, gag, item, cue].join('|'), sign, focus: focus === 'focus', gloss, screen };
}
function parseAct(act) {
  const [face, gag, item, cue] = String(act || '').split('|').map(v => v.trim());
  return { face: REELS.faces.includes(face) ? face : 'normal', gag: REELS.gags.includes(gag) && gag !== 'none' ? gag : '', cue: String(cue || '').slice(0, 16), ...(REELS.momentProps.includes(item) ? { item } : {}) };
}

function reelsTable(properties) {
  const table = notionTable(properties);
  if (!table) throw new Error('NOTION_TOKEN과 NOTION_PARENT_ID(데이터베이스)를 설정하세요.');
  return table;
}

function richText(page, name) {
  const prop = page.properties[name] || {};
  return (prop.rich_text || prop.title || []).map(part => part.plain_text).join('');
}

function cleanPageId(id) {
  const value = String(id || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(value)) throw new Error('pageId가 올바르지 않습니다.');
  return value;
}

// Reels 열이 '대기'인 줄(새로 만든 글, 또는 Notion에서 직접 '대기'로 바꾼 예전 글)을 오래된 순으로 준다.
function listReelsQueue(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  return queryNotionDatabase(table.token, table.databaseId, {
    filter: { property: NOTION_REELS_COLUMN, select: { equals: REELS_STATUS.waiting } },
    sorts: [{ timestamp: 'created_time', direction: request.order === 'newest' ? 'descending' : 'ascending' }],
  }, Math.min(Number(request.limit) || 1, 20)).map(page => ({
    pageId: page.id, url: page.url, title: notionHeadline(pageTitle(page, table.titleKey)),
    category: ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '',
  }));
}

function setReelsStatus(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const status = Object.values(REELS_STATUS).includes(request.status) ? request.status : REELS_STATUS.failed;
  const { token } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  notionRequest(token, 'patch', `/pages/${pageId}`, { properties: { [NOTION_REELS_COLUMN]: { select: { name: status } } } });
  if (request.note) appendNotionBlocks(token, pageId, [notionBlock('paragraph', `릴스 ${status}: ${String(request.note).slice(0, 1500)}`)], 0);
  return { pageId, status };
}

const STORYBOARD_SCHEMA = {
  type: 'object',
  properties: {
    candidates: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', properties: {
      idea: { type: 'string' }, hook: { type: 'string' }, why: { type: 'string' },
      score: { type: 'integer', minimum: 1, maximum: 10 },
    }, required: ['idea', 'hook', 'why', 'score'] } },
    chosen: { type: 'integer', minimum: 0, maximum: 2 },
    title: { type: 'string' },
    logline: { type: 'string' },
    palette: { type: 'string', enum: REELS.palettes },
    scenes: { type: 'array', maxItems: 8, items: { type: 'object', properties: {
      beat: { type: 'string', enum: REELS.beats },
      narration: { type: 'string' },
      caption: { type: 'string' },
      badge: { type: 'string' },
      setting: { type: 'string', enum: REELS.settings },
      props: { type: 'array', maxItems: 3, items: { type: 'string', enum: REELS.props } },
      character: { type: 'string', enum: REELS.actions },
      camera: { type: 'string', enum: REELS.cameras },
      motion: { type: 'string', enum: REELS.motions },
      visual: { type: 'string' },
      // cosmos: 소리 없이 봐도 이해되는 작은 주석 자막(그림 카드 아래에 한 번에 뜬다). 22자 안팎 한 줄
      note: { type: 'string' },
      // cosmos 스타일의 모션그래픽 카드(classic 렌더러는 무시한다)
      graphic: { type: 'object', properties: {
        type: { type: 'string', enum: REELS.graphics }, value: { type: 'string' },
        items: { type: 'array', maxItems: 4, items: { type: 'object', properties: { icon: { type: 'string' }, label: { type: 'string' } }, required: ['icon', 'label'] } },
      }, required: ['type', 'value', 'items'] },
      // 내레이션 문장마다 하나: 그 문장에 맞게 디오라마 소품·효과·무대를 바꾼다(cosmos)
      // 문장마다 한 줄: '소품,소품|등장효과|무대|표정|개그|쏟아질물건|cue|팻말|focus|팻말풀이|화면줄' (예: 'pizza,robot|rain||dazed|pile|pizza|백 판||||', 'document,phone|pop||scream|dive|phone|빈 문서|VoiceOver||글 읽어 주는 앱|🔊 VoiceOver/읽는 중…/!빈 문서'). dive면 쏟아질물건 칸이 들어갈 소재, 화면줄은 그 화면에 차례로 뜰 2~4줄('/'로 구분, '!'로 시작하면 강조).
      // 칸마다 객체·열거형으로 두면 스키마가 Gemini 한도(too many states)를 넘어서, 글 한 줄로 받고 코드(parseMoment)에서 거른다.
      moments: { type: 'array', maxItems: 4, items: { type: 'string' } },
    }, required: ['beat', 'narration', 'caption', 'badge', 'setting', 'props', 'character', 'camera', 'motion', 'visual', 'graphic', 'note'] } },
  },
  required: ['candidates', 'chosen', 'title', 'logline', 'palette', 'scenes'], // 목소리는 SunHi 고정이라 묻지 않는다
};

// 길이 규칙은 코드로 한 번 더 지킨다. 글자 중간에서 자르지 않는다(2026-12-10: 70자에서 말이 끊기던 문제).
// 문장: n자를 넘으면 뒤 문장부터 통째로 뺀다(한 문장뿐이면 그대로 둔다). 낱말: n자를 넘으면 낱말 사이에서 자른다.
function cutSentences(text, n) {
  const parts = String(text || '').trim().split(/(?<=[.!?…])\s+/);
  while (parts.length > 1 && Array.from(parts.join(' ')).length > n) parts.pop();
  return parts.join(' ');
}
function cutWords(text, n) {
  const value = String(text || '').trim();
  if (Array.from(value).length <= n) return value;
  const head = Array.from(value).slice(0, n + 1).join('');
  const at = head.lastIndexOf(' ');
  return (at > n * 0.4 ? head.slice(0, at) : Array.from(value).slice(0, n).join('')).replace(/[\s,·:(-]+$/, '');
}
function fitScreen(text) { // 칠판 줄: 80자를 넘으면 줄 단위로 뺀다
  const out = []; let n = 0;
  for (const line of String(text || '').trim().replace(/\s*,\s*/g, '/').split('/').map(x => x.trim()).filter(Boolean).slice(0, 5)) {
    if (n + line.length > 80) break;
    out.push(line); n += line.length + 1;
  }
  return out.join('/');
}
const NARRATION_MAX = 110;
function tidyStoryboard(board) {
  const cut = (text, n) => Array.from(String(text || '').trim()).slice(0, n).join('');
  board.title = cutWords(board.title, 24);
  board.scenes = board.scenes.slice(0, 8).map((scene, i) => ({
    ...scene, id: i + 1,
    narration: cutSentences(scene.narration, NARRATION_MAX),
    // 사실 검사·CLI가 줄바꿈을 ' / '로 적어 오면 진짜 줄바꿈으로 되돌린다(화면에 '/'가 찍히고 14자에서 잘리던 문제).
    caption: String(scene.caption || '').replace(/\s+\/\s+/g, '\n').split('\n').slice(0, 2).map(line => cutWords(line, 14)).join('\n'),
    badge: cut(scene.badge, 6),
    props: [...new Set(scene.props || [])].slice(0, 3),
    graphic: scene.graphic && REELS.graphics.includes(scene.graphic.type)
      ? { type: scene.graphic.type, value: cut(scene.graphic.value, 10), items: (scene.graphic.items || []).slice(0, 4).map(it => ({ icon: cut(it.icon, 4), label: cut(it.label, 8) })) }
      : { type: 'none', value: '', items: [] },
    moments: (scene.moments || []).slice(0, 4).map(parseMoment).map(m => ({ props: [...new Set((m.props || []).filter(x => REELS.momentProps.includes(x)))].slice(0, 3), fx: REELS.fx.includes(m.fx) ? m.fx : 'burst', ...(REELS.settings.includes(m.setting) ? { setting: m.setting } : {}),
      ...parseAct(m.act), ...(m.sign && String(m.sign).trim() ? { sign: String(m.sign).trim().slice(0, 14), ...(m.gloss && String(m.gloss).trim() ? { gloss: String(m.gloss).trim().slice(0, 18) } : {}) } : {}), ...(m.focus === true || m.focus === 'focus' ? { focus: true } : {}),
      ...(m.screen && String(m.screen).trim() ? { screen: fitScreen(m.screen) } : {}) })).map(m => /^[^|]*\|dive\|/.test(`${m.act || ''}`) || m.gag === 'dive' ? (String(m.screen || '').split('/').some(l => l && l !== '#scan') ? m : { ...m, gag: '', screen: '' }) : m),
  }));
  // 첫 장면의 '친구에게 이 영상 보내 주세요' 공유 부탁은 반드시 있어야 한다(사용자 결정 2026-12-08). 모델이 빼먹으면 코드가 붙인다.
  const first = board.scenes[0];
  if (first && !/보내\s*(주세요|줘|주기|보세요)/.test(first.narration)) {
    const share = '그 친구한테 이 영상 보내 주세요!';
    first.narration = `${cutSentences(first.narration, NARRATION_MAX - share.length - 1)} ${share}`;
  }
  if (first) { first.beat = 'hook'; first.badge = '공유'; }
  // 맨 끝은 카드뉴스 안내(2026-12-09 사용자 결정): 모델이 빼먹으면 코드가 짧은 cta 장면을 붙인다.
  const last = board.scenes[board.scenes.length - 1];
  if (first && !(last && /카드\s?뉴스/.test(last.narration))) {
    board.scenes = board.scenes.slice(0, 7);
    board.scenes.push({ id: board.scenes.length + 1, beat: 'cta', narration: '더 자세한 이야기는, 게시물 카드뉴스에서 확인해 보세요!', caption: '더 자세한 건\n카드뉴스에서', badge: 'cta',
      setting: first.setting, props: ['document', 'heart'], character: 'wave', camera: 'push_in', motion: 'pop', visual: '모아가 손을 흔들며 카드뉴스를 가리킨다.', note: '',
      graphic: { type: 'none', value: '', items: [] }, moments: [{ props: ['document', 'heart'], fx: 'burst', face: 'happy', gag: '', cue: '' }] });
  }
  return board;
}

// 대본 사실 검사: 재미있게 쓰다가 내용을 비틀거나(과장·반대 의미·틀린 일반화) 캡션에 없는 주장을 넣은 줄을
// 다른 모델(JUDGE_MODEL)이 장면마다 검사하고, 문제가 있는 장면만 고친 문장으로 바꾼다. 검사 실패 시 원본을 쓴다.
const FACTCHECK_SCHEMA = {
  type: 'object',
  properties: { scenes: { type: 'array', items: { type: 'object', properties: {
    id: { type: 'integer' }, ok: { type: 'boolean' }, problem: { type: 'string' },
    narration: { type: 'string' }, caption: { type: 'string' },
  }, required: ['id', 'ok', 'problem', 'narration', 'caption'] } } },
  required: ['scenes'],
};
function factCheckStoryboard(apiKey, caption, board, style) {
  const lines = board.scenes.map(s => `${s.id}. [${s.beat}] 자막: ${s.caption.replace(/\n/g, ' / ')} | 내레이션: ${s.narration}`).join('\n');
  const prompt = `너는 릴스 대본 사실 검사자다. 원문 캡션과 대본을 비교해 장면마다 판단한다.
문제(ok=false)로 보는 것:
- 원문과 다른 뜻, 반대 뜻, 원문보다 센 주장(과장, '항상/절대', '~하면 끝', '~하면 땡')
- 원문에 없는 사실·수치·이름·효과
- 틀리거나 해로운 일반화(예: '여러 곳에서 똑같이 말하면 믿어도 된다' — 서로 베낀 글일 수 있음, 'AI 답을 확인하면 내 답이 된다' — 출처 표기가 필요함)
- 듣는 사람이 따라 하면 손해 보거나 규칙을 어기게 되는 조언
예외(ok=true): 첫 장면(hook)의 '혹시 주변에, ~하는 친구 있나요? 이 영상 보내 주세요!'나 마지막 장면(cta)의 '게시물 카드뉴스에서 확인해 보세요' 안내, 그리고 '~한 친구, 있죠? 그 친구한테 이 영상 보내 주세요!' 공유 부탁은 형식 규칙이지 사실 주장이 아니므로 문제가 아니다. 장면 내레이션의 말투·감탄·비유도 사실을 바꾸지 않으면 문제가 아니다.
${style === 'cosmos' ? `예외(ok=true): 모아(다른 차원에서 온 캐릭터)와 모아 세계에 일어난 엉뚱한 일은 ‘상상’이라는 말 없이 진짜 경험처럼 써도 원문에 없어도 문제가 아니다(‘상상해 봐요’·‘지어낸 이야기’ 같은 말을 넣으라고 고치지 않는다). 단 실존 회사·사람·제품이 한 적 없는 일을 했다고 하거나, 그럴듯한 가짜 통계를 뉴스 사실처럼 말하면 문제다.\n` : ''}정말 사실이 틀린 장면만 ok=false로 한다. ok=false면 문장 일부만 갈아 끼워 앞뒤 논리가 끊기게 하지 말고 그 장면 narration 전체를 자연스럽게 다시 쓰며(45자 이하)과 caption(줄당 14자 이하, 줄바꿈은 \\n, 최대 2줄)을 원문에 맞게 고쳐 쓴다. 말투는 그대로 짧고 귀엽게(해요체, 리액션 가능). ok=true면 원래 문장을 그대로 넣는다.

원문 캡션:
${caption}

대본:
${lines}`;
  try {
    const parts = callGemini(apiKey, JUDGE_MODEL, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseJsonSchema: FACTCHECK_SCHEMA },
    });
    const result = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join(''));
    const byId = Object.fromEntries((result.scenes || []).map(r => [r.id, r]));
    const fixes = [];
    board.scenes = board.scenes.map(s => {
      const r = byId[s.id];
      if (!r || r.ok || !String(r.narration || '').trim()) return s;
      // 훅은 '~한 친구, 있죠?' 질문과 공유 부탁이 한 묶음이다. 고친 문장에 그 질문이 없으면 코드가 붙이는 공유 부탁만 남아 논리가 끊기므로 원래 문장을 쓴다.
      if (s.beat === 'hook' && !/있죠\?/.test(r.narration)) { fixes.push(`${s.id}. (훅 형식이 깨져 고친 문장을 쓰지 않음) ${r.problem}`); return s; }
      fixes.push(`${s.id}. ${r.problem}: "${s.narration}" → "${r.narration}"`);
      return { ...s, narration: r.narration, caption: r.caption || s.caption };
    });
    board.factCheck = fixes.length ? fixes : ['문제 없음'];
    return tidyStoryboard(board);
  } catch (error) {
    board.factCheck = [`검사 실패(원본 사용): ${error.message}`.slice(0, 200)];
    return board;
  }
}

function storyboardBlocks(board) {
  const chosen = board.candidates[board.chosen] || board.candidates[0];
  return storyboardSection({
    summary: `스타일: ${board.style || 'classic'}\n제목: ${board.title}\n한 줄 요약: ${board.logline}\n선택한 시나리오: ${chosen.idea} (후보 ${board.candidates.length}개 중 ${board.chosen + 1}번, ${chosen.score}/10)\n선택 이유: ${chosen.why}`,
    candidates: board.candidates.map((c, i) => `${i + 1}. ${c.idea} — 첫 장면: ${c.hook} (${c.score}/10)`),
    facts: board.factCheck || ['검사 안 함'],
    rows: board.scenes.map((scene, i) => [
      `${i + 1}\n${scene.beat}`,
      `${scene.visual}${scene.graphic && scene.graphic.type !== 'none' ? `\n그래픽(${scene.graphic.type}): ${scene.graphic.items.map(it => `${it.icon} ${it.label}`).join(' · ')}${scene.graphic.value ? ` [${scene.graphic.value}]` : ''}` : ''}`,
      scene.narration,
      `자막: ${scene.caption.replace(/\n/g, ' / ')}${scene.badge ? ` · 배지: ${scene.badge}` : ''}\n연출: ${scene.setting} · 소품 ${scene.props.join(', ') || '-'} · 캐릭터 ${scene.character} · 카메라 ${scene.camera} · 모션 ${scene.motion}`,
    ]),
  });
}

// 스토리보드 본문 모양: 제목 → 요약 상자(무슨 영상인지 · 사실 검사 결과) → 장면 표(번호·장면·내레이션·자막과 연출)
const STORYBOARD_HEAD = ['#', '장면', '내레이션', '자막 · 연출'];
function storyboardNote(summary, candidates, facts) {
  const pick = label => ((String(summary || '').match(new RegExp(`(?:^|\\n)${label}: ([^\\n]*)`)) || [])[1] || '').trim();
  const count = Number((pick('선택한 시나리오').match(/후보 (\d+)개/) || [])[1]) || candidates.length;
  return [
    pick('제목') || String(summary || '').split('\n')[0],
    pick('한 줄 요약'),
    count > 1 && pick('선택 이유') ? `💡 아이디어 ${count}개 중 고른 이유: ${pick('선택 이유')}` : '',
    `✅ 사실 검사: ${(facts.length ? facts : ['검사 안 함']).join(' / ')}`,
  ].filter(Boolean).join('\n');
}
function storyboardCallout(text) {
  return { object: 'block', type: 'callout', callout: { rich_text: toNotionRichText(text), icon: { type: 'emoji', emoji: '🎬' }, color: 'purple_background' } };
}
function storyboardSection({ summary, candidates, facts, rows }) {
  const cell = text => toNotionRichText(String(text || '').slice(0, 1900));
  return [
    notionBlock('heading_1', '릴스 스토리보드'),
    storyboardCallout(storyboardNote(summary, candidates, facts)),
    { object: 'block', type: 'table', table: { table_width: 4, has_column_header: true, has_row_header: false,
      children: [STORYBOARD_HEAD, ...rows].map(row => ({ object: 'block', type: 'table_row', table_row: { cells: row.map(cell) } })) } },
  ];
}

function collectBlockParagraphs(token, block) {
  if (block.type === 'paragraph') {
    return [(block.paragraph?.rich_text || []).map(part => part.plain_text).join('')];
  }
  if (block.has_children && ['column_list', 'column'].includes(block.type)) {
    const children = notionRequest(token, 'get', `/blocks/${block.id}/children?page_size=100`).results || [];
    return children.flatMap(child => collectBlockParagraphs(token, child));
  }
  return [];
}

// 첫 큰 제목(heading_1)이 나오기 전의 열 나누기만 펼친다(새 모양의 인스타그램 | X 줄). 블로그 사진·글 칸은 그대로 둔다.
function pageBlocks(token, pageId) {
  const out = []; let seen = false;
  listNotionChildren(token, pageId).forEach(block => {
    if (block.type === 'heading_1') seen = true;
    if (!seen && block.type === 'column_list' && block.has_children) {
      listNotionChildren(token, block.id).forEach(col => out.push(...listNotionChildren(token, col.id)));
      if (out.some(b => b.type === 'heading_1')) seen = true;
    } else out.push(block);
  });
  return out;
}

function readInstagramFromBlocks(token, pageId) {
  const blocks = pageBlocks(token, pageId);
  let inInsta = false;
  const lines = [];
  for (const block of blocks) {
    if (block.type === 'heading_1') {
      const heading = (block.heading_1?.rich_text || []).map(part => part.plain_text).join('').trim();
      if (heading === '인스타그램') { inInsta = true; continue; }
      if (inInsta) break;
    }
    if (inInsta) lines.push(...collectBlockParagraphs(token, block));
  }
  return lines.filter(Boolean).join('\n\n').trim();
}

function makeStoryboard(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  // 시험용: caption을 직접 주면 Notion 줄 없이 만든다(표에 아무것도 남기지 않는다).
  let title, caption, category;
  if (request.caption) { title = String(request.title || '').slice(0, 80); caption = String(request.caption); category = String(request.category || ''); }
  else {
    const { token, titleKey } = reelsTable(properties);
    const pageId = cleanPageId(request.pageId);
    const page = notionRequest(token, 'get', `/pages/${pageId}`);
    title = notionHeadline(pageTitle(page, titleKey));
    caption = richText(page, 'Instagram') || readInstagramFromBlocks(token, pageId);
    category = ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '';
  }
  if (!caption) throw new Error('이 줄에는 Instagram 캡션이 없습니다.');
  const guide = String(request.guide || '').slice(0, 60000);
  const style = REELS.styles.includes(request.style) ? request.style : 'classic';
  if (!guide) throw new Error('guide(스킬 문서)가 필요합니다. n8n이 렌더러의 /skill에서 읽어 보냅니다.');

  // 카드뉴스를 먼저 만들고 릴스를 맞춘다(2026-12-09 사용자 결정): 같은 일상 예시, 카드 주석 용어는 디오라마 팻말로.
  const cards = request.cards && typeof request.cards === 'object' ? request.cards : null;
  const cardIntro = cards ? String(cards.intro || '').slice(0, 1200) : '';
  const cardTerms = cards && Array.isArray(cards.terms) ? cards.terms.map(t => String(t).slice(0, 90)).slice(0, 10) : [];
  const cardRule = !cards ? '' : `
[카드뉴스와 맞추기] 이 릴스는 같은 뉴스의 카드뉴스를 만든 뒤에 만든다. 두 콘텐츠의 예시가 같아야 한다.
${cardIntro ? `- 훅과 상상 장면(setup)의 예시는 아래 카드뉴스 도입의 일상 장면을 그대로 쓴다(다른 예시를 새로 만들지 않는다). 상상 장면에서는 모아가 그 일을 겪는다.
카드뉴스 도입: ${cardIntro}
` : ''}${cardTerms.length ? `- 카드뉴스 주석(용어: 풀이): ${cardTerms.join(' / ')}. 대본에 이 용어가 나오는 문장은 그 문장의 moments 줄 '팻말' 칸에 그 용어를 14자 이하로, '팻말풀이' 칸에 그 용어를 사전에서 찾으면 나오는 뜻처럼 함축한 정의를 16자 이하로 적는다(쉬운 풀이 말고 사전식 정의, 예: VoiceOver → ‘애플 기기의 화면 낭독 기능’)(디오라마 속 팻말에 용어와 풀이 두 줄로 보인다). 장면당 1개, 영상 전체 2~5개. 팻말이 뜨는 문장의 내레이션도 그 용어를 쉬운 말로 한 번 풀어 말한다(예: 'VoiceOver처럼 글을 소리로 읽어 주는 앱으로 읽으면' — 예시는 느낌만).
` : ''}- '팻말'이 있거나 꼭 짚어야 할 소품이 있는 문장은 moments 줄 마지막 칸에 focus를 적는다(카메라가 그 소품으로 살짝 다가간다). 영상 전체 2~4번, 이어지는 두 문장에 연달아 쓰지 않는다.
`;
  const prompt = `${guide}

---
위 스킬 문서대로, 아래 Notion 줄의 인스타그램 캡션을 30~45초 세로 릴스 스토리보드로 발전시킨다. 한국어로 쓴다.
먼저 서로 다른 시나리오 후보 3개(idea, 첫 장면 hook, why, 10점 만점 score)를 쓰고 chosen에 가장 좋은 후보 번호(0부터)를 넣은 뒤, 그 후보로 scenes를 쓴다.
캡션에 없는 사실(수치, 이름, 효과)은 내레이션과 자막에 넣지 않는다. 캡션의 핵심 메시지와 순서를 지키되 문장은 말로 읽기 좋게 새로 쓴다.
${style === 'cosmos' ? '스타일: cosmos — 지침의 cosmos.md를 따른다. 장면 순서: ① 첫 장면(beat hook, 배지 공유)은 친구에게 보내 주기로 유쾌하게 시작한다. 첫 장면 narration은 단정하지 말고 일상에서 있을 법한 일을 가능성을 열어 묻는다: "혹시 주변에, ~하는 친구 있나요? 이 영상 보내 주세요!"처럼(‘~있죠?’ 단정 금지) ‘보내 주세요’ 공유 부탁 문장이 반드시 들어간다(빠지면 실패). 뒤에 나올 상상 예시를 먼저 불러와, 친구가 한 일과 그래서 벌어진 뜻밖의 결과를 한 문장에 동사로 풀어 한 번 듣고 바로 이해되게 "혹시 주변에, 알람 다섯 개를 다 끄고 자는 친구 있나요? 이 영상 보내 주세요!"처럼 말한다(예시 문구는 그대로 쓰지 않는다; ‘~할 것 같은 친구’처럼 결과만 던지는 말 금지)("저장하세요" 금지). ② 다음 장면(배지 상상)은 ‘상상해 봐요’ 같은 말 없이 진짜 모아가 겪은 일처럼 쓰는 엉뚱한 장면이다(예: ‘모아도 그랬어요.’로 시작). 이때 모아의 부탁은 숫자 없이 대충(예: "피자 시켜 줘!")이어야 하고 결과만 엉뚱하게("피자 백 판이 왔어요") 한다. 부탁에 숫자를 넣어 결과와 앞뒤가 안 맞게 하지 않는다("한 판 시켜 줘" → 백 판은 금지). ③ ‘그런데 알고 보니, 진짜 ~가 있었어요’처럼 모아의 경험에서 진짜 뉴스로 자연스럽게 잇고(‘지어낸 이야기예요’·‘상상이지만’ 같은 말 금지), 사실마다 모아 생활 비유로 5살도 알게 푼다. ④ twist로 주의점, ⑤ 마지막은 payoff로, 훅의 예시로 돌아가 닫는 한 줄(처음과 끝이 이어지는 순환 구조, 훅의 질문 말투와 겹치지 않게 ‘~처럼요!’·‘~라니!’ 같은 말투, 예: ‘AI는 다 읽고, 사람만 못 읽는 글꼴이라니. 꼭, 암호 일기를 쓰는 그 친구처럼요!’ — 느낌만)로 닫는다. ⑥ 맨 끝에 짧은 cta 장면(beat cta, 한 문장, 모아가 손 흔듦, dive 없음)을 하나 더 두고 ‘더 자세한 이야기는, 게시물 카드뉴스에서 확인해 보세요!’처럼 카드뉴스로 안내한다(빠지면 실패). 놀라운 사실을 밝히는 문장은 surprised, 속상한 문장은 sad 표정을 고른다(표정마다 효과음). 장면 첫머리마다 이음말(‘모아도 그랬어요’, ‘문제는’, ‘그럼 정작’, ‘결국’)로 앞 장면과 잇고, 장면마다 핵심 소재 속으로 들어가는 dive(또는 snatch)를 마지막 문장에 둔다. 화면에는 배지·그림 카드·주석이 나오지 않으므로 graphic은 { type: "none", value: "", items: [] }, note는 ""로 둔다. caption(장면 소제목, 화면 위쪽에 큰 글씨로 나온다)은 ‘해결책’·‘주의할 점’·‘이유는?’처럼 어느 뉴스에나 붙는 말 대신 이번 뉴스의 대상·행동·결과를 넣어 구체적으로 쓰되, 길이는 줄당 14자 이하·최대 2줄·전체 10~18자 안팎을 지킨다. 내레이션은 소제목 아래 자막으로 한 문장씩 한 줄에 나오므로 장면마다 2~3문장, 문장 하나는 30자 안팎으로 짧게 쓰고, 의미 덩어리 사이에 쉼표를 찍는다(쉼표에서 목소리가 살짝 쉰다). moments는 내레이션 문장 수만큼(문장 하나에 하나) 그 문장 내용에 딱 맞는 소품(props)과 등장 효과(fx)를 고르고, 문장 분위기가 크게 바뀌면 setting도 바꿔 디오라마가 문장마다 화려하게 변하게 한다. [모아의 정체성] 모아는 사람도 동물도 아닌, 완전히 다른 차원에서 온 존재다. 사람 세상의 물건·서비스를 처음 겪는 이차원 존재의 시선으로 그리고, ‘모아가 출근했어요’처럼 사람이나 동물처럼 쓰지 않는다. [연출 사고방식 — 사람이 편집한 맛] 장면마다 이렇게 생각한다. ① 말을 글자 그대로 그림으로: 비유·대사를 직역해 보여 준다(‘마우스를 빌려준다’ → 화면에서 AI가 튀어나와 마우스를 가져간다). ② 그 말의 이면을 가볍게 비튼다(‘빌려준다’의 이면은 ‘뺏긴다’), 단 무겁거나 무섭지 않게. ③ 결과를 몸으로 과장한다(‘100판이 왔다’ → 그 물건이 우수수 쏟아져 모아가 깔린다). ④ 표정과 동작을 엇갈리게 하면 웃기다(얼굴은 귀여운 ‘엣큥’ 실수 표정, 몸은 땅을 치며 후회). ⑤ 모아는 문장마다 감정으로 반응한다 — moments마다 face를 고른다(설명만 하는 무표정 장면 금지). [예시는 느낌만] 위 연출 예시(‘엣큥’, ‘에이~ 진짜겠어~?’, 피자 백 판, 마우스 빌려주기 등)는 감을 잡으라는 것이다. 그 낱말·문장을 내레이션·자막·말풍선에 그대로 쓰지 말고, 이번 뉴스에 맞는 새 표현과 새 장면을 만든다. 상상 장면도 예시 상황(무언가 백 개가 쏟아짐 등)을 본뜨지 말고, 이번 뉴스의 핵심 아이러니에서 직접 만든다(예: AI를 막으려고 글을 숨겼더니 정작 나만 못 읽고 AI는 사진으로 다 읽음). 예시에서 가져올 것은 유머 방식(직역해 보여 주기·이면 비틀기·몸으로 과장·표정과 동작 엇갈림)뿐이다. [moments 쓰는 법] 문장마다 한 줄, 열한 칸을 |로 잇는다: ‘소품,소품|fx|setting|표정|개그|쏟아질물건|cue|팻말|focus|팻말풀이|화면줄’ (예: ‘pizza,robot|rain||dazed|pile|pizza|백 판||||’, ‘question|pop||tease|tease||||||’, ‘document,phone|pop||scream|dive|phone|빈 문서|VoiceOver||애플 기기의 화면 낭독 기능|🔊 VoiceOver/#reading/#empty’). 팻말 용어는 내레이션에 그대로 써야 그 낱말이 읽히는 순간 팻말이 뜬다. 팻말은 카드뉴스 주석 용어가 그 문장에 나올 때만(14자 이하), 팻말풀이는 그 용어의 사전식 정의를 함축해 16자 이하로(쉬운 풀이가 아니라 사전에 나오는 뜻처럼, 팻말에 작게 한 줄 더 나온다), focus는 팻말이나 꼭 짚을 소품이 있는 문장에만 쓴다(영상 전체 2~4번, 연달아 금지). 소품은 momentProps 이름, fx는 burst·rain·spin·grow·pop, setting은 바꿀 때만. 표정: normal·happy·surprised·scream·wow·dazed·cool·tease·oops·sad·think·love·angry 중 하나. [개그 — none·pile·snatch·tease·regret·dive 중 하나, 아니면 none] dive: 그 장면의 핵심 소재(휴대폰·문서·일기장 등) 속으로 카메라가 들어가 화면줄이 차례로 뜬다. 쏟아질물건 칸에 소재, cue에 그 일이 벌어지는 낱말, 화면줄에 2~4줄(‘/’로 구분). 소재가 문서·일기장·편지 같은 종이(칠판)면 도식·화살표 없이 짧은 글 2~3줄(줄당 10자 안팎)을 쓰고, 확대된 동안 소제목 글꼴로 한 자씩 손글씨처럼 써진다(예: ‘안녕하세요/!◆▣◇▤/🤖 …못 읽음!’). 휴대폰·노트북 화면은 글자 대신 위젯: ‘#reading’(읽는 중 UI)·‘#empty’(텅 빈 문서)·‘#scan’(카메라가 훑어 다 읽음) 위젯, ‘!’는 빨간 강조 + 띠용. 장면의 마지막 문장에 두고, pile·regret·tease가 없는 장면마다 쓴다(dive는 여러 번 써도 된다). pile: 상상 장면에서 엉뚱한 결과가 나오는 문장. item에 쏟아질 물건(그 말에 나온 물건 그대로, 예: 피자면 pizza), cue에 결과가 터지는 낱말(예: ‘백 판’). tease: 모아가 키득키득 놀리는 문장(cue 비움, ‘지어낸 이야기’라는 말은 쓰지 않는다). snatch: AI가 내 컴퓨터·화면을 대신 조작한다는 비유 문장(cue는 ‘AI한테’처럼 AI가 등장하는 낱말). regret: ‘모아처럼 될 수 있어요’ 같은 실수 경고 문장(cue ‘모아처럼’). dive 말고는 한 영상에 같은 gag는 한 번. 문장마다 표정을 꼭 고르고(표정마다 효과음이 난다) 같은 표정을 잇달아 쓰지 않는다. cue는 그 문장 안에 그대로 있는 낱말로 쓴다. graphic 카드에 감정을 나타내는 표정 이모지(😱😵😎🤔 등)를 쓰면 렌더러가 모아 얼굴로 바꿔 그린다.' : '스타일: classic — graphic은 모두 { type: "none", value: "", items: [] }로, moments는 []로 둔다.'}
제목: ${title}
카테고리: ${category || '없음'}
인스타그램 캡션:
${caption}
${cardRule}
출력은 JSON 하나만. 모양(JSON 스키마): ${JSON.stringify(STORYBOARD_SCHEMA)}
허용 값: setting ${REELS.settings.join('·')} / props ${REELS.props.join('·')} / moments 소품 ${REELS.momentProps.join('·')} / character ${REELS.actions.join('·')} / camera ${REELS.cameras.join('·')} / motion ${REELS.motions.join('·')} / beat ${REELS.beats.join('·')} / graphic.type ${REELS.graphics.join('·')} / palette ${REELS.palettes.join('·')}`;
  // 작성 엔진이 CLI(Antigravity 등)면: promptOnly로 지시문만 받아 가서 CLI가 쓰고, draft로 결과를 돌려준다(정리·사실 검사·저장은 여기서).
  if (request.promptOnly) return { prompt, schema: STORYBOARD_SCHEMA };
  // final: 사람이 확인한 최종 스토리보드를 그대로 저장한다(정리·사실 검사·재작성 없이). 예: 손본 영상과 같은 대본으로 Notion 맞추기
  const finalBoard = request.final && request.board && typeof request.board === 'object' && Array.isArray(request.board.scenes) ? request.board : null;
  let draftBoard = finalBoard || (request.draft && typeof request.draft === 'object' ? request.draft : null);
  if (!draftBoard) {
  const parts = callGemini(properties.getProperty('GEMINI_API_KEY'), TEXT_MODEL, {
    contents: [{ parts: [{ text: prompt }] }],
    // 스키마를 강제하면 Gemini가 'too many states'(400)로 거절한다 → JSON만 강제하고 모양은 글로 알려 준다. 값은 아래 정리 코드가 모두 다시 거른다.
    generationConfig: { temperature: 0.8, responseMimeType: 'application/json' },
  });
  draftBoard = JSON.parse(parts.filter(part => !part.thought && part.text).map(part => part.text).join(''));
  }
  let board;
  if (finalBoard) {
    board = finalBoard;
    if (!Array.isArray(board.candidates) || !board.candidates.length) { board.candidates = [{ idea: board.logline || board.title || '', hook: (board.scenes[0] || {}).narration || '', why: '사람이 확인한 최종본', score: 10 }]; board.chosen = 0; }
    board.scenes.forEach((s, i) => { s.id = i + 1; s.visual = s.visual || ''; s.caption = String(s.caption || ''); });
    board.factCheck = ['사람이 확인한 최종본(사실 검사 생략)'];
  } else {
    const draft = tidyStoryboard(draftBoard);
    board = factCheckStoryboard(properties.getProperty('GEMINI_API_KEY'), cardIntro ? `${caption}

카드뉴스 도입(같은 뉴스의 일상 예시, 상상 장면에 써도 된다): ${cardIntro}` : caption, draft, style);
  }
  board.style = style;
  board.sourceTitle = title;
  board.category = category;

  if (request.caption) return { title, category, storyboard: board, instagramCaption: caption };
  const { token } = reelsTable(properties); const pageId = cleanPageId(request.pageId); const page = notionRequest(token, 'get', `/pages/${pageId}`);
  const summary = board.scenes.map(scene => `${scene.id}. ${scene.caption.replace(/\n/g, ' ')}`).join('\n');
  // 대본을 쓴 AI·토큰·시간도 기록한다(글 쪽 '글 작성 AI'·'토큰'·'작성 시간(초)'과 나란히 비교할 수 있게).
  const w = request.writer && typeof request.writer === 'object' ? request.writer : { engine: 'gemini', model: TEXT_MODEL };
  if (w.engine !== 'gemini') addUsage(w.engine, w.tokens); // Gemini 대본은 callGemini가 이미 셌다
  const wcols = { '대본 AI': { select: {} }, '대본 토큰': { number: { format: 'number_with_commas' } }, '대본 시간(초)': { number: { format: 'number' } } };
  const { databaseId } = reelsTable(properties); const dbInfo = notionRequest(token, 'get', `/databases/${databaseId}`);
  const missing = Object.fromEntries(Object.entries(wcols).filter(([k]) => !dbInfo.properties[k]));
  if (Object.keys(missing).length) notionRequest(token, 'patch', `/databases/${databaseId}`, { properties: missing });
  const engineName = ({ gemini: 'Gemini API', claude: 'Claude Code CLI', codex: 'Codex CLI', antigravity: 'Antigravity CLI' })[w.engine] || String(w.engine || 'Gemini API');
  notionRequest(token, 'patch', `/pages/${pageId}`, { properties: {
    [NOTION_STORYBOARD_COLUMN]: { rich_text: toNotionRichText(`${board.title}\n${summary}`.slice(0, 1900)) },
    [NOTION_REELS_COLUMN]: { select: { name: REELS_STATUS.working } },
    '대본 AI': { select: { name: `${engineName} (${String(w.model || '').slice(0, 40)})`.replace(/,/g, ' ') } },
    ...(w.tokens ? { '대본 토큰': { number: Number(w.tokens) } } : {}),
    ...(w.seconds ? { '대본 시간(초)': { number: Math.round(Number(w.seconds)) } } : {}),
  } });
  // 다시 쓴 대본이면 본문의 예전 '릴스 스토리보드' 부분(그 제목부터 다음 큰 제목 전까지)을 지우고 새로 붙인다.
  let oldBoard = false;
  listNotionChildren(token, pageId).forEach(block => {
    const heading = block.type.startsWith('heading_') ? blockText(block).trim() : null;
    if (block.type === 'heading_1' || block.type === 'heading_2') oldBoard = block.type === 'heading_1' && heading === '릴스 스토리보드';
    if (oldBoard) notionRequest(token, 'delete', `/blocks/${block.id}`);
  });
  appendNotionBlocks(token, pageId, storyboardBlocks(board), 0);
  return { pageId, url: page.url, title, category, storyboard: board, instagramCaption: caption }; // 캡션: 인스타 업로드에 같이 쓴다
}

function uploadNotionFile(token, blob, name, type) {
  const created = notionRequest(token, 'post', '/file_uploads', { filename: name, content_type: type });
  const response = UrlFetchApp.fetch(created.upload_url, {
    method: 'post',
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28' },
    payload: { file: blob.copyBlob().setName(name).setContentType(type) },
    muteHttpExceptions: true,
  });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(`Notion 파일 업로드 오류 (${code}): ${response.getContentText().slice(0, 300)}`);
  return created.id;
}

// 렌더러가 만든 mp4(base64)를 Video 열과 본문에 붙이고 Reels를 '완료'로 바꾼다. 무료 Notion은 파일당 5MB까지다.
function attachVideo(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const bytes = Utilities.base64Decode(String(request.video || ''));
  if (bytes.length < 1000) throw new Error('영상 데이터가 비어 있습니다.');
  if (bytes.length > 5 * 1024 * 1024) throw new Error(`영상이 5MB를 넘습니다(${(bytes.length / 1048576).toFixed(1)}MB).`);
  const name = String(request.fileName || 'reels.mp4').replace(/[^\p{L}\p{N}_.-]/gu, '_').slice(0, 80);
  const blob = Utilities.newBlob(bytes, 'video/mp4', name);
  const forProperty = uploadNotionFile(token, blob, name, 'video/mp4');
  const forBlock = uploadNotionFile(token, blob, name, 'video/mp4');
  const patched = notionRequest(token, 'patch', `/pages/${pageId}`, { properties: {
    [NOTION_VIDEO_COLUMN]: { files: [{ name, type: 'file_upload', file_upload: { id: forProperty } }] },
    [NOTION_REELS_COLUMN]: { select: { name: REELS_STATUS.done } },
  } });
  // Make 인스타 업로드용: Notion이 준 영상 주소(서명된 임시 주소, 약 1시간 유효)
  const videoUrl = patched?.properties?.[NOTION_VIDEO_COLUMN]?.files?.[0]?.file?.url || '';
  const qa = request.qa ? `품질 검사: ${String(request.qa).slice(0, 1800)}` : '';
  // 다시 만든 영상이면 본문의 예전 '완성 릴스' 제목·영상·품질 검사 줄을 지우고 새로 붙인다.
  let oldReel = false;
  listNotionChildren(token, pageId).forEach(block => {
    const heading = block.type.startsWith('heading_') ? blockText(block).trim() : null;
    if (heading !== null) oldReel = block.type === 'heading_2' && heading === '완성 릴스';
    if (oldReel && (heading !== null || block.type === 'video' || block.type === 'column_list' || (block.type === 'paragraph' && blockText(block).startsWith('품질 검사:')))) notionRequest(token, 'delete', `/blocks/${block.id}`);
  });
  appendNotionBlocks(token, pageId, [
    notionBlock('heading_2', '완성 릴스'),
    // 세로 영상이 화면을 다 차지하지 않게: 영상 1칸 + 품질 검사 1칸 + 빈 칸(한 줄 3칸)
    notionColumns([{ object: 'block', type: 'video', video: { type: 'file_upload', file_upload: { id: forBlock } } }, ...(qa ? [notionBlock('paragraph', qa)] : [])], 3),
  ], 0);
  return { pageId, size: bytes.length, status: REELS_STATUS.done, videoUrl };
}

// 완성된 릴스 목록(영상 첨부됨): 인스타 업로드용. category를 주면 그 카테고리만(예: 'AI 뉴스').
// videoUrl은 Notion이 주는 임시 주소(약 1시간 유효)라 받은 즉시 올려야 한다.
function listDoneReels(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  const filters = [{ property: NOTION_REELS_COLUMN, select: { equals: REELS_STATUS.done } }];
  if (request.category) filters.push({ property: NOTION_CATEGORY_COLUMN, select: { equals: String(request.category) } });
  return queryNotionDatabase(table.token, table.databaseId, {
    filter: filters.length > 1 ? { and: filters } : filters[0],
    sorts: [{ timestamp: 'created_time', direction: 'descending' }],
  }, Math.min(Number(request.limit) || 5, 20)).map(page => {
    const file = ((page.properties[NOTION_VIDEO_COLUMN] || {}).files || [])[0] || {};
    return {
      pageId: page.id, url: page.url, title: notionHeadline(pageTitle(page, table.titleKey)),
      caption: richText(page, 'Instagram') || readInstagramFromBlocks(table.token, page.id), videoUrl: (file.file || file.external || {}).url || '',
      sourceUrl: pageSourceUrl(page),
      imageUrl: ((((page.properties[NOTION_IMAGE_COLUMN] || {}).files || [])[0] || {}).file || {}).url || '', // 대표 이미지(임시 주소)
    };
  });
}

// 예전 AI 뉴스 글 손질: 본문 인스타그램 캡션에서 '🔗 원문 링크는 프로필 링크에서' 안내를 지우고(캡션은 '출처: GeekNews'만), 'GeekNews 원문' 열에 기사 주소를 넣는다.
// sourceUrl을 안 주면 GeekNews 피드에서 같은 제목의 기사를 찾는다(피드에 아직 있을 때만).
function findParagraphBlocks(token, parentId, depth) {
  const children = notionRequest(token, 'get', `/blocks/${parentId}/children?page_size=100`).results || [];
  return children.flatMap(block => {
    if (block.type === 'paragraph') return [block];
    if (depth > 0 && block.has_children && ['column_list', 'column'].includes(block.type)) return findParagraphBlocks(token, block.id, depth - 1);
    return [];
  });
}

function fixNewsSource(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  const db = notionRequest(table.token, 'get', `/databases/${table.databaseId}`);
  if (!db.properties[NOTION_SOURCE_COLUMN]) notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { properties: { [NOTION_SOURCE_COLUMN]: { url: {} } } });
  const pageId = cleanPageId(request.pageId);
  const page = notionRequest(table.token, 'get', `/pages/${pageId}`);
  const title = notionHeadline(pageTitle(page, table.titleKey));
  let sourceUrl = String(request.sourceUrl || '');
  if (!sourceUrl && title) {
    const squash = text => String(text || '').replace(/\s+/g, '');
    const found = listNews().find(item => squash(title).includes(squash(item.title)) || squash(item.title).includes(squash(title)));
    sourceUrl = found ? found.id : '';
  }
  let changed = 0;
  findParagraphBlocks(table.token, pageId, 3).forEach(block => {
    const text = (block.paragraph.rich_text || []).map(part => part.plain_text).join('');
    if (!text.includes('프로필 링크에서')) return;
    const next = text.replace(/\n?🔗 ?원문 링크는 프로필 링크에서/g, '').trim();
    if (next) notionRequest(table.token, 'patch', `/blocks/${block.id}`, { paragraph: { rich_text: toNotionRichText(next) } });
    else notionRequest(table.token, 'delete', `/blocks/${block.id}`);
    changed++;
  });
  if (sourceUrl && page.properties[NOTION_SOURCE_COLUMN]) notionRequest(table.token, 'patch', `/pages/${pageId}`, { properties: { [NOTION_SOURCE_COLUMN]: { url: sourceUrl } } });
  return { pageId, title, sourceUrl, changed, caption: readInstagramFromBlocks(table.token, pageId) };
}

// ── 인스타 릴스 모음(공개용) ─────────────────────────────────────────
// 영상을 인스타그램에 올린 글만 모으는 별도 표. 원래 표(채점·작성 AI 등 내부 열)는 공개하지 않고,
// 이 표만 '웹에 게시'해 인스타 프로필 링크로 건다. 표가 없으면 원래 표의 상위 페이지 아래에 만들고 ID를 REELS_PUBLIC_DB_ID에 적는다.
const REELS_PUBLIC_TITLE = '인스타 릴스 모음';
function reelsPublicDatabase(properties, table) {
  const saved = (properties.getProperty('REELS_PUBLIC_DB_ID') || '').trim();
  if (saved) return saved;
  const db = notionRequest(table.token, 'get', `/databases/${table.databaseId}`);
  // 표가 페이지 안 블록(인라인)에 있으면 위로 올라가며 페이지를 찾는다. 작업공간 바로 아래 표면 REELS_PUBLIC_PARENT_ID(페이지)를 쓴다.
  let parent = db.parent || {};
  for (let i = 0; i < 5 && parent.type === 'block_id'; i++) parent = notionRequest(table.token, 'get', `/blocks/${parent.block_id}`).parent || {};
  let parentPage = parent.page_id || extractNotionId((properties.getProperty('REELS_PUBLIC_PARENT_ID') || '').trim());
  if (!parentPage) {
    // 통합이 볼 수 있는 일반 페이지(표 안의 줄이 아닌 것) 중 하나를 쓴다.
    const found = notionRequest(table.token, 'post', '/search', { filter: { property: 'object', value: 'page' }, page_size: 50 }).results || [];
    const page = found.find(p => p.parent?.type !== 'database_id' && !p.archived);
    if (page) parentPage = page.id;
  }
  if (!parentPage) {
    // 그래도 없으면 원래 표에 '프로필 링크용' 줄을 하나 만들고 그 안에 모음 표를 둔다. 이 줄만 웹에 게시하면 된다.
    const holder = notionRequest(table.token, 'post', '/pages', {
      parent: { database_id: table.databaseId }, icon: { type: 'emoji', emoji: '🎬' },
      properties: { [table.titleKey]: { title: [{ type: 'text', text: { content: '인스타 릴스 모음 (프로필 링크용)' } }] } },
      children: [notionBlock('paragraph', '@moa_lab0 인스타그램에 올라간 AI 뉴스 릴스 모음입니다. 각 줄의 GeekNews 원문 링크를 누르면 기사 원문으로 이동해요.')],
    });
    parentPage = holder.id;
    properties.setProperty('REELS_PUBLIC_PAGE_URL', holder.url);
  }
  if (!parentPage) throw new Error(`릴스 모음 표를 둘 페이지를 찾지 못했습니다(원래 표 위치: ${parent.type || '알 수 없음'}). 통합이 연결된 페이지 주소를 REELS_PUBLIC_PARENT_ID에 넣어 주세요.`);
  const created = notionRequest(table.token, 'post', '/databases', {
    parent: { type: 'page_id', page_id: parentPage },
    icon: { type: 'emoji', emoji: '🎬' },
    title: [{ type: 'text', text: { content: REELS_PUBLIC_TITLE } }],
    is_inline: true,
    properties: {
      '제목': { title: {} },
      '업로드 날짜': { date: {} },
      '인스타 릴스': { url: {} },
      '원문': { url: {} },
      '카테고리': { select: {} },
    },
  });
  properties.setProperty('REELS_PUBLIC_DB_ID', created.id);
  return created.id;
}

// 릴스를 올린 뒤 호출: { pageId(원래 글), permalink, postedAt(선택, ISO) } → 모음 표에 한 줄 추가(같은 릴스 주소는 건너뜀)
function recordReel(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const permalink = String(request.permalink || '');
  if (!/^https:\/\/www\.instagram\.com\//.test(permalink)) throw new Error('인스타 릴스 주소(permalink)가 필요합니다.');
  const table = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  // 1) 원래 글 줄의 'Instagram 링크' 칸에 넣는다(주 기록).
  writePostLink(table, pageId, 'instagram', permalink);
  // 2) 공개용 릴스 모음 표에도 한 줄(선택). 모음 페이지에 통합 연결이 없으면 건너뛴다.
  try {
    return Object.assign({ linked: true }, recordReelPublic(properties, table, pageId, permalink, request));
  } catch (error) {
    return { linked: true, publicSkipped: error.message };
  }
}

// ── 글별 게시 링크(Instagram·Blog·X) ─────────────────────────────────
// 원래 표에서 Reels 열 뒤에 'Instagram 링크', 'Blog 링크', 'X 링크'(URL) 열을 둔다. 나중에 블로그·X 자동 게시가 생기면 같은 함수로 채운다.
const POST_LINK_COLUMNS = { instagram: 'Instagram 링크', blog: 'Blog 링크', x: 'X 링크', cardnews: '카드뉴스 링크' };
function writePostLink(table, pageId, channel, url) {
  const column = POST_LINK_COLUMNS[channel];
  if (!column) throw new Error(`channel은 ${Object.keys(POST_LINK_COLUMNS).join(', ')} 중 하나여야 합니다.`);
  if (!/^https:\/\//.test(String(url || ''))) throw new Error('https 주소가 필요합니다.');
  const db = notionRequest(table.token, 'get', `/databases/${table.databaseId}`);
  if (!db.properties[column]) notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { properties: { [column]: { url: {} } } });
  notionRequest(table.token, 'patch', `/pages/${pageId}`, { properties: { [column]: { url: String(url) } } });
  return { pageId, column, url };
}
// 웹 앱 요청: { pageId, channel: 'instagram'|'blog'|'x', url }
function setPostLink(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  return writePostLink(reelsTable(properties), cleanPageId(request.pageId), String(request.channel || ''), request.url);
}

function recordReelPublic(properties, table, pageId, permalink, request) {
  // 처음 한 번: 표를 둘 페이지 주소를 함께 보내면 저장해 둔다.
  if (request.parentId) properties.setProperty('REELS_PUBLIC_PARENT_ID', String(request.parentId));
  const dbId = reelsPublicDatabase(properties, table);
  const dup = notionRequest(table.token, 'post', `/databases/${dbId}/query`, { filter: { property: '인스타 릴스', url: { equals: permalink } }, page_size: 1 });
  if (dup.results?.length) return { skipped: true, url: dup.results[0].url, databaseId: dbId };
  const page = notionRequest(table.token, 'get', `/pages/${pageId}`);
  const title = notionHeadline(pageTitle(page, table.titleKey));
  const category = ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '';
  const sourceUrl = pageSourceUrl(page);
  const sourceColumn = ['원문', 'GeekNews 원문'].find(name => notionRequest(table.token, 'get', `/databases/${dbId}`).properties[name]);
  const caption = String(request.caption || '') || readInstagramFromBlocks(table.token, pageId);
  const postedAt = request.postedAt ? new Date(request.postedAt) : new Date();
  const day = Utilities.formatDate(postedAt, 'Asia/Seoul', 'yyyy-MM-dd');
  const row = notionRequest(table.token, 'post', '/pages', {
    parent: { database_id: dbId }, icon: { type: 'emoji', emoji: '🎬' },
    properties: {
      '제목': { title: [{ type: 'text', text: { content: title.slice(0, 200) } }] },
      '업로드 날짜': { date: { start: day } },
      '인스타 릴스': { url: permalink },
      ...(sourceUrl && sourceColumn ? { [sourceColumn]: { url: sourceUrl } } : {}),
      ...(category ? { '카테고리': { select: { name: category } } } : {}),
    },
    children: [
      notionBlock('paragraph', `🎬 인스타 릴스: ${permalink}`),
      ...(sourceUrl ? [notionBlock('paragraph', `📰 원문: ${sourceUrl}`)] : []),
      ...caption.split(/\n{2,}/).filter(Boolean).slice(0, 40).map(part => notionBlock('paragraph', part)),
    ],
  });
  return { url: row.url, databaseId: dbId, title, day, publicPage: properties.getProperty('REELS_PUBLIC_PAGE_URL') || '' };
}

// ── Writer 열 정리(한 번만) ─────────────────────────────────────────
// 예전 'Writer' 열(예: "Gemini API (gemini-3.1-flash-lite) · 이미지 cloudflare · 토큰 12,345 · 57초")에서
// 토큰·시간을 '토큰'·'작성 시간(초)' 숫자 열로 옮기고, '글 작성 AI'가 비어 있으면 엔진·모델로 채운 뒤 Writer 열을 지운다.
// dryRun: true면 바꿀 내용만 돌려준다.
function migrateWriter(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  const db = notionRequest(table.token, 'get', `/databases/${table.databaseId}`);
  if (!db.properties[NOTION_WRITER_COLUMN]) return { done: true, note: 'Writer 열이 이미 없습니다.' };
  const missing = {};
  if (!db.properties[NOTION_TOKENS_COLUMN]) missing[NOTION_TOKENS_COLUMN] = { number: { format: 'number_with_commas' } };
  if (!db.properties[NOTION_SECONDS_COLUMN]) missing[NOTION_SECONDS_COLUMN] = { number: { format: 'number' } };
  if (Object.keys(missing).length && !request.dryRun) notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { properties: missing });
  const pages = queryNotionDatabase(table.token, table.databaseId, {}, 500);
  const changes = [];
  pages.forEach(page => {
    const text = richText(page, NOTION_WRITER_COLUMN);
    if (!text) return;
    const tokens = Number(((text.match(/토큰\s*([\d,]+)/) || [])[1] || '').replace(/,/g, '')) || 0;
    const seconds = Number((text.match(/(\d+(?:\.\d+)?)초/) || [])[1]) || 0;
    const head = text.split(' · ')[0];
    const engineModel = head.match(/^(.+?)\s*\((.+)\)$/);
    const textAi = ((page.properties[NOTION_TEXT_AI_COLUMN] || {}).select || {}).name || '';
    const patch = {};
    if (tokens) patch[NOTION_TOKENS_COLUMN] = { number: tokens };
    if (seconds) patch[NOTION_SECONDS_COLUMN] = { number: Math.round(seconds) };
    if (!textAi && head) patch[NOTION_TEXT_AI_COLUMN] = { select: { name: (engineModel ? `${engineModel[1]} · ${engineModel[2]}` : head).replace(/,/g, ' ').slice(0, 100) } };
    if (!Object.keys(patch).length) return;
    changes.push({ title: notionHeadline(pageTitle(page, table.titleKey)), writer: text, set: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v.number ?? v.select?.name])) });
    if (!request.dryRun) notionRequest(table.token, 'patch', `/pages/${page.id}`, { properties: patch });
  });
  if (!request.dryRun && request.deleteWriter) notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { properties: { [NOTION_WRITER_COLUMN]: null } });
  return { dryRun: !!request.dryRun, deleted: !request.dryRun && !!request.deleteWriter, rows: pages.length, changes };
}

// ── 글 없이 만든 릴스(시험 영상 등)를 올릴 때: 표에 새 줄을 만든다 ─────────
// { title, category(기본 'Geek News'), caption } → { pageId, url }. 이어서 attachVideo → 인스타 게시 → recordReel 순서로 쓴다.
function addReelRow(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  const title = String(request.title || '').trim();
  if (!title) throw new Error('title이 필요합니다.');
  const caption = String(request.caption || '');
  const page = notionRequest(table.token, 'post', '/pages', {
    parent: { database_id: table.databaseId },
    properties: {
      [table.titleKey]: { title: [{ type: 'text', text: { content: title.slice(0, 200) } }] },
      ...notionCategoryProperty(request.category || 'Geek News'), ...notionIdProperty(title),
      [NOTION_REELS_COLUMN]: { select: { name: REELS_STATUS.working } },
    },
    children: [
      notionBlock('heading_2', '인스타그램 캡션'),
      ...caption.split(/\n{2,}/).filter(Boolean).slice(0, 40).map(part => notionBlock('paragraph', part.slice(0, 1900))),
    ],
  });
  return { pageId: page.id, url: page.url };
}

// 카드뉴스 사진(JPEG, base64 여러 장)을 Notion '카드뉴스' 열과 본문에 붙이고, 인스타 여러 장 게시물에 쓸 주소를 돌려준다.
// 인스타 API는 사진을 '인터넷 주소'로만 받는다 → Notion이 주는 서명된 임시 주소(약 1시간 유효)를 바로 넘겨 올린다(별도 서버·요금 없음).
const NOTION_CARDS_COLUMN = '카드뉴스';
function attachCards(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token, databaseId } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const images = (Array.isArray(request.images) ? request.images : []).slice(0, 10);
  if (images.length < 2) throw new Error('카드뉴스는 사진 2~10장이 필요합니다.');
  const db = notionRequest(token, 'get', `/databases/${databaseId}`);
  if (!db.properties[NOTION_CARDS_COLUMN]) notionRequest(token, 'patch', `/databases/${databaseId}`, { properties: { [NOTION_CARDS_COLUMN]: { files: {} } } });
  // 다시 만든 카드뉴스면 본문의 예전 '카드뉴스' 제목과 그 아래 사진을 지우고 새로 붙인다.
  let oldCards = false;
  listNotionChildren(token, pageId).forEach(block => {
    const heading = block.type.startsWith('heading_') ? (block[block.type].rich_text || []).map(p => p.plain_text).join('').trim() : null;
    if (heading !== null) oldCards = block.type === 'heading_2' && heading === '카드뉴스';
    if (oldCards && (heading !== null || block.type === 'image' || block.type === 'column_list' || (block.type === 'paragraph' && blockText(block).startsWith('카드뉴스 품질 검사:')))) notionRequest(token, 'delete', `/blocks/${block.id}`);
  });
  const files = [], blocks = [notionBlock('heading_2', '카드뉴스')], pics = [];
  images.forEach((b64, i) => {
    const bytes = Utilities.base64Decode(String(b64 || ''));
    if (bytes.length < 1000 || bytes.length > 5 * 1024 * 1024) throw new Error(`${i + 1}번 사진 크기가 올바르지 않습니다.`);
    const name = `card_${String(i + 1).padStart(2, '0')}.jpg`;
    const blob = Utilities.newBlob(bytes, 'image/jpeg', name);
    files.push({ name, type: 'file_upload', file_upload: { id: uploadNotionFile(token, blob, name, 'image/jpeg') } });
    pics.push({ object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: uploadNotionFile(token, blob, name, 'image/jpeg') } } });
  });
  // 본문에서 한눈에 보이게 한 줄에 4장씩(Notion 열 나누기). 마지막 줄이 모자라면 빈 칸으로 채워 크기를 맞춘다.
  for (let i = 0; i < pics.length; i += 4) blocks.push(notionColumns(pics.slice(i, i + 4), 4));
  // 코드 품질 검사 결과(작성 서비스가 잰 것): 걸린 항목과 이유를 사진 아래에 남긴다.
  if (request.qa) blocks.push(notionBlock('paragraph', `카드뉴스 품질 검사: ${String(request.qa).slice(0, 1800)}`));
  const patched = notionRequest(token, 'patch', `/pages/${pageId}`, { properties: { [NOTION_CARDS_COLUMN]: { files } } });
  appendNotionBlocks(token, pageId, blocks, 0);
  const urls = (patched?.properties?.[NOTION_CARDS_COLUMN]?.files || []).map(f => f.file?.url).filter(Boolean);
  return { pageId, count: images.length, urls };
}

// ── 이미 있는 줄 손보기 ─────────────────────────────────────────
// { pageId } → 본문을 작성 결과 모양(output)으로 읽어 준다(카드뉴스 다시 만들기용).
// { pageId, caption: true } → 지금 규칙으로 인스타 캡션만 다시 써서 본문·Instagram 열을 바꾼다. 예전 캡션도 돌려준다.
function blockText(block) {
  return ((block[block.type] || {}).rich_text || []).map(part => part.plain_text).join('');
}

function readRowParts(token, pageId) {
  const parts = { instagram: [], blogTitle: '', blogIntro: '', sections: [], x: [] };
  let channel = '';
  const paragraphs = block => block.type === 'paragraph' ? [block] : findParagraphBlocks(token, block.id, 2);
  pageBlocks(token, pageId).forEach(block => {
    if (block.type === 'heading_1') { channel = blockText(block).trim(); return; }
    if (channel === '인스타그램') { if (block.type === 'paragraph' || block.has_children) parts.instagram.push(...paragraphs(block)); }
    else if (channel === '블로그') {
      if (block.type === 'heading_2' && !parts.blogTitle && !parts.sections.length) parts.blogTitle = blockText(block).trim();
      else if (block.type === 'heading_3') parts.sections.push({ heading: blockText(block).trim(), body: [] });
      else if (block.type === 'heading_2') channel = ''; // 카드뉴스·스토리보드 같은 뒤쪽 제목
      else if (block.type === 'paragraph' || block.has_children) {
        const text = paragraphs(block).map(blockText).filter(Boolean);
        if (parts.sections.length) parts.sections[parts.sections.length - 1].body.push(...text);
        else parts.blogIntro += (parts.blogIntro ? '\n' : '') + text.join('\n');
      }
    } else if (channel.startsWith('X') && (block.type === 'paragraph' || block.type === 'quote')) parts.x.push(blockText(block));
  });
  return parts;
}

function rowContent(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token, titleKey } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const page = notionRequest(token, 'get', `/pages/${pageId}`);
  const title = notionHeadline(pageTitle(page, titleKey));
  const category = ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '';
  const tone = Object.keys(TONES).find(key => TONES[key] === ((page.properties[NOTION_TONE_COLUMN] || {}).select || {}).name) || 'original';
  const parts = readRowParts(token, pageId);
  const captionBlock = parts.instagram.find(block => !blockText(block).trim().startsWith('#'));
  const tagBlock = parts.instagram.find(block => blockText(block).trim().startsWith('#'));
  const output = {
    instagramCaption: captionBlock ? blockText(captionBlock) : '',
    instagramHashtags: tagBlock ? blockText(tagBlock).trim().split(/\s+/) : [],
    blogTitle: parts.blogTitle, blogIntro: parts.blogIntro,
    blogSections: parts.sections.map(section => ({ heading: section.heading, body: section.body.join('\n') })),
    xThread: parts.x,
  };
  if (!request.caption) return { pageId, title, category, tone, output };

  // 새 캡션: 블로그 본문에 있는 사실만 써서 인스타그램 채널만 다시 쓴다(글 작성 규칙·퓨샷·형식 검사는 새 글과 같다).
  const blog = [output.blogIntro, ...output.blogSections.filter(s => s.heading !== '출처').map(s => `${s.heading}: ${s.body}`)].join('\n');
  const answers = { [FIELDS[0]]: title, [FIELDS[1]]: '', [FIELDS[2]]: `아래 글에 있는 사실만 사용하고, 문장을 베끼지 않고 새로 쓴다. 글에 없는 수치·평가·사례는 만들지 않는다.\n글: ${blog.slice(0, 4000)}` };
  const isNews = ['Geek News', 'AI 뉴스', HN_CATEGORY].includes(category);
  const examples = selectFewShot('dynamic', inferContentTags(answers, category, isNews));
  // 작성은 구독 CLI(기본 Antigravity)가 한다: promptOnly면 지시문만 주고, draft(CLI 결과)를 받으면 검사 후 저장한다.
  if (request.promptOnly) {
    const { prompt, schema } = buildGeneration(answers, { examples, channels: ['instagram'], tone, compact: true, feedback: request.feedback });
    return { prompt, schema };
  }
  let made;
  if (request.draft && typeof request.draft === 'object') {
    made = fillChannels({ ...request.draft }, ['instagram']);
    tidyOutput(made);
    const problems = findProblems(made, 0, request.last ? 0 : 300, 0, 0);
    if (problems.length && !request.last) return { pageId, problems };
  } else made = generateText(properties.getProperty('GEMINI_API_KEY'), answers, { examples, channels: ['instagram'], tone });
  const source = (output.instagramCaption.match(/\n\n(출처:[^\n]*(?:\n[^\n]+)*)\s*$/) || [])[1];
  const caption = made.instagramCaption.trim() + (source ? `\n\n${source}` : '');
  const tags = made.instagramHashtags.join(' ');
  if (captionBlock) notionRequest(token, 'patch', `/blocks/${captionBlock.id}`, { paragraph: { rich_text: toNotionRichText(caption) } });
  if (tagBlock) notionRequest(token, 'patch', `/blocks/${tagBlock.id}`, { paragraph: { rich_text: toNotionRichText(tags) } });
  if (page.properties.Instagram) notionRequest(token, 'patch', `/pages/${pageId}`, { properties: { Instagram: { rich_text: toNotionRichText(`${caption}\n${tags}`.slice(0, 1900)) } } });
  return { pageId, title, tone, before: output.instagramCaption, caption, hashtags: made.instagramHashtags, output: { ...output, instagramCaption: caption, instagramHashtags: made.instagramHashtags } };
}

// 예전 규칙으로 만든 줄 손보기: 블로그 마무리 섹션(Cloudflare 이미지 포함)을 출처 앞에 넣고, X 타래 글을 바꾼다.
// 입력 { passcode, pageId, closing?: { heading, body, imagePrompt }, xThread?: [글] }. Notion만 고친다.
function rowFix(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const blocks = listNotionChildren(token, pageId);
  const done = {};
  const closing = request.closing;
  if (closing && closing.heading && closing.body) {
    let channel = '', prev = null, anchor = null, exists = false;
    blocks.forEach(block => {
      if (block.type === 'heading_1') channel = blockText(block).trim();
      else if (channel === '블로그' && block.type === 'heading_3') {
        const heading = blockText(block).trim();
        if (heading === String(closing.heading).trim()) exists = true;
        if (/출처/.test(heading) && !anchor) anchor = prev;
      }
      if (!anchor) prev = block;
    });
    if (exists) done.closing = '이미 있음';
    else {
      if (!anchor) throw new Error('블로그 출처 섹션을 찾지 못했습니다.');
      const [blob] = closing.imagePrompt ? generateImages(properties, [String(closing.imagePrompt)], () => '블로그이미지_마무리') : [null];
      const image = uploadImageBlock(token, blob, 'blog');
      withRatioFallback(withRatio => notionRequest(token, 'patch', `/blocks/${pageId}/children`, {
        after: anchor.id,
        children: [notionBlock('heading_3', String(closing.heading).trim()), ...notionSideBySide(image, [notionBlock('paragraph', notionBreaks(String(closing.body)))], withRatio)],
      }));
      done.closing = image ? '추가(이미지 포함)' : '추가(이미지 실패: ' + IMAGE_WARNINGS.join(' / ') + ')';
    }
  }
  // 뉴스 링크 칸만 채운다: { hnUrl, articleUrl, geekUrl }
  if (request.links) {
    const https = v => (/^https:\/\/[^\s<>"]+$/.test(String(v || '')) ? String(v).slice(0, 1000) : '');
    const props = notionSourceProperties({ hnUrl: https(request.links.hnUrl), articleUrl: https(request.links.articleUrl), geekUrl: https(request.links.geekUrl) });
    if (Object.keys(props).length) notionRequest(token, 'patch', `/pages/${pageId}`, { properties: props });
    done.links = Object.keys(props);
  }
  // 인스타 캡션 끝(출처·제목·발행 일시)만 바꾼다. 본문은 그대로 둔다.
  if (/^출처: /.test(String(request.captionEnd || ''))) {
    const block = readRowParts(token, pageId).instagram.find(b => /(^|\n)출처:/.test(blockText(b)));
    if (!block) throw new Error('인스타 캡션의 출처 줄을 찾지 못했습니다.');
    const caption = blockText(block).replace(/(^|\n)출처:[\s\S]*$/, '$1') + String(request.captionEnd).trim().slice(0, 600);
    notionRequest(token, 'patch', `/blocks/${block.id}`, { [block.type]: { rich_text: toNotionRichText(caption) } });
    const page = notionRequest(token, 'get', `/pages/${pageId}`);
    if (page.properties.Instagram) {
      const tags = ((page.properties.Instagram.rich_text || []).map(t => t.plain_text).join('').match(/(?:^|\n)(#[^\n]+)\s*$/) || [])[1] || '';
      notionRequest(token, 'patch', `/pages/${pageId}`, { properties: { Instagram: { rich_text: toNotionRichText(`${caption}\n${tags}`.trim().slice(0, 1900)) } } });
    }
    done.captionEnd = caption.slice(-300);
  }
  if (Array.isArray(request.xThread) && request.xThread.length) {
    const want = request.xThread.map(t => String(t).trim()).filter(Boolean);
    let channel = '';
    const tweets = pageBlocks(token, pageId).filter(block => { if (block.type === 'heading_1') { channel = blockText(block).trim(); return false; } return channel.startsWith('X') && ['paragraph', 'quote'].includes(block.type) && blockText(block).trim(); });
    if (tweets.length !== want.length) throw new Error(`X 글 수가 다릅니다(Notion ${tweets.length}개, 요청 ${want.length}개).`);
    tweets.forEach((block, i) => { if (blockText(block) !== want[i]) notionRequest(token, 'patch', `/blocks/${block.id}`, { [block.type]: { rich_text: [{ type: 'text', text: { content: want[i] } }] } }); });
    done.xThread = tweets.length;
  }
  return { pageId, ...done };
}

// ---------- 새 시연 화면(studio): Notion 표와 연결 ----------
// studioFeed: 최근 글 목록(제목·카테고리·대표 이미지·카드뉴스/영상 여부). studioItem: 한 줄의 모든 결과(글·카드뉴스·영상·스토리보드·품질 검사·링크).
// Notion 파일 주소는 서명된 임시 주소(약 1시간)라 화면을 열 때마다 새로 받는다.
function notionFileUrls(prop) {
  return ((prop || {}).files || []).map(f => (f.file && f.file.url) || (f.external && f.external.url) || '').filter(Boolean);
}
function studioFeed(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const body = { sorts: [{ timestamp: 'created_time', direction: 'descending' }] };
  const limit = Math.min(Number(request.limit) || 20, 50);
  if (request.category) body.filter = { property: NOTION_CATEGORY_COLUMN, select: { equals: String(request.category) } };
  const read = () => { const table = reelsTable(properties); return queryNotionDatabase(table.token, table.databaseId, body, limit).map(page => ({ page, table })); };
  const hnDb = hnDatabaseId(properties);
  ACTIVE_DB = ''; const rows = read();
  if (hnDb) { ACTIVE_DB = hnDb; rows.push(...read()); ACTIVE_DB = ''; }
  return rows.sort((a, b) => b.page.created_time.localeCompare(a.page.created_time)).slice(0, limit).map(({ page, table }) => ({
    pageId: page.id, url: page.url, created: page.created_time, title: notionHeadline(pageTitle(page, table.titleKey)),
    category: ((page.properties[NOTION_CATEGORY_COLUMN] || {}).select || {}).name || '',
    reels: ((page.properties[NOTION_REELS_COLUMN] || {}).select || {}).name || '',
    image: notionFileUrls(page.properties[NOTION_IMAGE_COLUMN])[0] || '',
    cards: notionFileUrls(page.properties[NOTION_CARDS_COLUMN]).length,
    video: notionFileUrls(page.properties[NOTION_VIDEO_COLUMN]).length > 0,
  }));
}
function studioItem(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const row = rowContent({ passcode: request.passcode, pageId });
  const page = notionRequest(token, 'get', `/pages/${pageId}`);
  const links = {};
  Object.entries(page.properties).forEach(([name, prop]) => { if (prop.type === 'url' && prop.url) links[name] = prop.url; });
  // 본문에서 스토리보드 장면 줄과 품질 검사 결과를 읽는다
  const blocks = listNotionChildren(token, pageId);
  let section = '';
  const scenes = []; const qa = {};
  blocks.forEach(block => {
    const text = blockText(block);
    if (block.type === 'heading_1' || block.type === 'heading_2') section = text.trim();
    if (section === '릴스 스토리보드' && block.type === 'numbered_list_item') scenes.push(text);
    if (section === '릴스 스토리보드' && block.type === 'table') listNotionChildren(token, block.id).slice(1).forEach(row => {
      const [no, visual, narration, rest] = row.table_row.cells.map(c => c.map(p => p.plain_text).join(''));
      scenes.push(`[${no.split('\n').pop()}] ${visual}\n${rest.split('\n')[0]}\n내레이션: ${narration}\n${rest.split('\n').slice(1).join('\n')}`);
    });
    if (block.type === 'paragraph' && text.startsWith('품질 검사:')) qa.reels = text.replace(/^품질 검사:\s*/, '');
    if (block.type === 'paragraph' && text.startsWith('카드뉴스 품질 검사:')) qa.cards = text.replace(/^카드뉴스 품질 검사:\s*/, '');
  });
  const storyboard = (((page.properties[NOTION_STORYBOARD_COLUMN] || {}).rich_text) || []).map(t => t.plain_text).join('');
  return { ...row, url: page.url, created: page.created_time,
    reels: ((page.properties[NOTION_REELS_COLUMN] || {}).select || {}).name || '',
    images: notionFileUrls(page.properties[NOTION_IMAGE_COLUMN]),
    cards: notionFileUrls(page.properties[NOTION_CARDS_COLUMN]),
    video: notionFileUrls(page.properties[NOTION_VIDEO_COLUMN])[0] || '',
    storyboard, scenes, qa, links };
}
// Notion 표 설명에 시연 화면 주소를 링크로 넣는다(표 맨 위에 보인다).
function setStudioLink(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const table = reelsTable(properties);
  const url = String(request.url || '');
  if (!/^https?:\/\//.test(url)) throw new Error('url이 필요합니다.');
  const label = String(request.label || '🎬 시연 화면 열기');
  const note = String(request.note || '');
  notionRequest(table.token, 'patch', `/databases/${table.databaseId}`, { description: [
    { type: 'text', text: { content: label, link: { url } } },
    ...(note ? [{ type: 'text', text: { content: ` — ${note}` } }] : []),
  ] });
  return { ok: true, url };
}

// Notion 열 나누기: 블록 하나씩 칸에 넣고, 모자란 칸은 빈 문단으로 채워 칸 너비를 같게 한다.
function notionColumns(items, n) {
  const cells = items.slice(0, n).map(b => [b]);
  while (cells.length < n) cells.push([notionBlock('paragraph', '')]);
  return { object: 'block', type: 'column_list', column_list: { children: cells.map(children => ({ object: 'block', type: 'column', column: { children } })) } };
}

// ---------- 이미 있는 줄을 새 모양으로: 목차 · 인스타그램|X 나란히 · 스토리보드 표 ----------
// 입력 { passcode, pageId }. 글은 그대로 읽어 다시 놓고, 본문 사진은 내려받아 다시 올린다. 카드뉴스·영상은 건드리지 않는다.
function leafBlocks(token, block) {
  if (block.has_children && ['column_list', 'column'].includes(block.type)) return listNotionChildren(token, block.id).flatMap(child => leafBlocks(token, child));
  return [block];
}
function relayoutRow(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token } = reelsTable(properties);
  const pageId = cleanPageId(request.pageId);
  const done = { pageId, body: '그대로', storyboard: '그대로' };
  const tail = ['카드뉴스', '완성 릴스', '릴스 스토리보드'];
  // 글 3채널(인스타그램·블로그·X)이 아닌 큰 제목(카드뉴스·스토리보드·릴스·로블록스 게임 정보 카드 등)부터는 건드리지 않는다.
  const channelNames = ['인스타그램', '블로그', 'X(트위터) 스레드', 'X(트위터)'];
  const isTail = b => (['heading_1', 'heading_2'].includes(b.type) && tail.includes(blockText(b).trim())) || (b.type === 'heading_1' && !channelNames.includes(blockText(b).trim()));
  let top = listNotionChildren(token, pageId);
  const end = top.findIndex(isTail);
  const region = end < 0 ? top : top.slice(0, end);
  const first = region.findIndex(b => b.type === 'heading_1');
  // 이미 새 모양(첫 큰 제목 전에 인스타그램 | X 열 나누기)이면 본문은 그대로, 예전에 넣었던 목차만 지운다.
  region.filter(b => b.type === 'table_of_contents').forEach(b => notionRequest(token, 'delete', `/blocks/${b.id}`));
  const fresh = region.slice(0, first < 0 ? region.length : first).some(b => b.type === 'column_list');
  if (!fresh && first >= 0) {
    const parts = readRowParts(token, pageId);
    // 사진 자리 찾기: 인스타 사진, 블로그 첫 사진, 소제목별 사진
    const pics = { instagram: null, blog: null, sections: [] };
    let channel = '', sec = -1;
    region.slice(first).flatMap(b => leafBlocks(token, b)).forEach(b => {
      if (b.type === 'heading_1') { channel = blockText(b).trim(); sec = -1; }
      else if (channel === '블로그' && b.type === 'heading_3') sec++;
      else if (b.type === 'image') {
        const url = (b.image.file || b.image.external || {}).url;
        const blob = url ? UrlFetchApp.fetch(url).getBlob().setName('image.png') : null;
        const block = blob ? uploadImageBlock(token, blob, 'relayout') : null;
        if (channel === '인스타그램' && !pics.instagram) pics.instagram = block;
        else if (channel === '블로그' && sec < 0 && !pics.blog) pics.blog = block;
        else if (channel === '블로그' && sec >= 0 && !pics.sections[sec]) pics.sections[sec] = block;
      }
    });
    const prepared = {
      instagram: parts.instagram.map(blockText).filter(Boolean), instagramImage: pics.instagram,
      blogTitle: parts.blogTitle, blogIntro: parts.blogIntro, blogImage: pics.blog,
      sections: parts.sections.map((s, i) => ({ heading: s.heading, body: s.body.join('\n'), image: pics.sections[i] || null })),
      x: parts.x,
      channels: [parts.instagram.length && 'instagram', (parts.blogTitle || parts.sections.length) && 'blog', parts.x.length && 'x'].filter(Boolean),
    };
    const keep = region.slice(0, first).filter(b => b.type !== 'table_of_contents');
    const anchor = keep.length ? keep[keep.length - 1] : region[0];
    withRatioFallback(withRatio => {
      const blocks = notionBodyBlocks(prepared, null, withRatio);
      if (blocks.length > 100) throw new Error('본문 블록이 100개를 넘습니다.');
      notionRequest(token, 'patch', `/blocks/${pageId}/children`, { after: anchor.id, children: blocks });
    });
    region.slice(first).forEach(b => notionRequest(token, 'delete', `/blocks/${b.id}`));
    done.body = '새 모양';
    top = listNotionChildren(token, pageId);
  }
  // 예전 스토리보드(번호 목록)를 표로
  const at = top.findIndex(b => b.type === 'heading_1' && blockText(b).trim() === '릴스 스토리보드');
  if (at >= 0) {
    let stop = top.findIndex((b, i) => i > at && ['heading_1', 'heading_2'].includes(b.type));
    if (stop < 0) stop = top.length;
    const sec = top.slice(at, stop);
    if (!sec.some(b => b.type === 'table') && sec.some(b => b.type === 'numbered_list_item')) {
      let part = '';
      const got = { summary: '', candidates: [], facts: [], rows: [] };
      sec.forEach(b => {
        const text = blockText(b);
        if (b.type === 'heading_3') part = text.trim();
        else if (b.type === 'paragraph' && !got.summary) got.summary = text;
        else if (b.type === 'bulleted_list_item') (part === '대본 사실 검사' ? got.facts : got.candidates).push(text);
        else if (b.type === 'numbered_list_item') {
          const m = text.match(/^\[([^\]]*)\] ([\s\S]*?)\n자막: ([^\n]*)\n내레이션: ([^\n]*)\n연출: ([\s\S]*)$/);
          got.rows.push(m ? [`${got.rows.length + 1}\n${m[1]}`, m[2], m[4], `자막: ${m[3]}\n연출: ${m[5]}`] : [String(got.rows.length + 1), text, '', '']);
        }
      });
      if (!got.facts.length) got.facts = ['검사 안 함'];
      notionRequest(token, 'patch', `/blocks/${pageId}/children`, { after: top[at - 1] ? top[at - 1].id : undefined, children: storyboardSection(got) });
      sec.forEach(b => notionRequest(token, 'delete', `/blocks/${b.id}`));
      done.storyboard = '표로 바꿈';
    } else {
      const toggle = sec.find(b => b.type === 'toggle' && blockText(b).startsWith('대본 정보'));
      const box = sec.find(b => b.type === 'callout');
      if (toggle && box) {
        let part = ''; const candidates = [], facts = [];
        listNotionChildren(token, toggle.id).forEach(c => {
          if (c.type === 'paragraph') part = blockText(c).trim();
          else if (c.type === 'bulleted_list_item') (part === '대본 사실 검사' ? facts : candidates).push(blockText(c));
        });
        notionRequest(token, 'patch', `/blocks/${pageId}/children`, { after: sec[0].id, children: [storyboardCallout(storyboardNote(blockText(box), candidates, facts))] });
        [box, toggle].forEach(b => notionRequest(token, 'delete', `/blocks/${b.id}`));
        done.storyboard = '요약 상자 정리';
      }
    }
  }
  return done;
}

// 비교 페이지(2026-12-10 사용자 요청: 같은 기사로 원래·친근한·전문적인 톤을 한눈에 비교).
// 입력 { parentPageId, title, icon?, blocks:[Notion 블록] } → parentPageId 아래 새 하위 페이지. 이미 같은 제목의 하위 페이지가 있으면 휴지통으로 보내고 새로 만든다.
function makeComparePage(request) {
  const properties = PropertiesService.getScriptProperties();
  requirePasscode(properties, request?.passcode);
  const { token } = reelsTable(properties);
  const parent = cleanPageId(request.parentPageId);
  const title = String(request.title || '비교').slice(0, 200);
  const blocks = Array.isArray(request.blocks) ? request.blocks : [];
  let cursor;
  do {
    const list = notionRequest(token, 'get', '/blocks/' + parent + '/children?page_size=100' + (cursor ? '&start_cursor=' + cursor : ''));
    list.results.filter(b => b.type === 'child_page' && b.child_page.title === title).forEach(b => notionRequest(token, 'patch', '/pages/' + b.id, { archived: true }));
    cursor = list.has_more ? list.next_cursor : null;
  } while (cursor);
  const page = notionRequest(token, 'post', '/pages', { parent: { page_id: parent }, icon: { type: 'emoji', emoji: request.icon || '🆎' },
    properties: { title: { title: [{ type: 'text', text: { content: title } }] } }, children: blocks.slice(0, 100) });
  for (let i = 100; i < blocks.length; i += 100) notionRequest(token, 'patch', '/blocks/' + page.id + '/children', { children: blocks.slice(i, i + 100) });
  return { pageId: page.id, url: page.url };
}
