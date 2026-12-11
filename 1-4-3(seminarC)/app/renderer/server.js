// 7단계 릴스 렌더러: 스토리보드(JSON) → 한국어 내레이션(edge-tts) → Three.js 장면 프레임(Playwright) → mp4(FFmpeg) + 품질 검사.
// n8n이 부른다. API 키를 쓰지 않는다(edge-tts는 무료 공개 음성).
//   GET  /health        상태
//   GET  /skill         스킬 문서(SKILL.md + 세부 md)를 이어 붙인 글. 스토리보드 생성 지침으로 Apps Script에 넘긴다.
//   POST /render        { storyboard, name } → { fileName, video(base64), qa, timeline, sheet(base64 미리보기) }
//   GET  /instagram/status   인스타그램 연결 확인 / POST /instagram/publish { outDir, fileName, caption } → 릴스 게시
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { chromium } = require('playwright');
const instagram = require('./instagram');

const PORT = Number(process.env.PORT) || 8090;
const SKILL_DIR = process.env.SKILL_DIR || path.join(__dirname, '..', '..', '7단계_릴스-스토리보드-영상', 'skill');
const OUT_DIR = process.env.OUT_DIR || path.join(__dirname, 'out');
// 스타일별 장면 템플릿: classic(파스텔 디오라마, 기본) · cosmos(검정·남색 우주 속 여러 디오라마 + 모션그래픽 카드)
const TEMPLATES = { classic: path.join(__dirname, 'template', 'index.html'), cosmos: path.join(__dirname, 'template', 'cosmos.html') };
const DEFAULT_STYLE = TEMPLATES[process.env.REELS_STYLE] ? process.env.REELS_STYLE : 'classic';
const FPS = Number(process.env.FPS) || 30;
const HQ_SCALE = Number(process.env.HQ_SCALE || 1);   // 영상 배율: 1 = 720×1280 고정(2026-12-10 사용자 결정), 2 = 2K
const MAX_BYTES = 4.6 * 1024 * 1024; // 무료 Notion 파일 한도(5MiB)보다 조금 작게
// 캐릭터 '모아'(새싹) 목소리: 조금 높고 빠르게. male은 활기찬 남성 목소리.
// 목소리: 처음 프로토타입과 같은 SunHi(+12%)로 고정(2026-12-08 사용자 결정). 스토리보드의 voice 값은 무시한다. male(InJoon)은 남겨만 둔다.
const VOICES = { female: { voice: 'ko-KR-SunHiNeural', rate: '+22%', pitch: '+0Hz' }, male: { voice: 'ko-KR-InJoonNeural', rate: '+22%', pitch: '+0Hz' } }; // 템포를 올림(12% → 22%)
const ENUMS = {
  palette: ['peach', 'mint', 'lavender', 'sky', 'lemon'],
  setting: ['desk', 'room', 'city', 'island', 'space', 'stage', 'lab', 'shop', 'park', 'game'],
  props: ['phone', 'laptop', 'book', 'magnifier', 'check', 'question', 'clock', 'coin', 'chart', 'lightbulb', 'shield', 'gift', 'house', 'controller', 'cup', 'plant', 'star', 'heart', 'rocket', 'document'],
  character: ['wave', 'think', 'surprised', 'point', 'jump', 'nod', 'walk', 'celebrate', 'dance', 'peek', 'stretch', 'hug', 'shy', 'flop', 'cheer', 'float'],
  camera: ['push_in', 'pull_out', 'orbit', 'pan_left', 'pan_right', 'rise', 'static_wobble'],
  motion: ['pop', 'float', 'spin', 'stack', 'burst', 'none'],
  graphic: ['none', 'compare', 'flow', 'emoji', 'count', 'list'],
  // cosmos: 문장마다 디오라마가 바뀌는 순간(moment). 소품은 cosmos 전용 소품까지 쓸 수 있다.
  momentProps: ['phone', 'laptop', 'book', 'magnifier', 'check', 'question', 'clock', 'coin', 'chart', 'lightbulb', 'shield', 'gift', 'house', 'controller', 'cup', 'plant', 'star', 'heart', 'rocket', 'document', 'robot', 'pizza', 'cloud', 'bolt', 'screw', 'trophy'],
  fx: ['burst', 'rain', 'spin', 'grow', 'pop'],
  // 모아 표정(문장마다)과 개그 연출(말을 글자 그대로 그림으로 + 이면을 가볍게 비틀기). cosmos 템플릿과 1:1.
  face: ['normal', 'happy', 'surprised', 'scream', 'wow', 'dazed', 'cool', 'tease', 'oops', 'sad', 'think', 'love', 'angry'],
  gag: ['pile', 'snatch', 'tease', 'regret', 'dive'],
};

// 내레이션을 문장으로 나누고 글자 수에 비례해 시간을 나눈다(문장마다 디오라마가 바뀌는 시점).
function breathParts(text) {
  const parts = [];
  String(text).split(/(?<=[.!?~])\s+/).map(s => s.trim()).filter(Boolean).forEach(s => {
    // 짧은 조각, 또는 인용한 말 뒤에 이어지는 말("피자 시켜 줘! 했더니…")은 앞 문장과 한 호흡으로 붙인다.
    if (parts.length && (Array.from(s).length < 7 || /^(했더니|하니까|하니|하자|라고|이라고|하면서|하며)/.test(s))) parts[parts.length - 1] += ` ${s}`; else parts.push(s);
  });
  while (parts.length > 4) { const last = parts.pop(); parts[parts.length - 1] += ` ${last}`; }
  return parts;
}
// 한 의미 = 한 호흡(2026-12-09 사용자 결정): 쉼표는 남겨 TTS가 의미 덩어리 사이에서 살짝 쉬게 한다.
// 말줄임표·가운뎃점·문장 중간의 마침표만 지운다(화면 글자는 그대로). 대본은 의미 덩어리 사이에 쉼표를 찍는다.
// 목소리가 잘못 읽는 이름(2026-12-11): 화면 글자는 그대로 두고 읽는 소리만 바꾼다
const READ_AS = { Mythos: '미토스', iDroid: '아이드로이드', iOS: '아이오에스', Qwen: '큐웬', SVG: '에스브이지', Cekura: '세쿠라', 'CK-EQ': '씨케이 이큐' };
const readAs = t => Object.entries(READ_AS).reduce((x, [k, v]) => x.replace(new RegExp(k, 'g'), v), t);
function breathText(part) {
  const end = (part.match(/[.!?~]+$/) || [''])[0];
  return part.slice(0, part.length - end.length).replace(/\.{2,}|[…·]|[.!?~]+(?=\s)/g, ' ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim() + end;
}
// 칠판·화면 줄: 80자를 넘으면 글자 중간이 아니라 줄 단위로 뺀다(2026-12-10)
const fitScreen = v => { const out = []; let n = 0; for (const l of String(v || '').split('/').map(x => x.trim()).filter(Boolean).slice(0, 5)) { if (n + l.length > 80) break; out.push(l); n += l.length + 1; } return out.join('/'); };
const BREATH_GAP = 0.09; // 문장과 문장 사이 아주 짧은 쉼(초)
function sentenceTimes(text, start, dur) {
  const parts = breathParts(text);
  const total = parts.reduce((n, c) => n + Array.from(c).length, 0) || 1;
  let t = start;
  return parts.map(text => { const d = dur * Array.from(text).length / total; const item = { text, start: t, end: t + d }; t += d; return item; });
}

function cleanMoments(list) {
  return (Array.isArray(list) ? list : []).slice(0, 4).map(m => ({
    props: (Array.isArray(m && m.props) ? m.props : []).filter(p => ENUMS.momentProps.includes(p)).slice(0, 3),
    fx: ENUMS.fx.includes(m && m.fx) ? m.fx : '',
    setting: ENUMS.setting.includes(m && m.setting) ? m.setting : '',
    face: ENUMS.face.includes(m && m.face) ? m.face : '',
    gag: ENUMS.gag.includes(m && m.gag) ? m.gag : '',
    cue: String((m && m.cue) || '').trim().slice(0, 16), // 개그가 터지는 낱말(그 문장 안에서)
    item: ENUMS.momentProps.includes(m && m.item) ? m.item : '', // pile: 쏟아질 물건
    sign: (v => /^#|\//.test(v) ? '' : v.slice(0, 14))(String((m && m.sign) || '').trim()), // '#scan'·'줄/줄'은 화면줄 칸 값이 잘못 온 것이라 뺀다. // 카드뉴스 주석 용어 팻말
    gloss: String((m && m.gloss) || '').trim().slice(0, 18), // 팻말 둘째 줄: 사전식 정의
    focus: !!(m && (m.focus === true || m.focus === 'focus')), // 카메라가 소품으로 살짝 다가간다
    screen: fitScreen(m && m.screen), // dive: 소재 화면 속에 차례로 뜨는 줄('/'로 구분, '!'로 시작하면 강조)
  })).map(m => m.gag === 'dive' && !m.screen.split('/').some(l => l && l !== '#scan') ? { ...m, gag: '', screen: '' } : m); // 보여 줄 내용이 없으면 칠판으로 들어가지 않는다(빈 칠판 금지)
}

// 모션그래픽 카드(cosmos): { type, items: [{ icon(그림 문자), label(8자) }], value(숫자+단위 또는 비교 글자) }
function cleanGraphic(g) {
  if (!g || !ENUMS.graphic.includes(g.type) || g.type === 'none') return { type: 'none', items: [] };
  const cut = (v, n) => Array.from(String(v || '').trim()).slice(0, n).join('');
  return { type: g.type, value: cut(g.value, 10), items: (Array.isArray(g.items) ? g.items : []).slice(0, 4).map(it => ({ icon: cut(it && it.icon, 4), label: cut(it && it.label, 8) })) };
}

fs.mkdirSync(OUT_DIR, { recursive: true });

function run(cmd, args, options = {}) {
  return new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) =>
    (error ? reject(new Error(`${cmd} 실패: ${String(stderr || error.message).slice(-800)}`)) : resolve({ stdout, stderr }))));
}

async function mediaSeconds(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  return Number(stdout.trim());
}

function readSkill(style = 'classic') {
  // cosmos 스타일이면 cosmos.md(모아 상상극 대본 + 모션그래픽 카드 규칙)를 맨 뒤에 붙인다.
  const order = ['SKILL.md', 'storytelling.md', 'design.md', 'narration.md', 'direction.md', 'technical.md', 'quality.md', 'examples.md', ...(style === 'cosmos' ? ['cosmos.md'] : [])];
  return order.filter(name => fs.existsSync(path.join(SKILL_DIR, name)))
    .map(name => `<!-- ${name} -->\n${fs.readFileSync(path.join(SKILL_DIR, name), 'utf8')}`).join('\n\n');
}

// 말하다 만 내레이션 막기(2026-12-10): 끝맺지 않은 마지막 문장은 읽지 않고 뺀다. 하나뿐이면 그대로 두고 품질 검사에 남긴다.
function wholeSentences(text, i, fixes) {
  const parts = String(text || '').trim().split(/(?<=[.!?~…])\s+/).filter(Boolean);
  const whole = t => /[.!?~]["'’”)]?$/.test(t) || /(요|죠|다|까)["'’”)]?$/.test(t);
  if (parts.length && !whole(parts[parts.length - 1])) { fixes.push(`장면 ${i + 1} 끝맺지 않은 말: "${parts[parts.length - 1].slice(-20)}"`); if (parts.length > 1) parts.pop(); }
  return parts.join(' ');
}

// ---------- 모아 모습 다양하게(2026-12-11 사용자 요청: 허둥대는 모습만 반복돼 질린다)
// 최근에 쓴 모습을 /data/moa_looks.json에 적어 두고, 남은 것 중 무작위로 고른다. 같은 글을 다시 그리면 같은 모습이 나온다.
const LOOKS_FILE = process.env.LOOKS_FILE || '/data/moa_looks.json';
const ACTS = { // 표정마다 어울리는 동작
  normal: ['nod', 'wave', 'peek', 'point'], happy: ['dance', 'cheer', 'wave', 'jump', 'celebrate', 'stretch'], surprised: ['surprised', 'stretch', 'float', 'jump'],
  scream: ['surprised', 'float', 'jump'], wow: ['stretch', 'celebrate', 'float', 'cheer'], dazed: ['flop', 'float', 'surprised'], cool: ['dance', 'point', 'cheer', 'wave'],
  tease: ['peek', 'dance', 'shy'], oops: ['shy', 'nod', 'peek'], sad: ['flop', 'hug', 'nod'], think: ['think', 'peek', 'nod', 'point'], love: ['hug', 'shy', 'dance', 'cheer'], angry: ['cheer', 'point', 'jump'],
};
const COVER_LOOKS = [ // [이름, 표정, 동작, 개그, 소품 흩뿌리기]
  ['쏟아짐', 'dazed', 'surprised', 'pile', ''], ['만세', 'wow', 'stretch', '', 'orbit'], ['춤', 'happy', 'dance', '', 'orbit'], ['폭 안김', 'love', 'hug', '', 'orbit'],
  ['선글라스', 'cool', 'cheer', '', 'orbit'], ['기웃', 'think', 'peek', '', 'orbit'], ['둥실', 'surprised', 'float', '', 'orbit'], ['키득', 'tease', 'shy', '', 'orbit'],
  ['깜짝 비', 'scream', 'surprised', 'pile', ''], ['파이팅', 'happy', 'cheer', 'pile', ''], ['털썩', 'oops', 'flop', '', 'orbit'], ['폴짝', 'happy', 'jump', '', 'orbit'],
];
const OUTRO_LOOKS = [['cool', 'wave'], ['happy', 'cheer'], ['love', 'hug'], ['tease', 'peek'], ['happy', 'dance'], ['oops', 'shy'], ['cool', 'dance'], ['happy', 'wave']];
const FINALE_LOOKS = [['wow', 'celebrate'], ['happy', 'cheer'], ['love', 'dance'], ['wow', 'stretch'], ['happy', 'float'], ['happy', 'celebrate']];
const PILE_FACES = ['dazed', 'love', 'scream', 'oops', 'happy', 'sad'];
function pickLook(kind, key, size, keep) {
  let all = {}; try { all = JSON.parse(fs.readFileSync(LOOKS_FILE, 'utf8')); } catch { /* 처음 */ }
  const list = all[kind] || []; const had = list.find(x => x.key === key); if (had && had.i < size) return had.i;
  const used = list.slice(-keep).map(x => x.i); const left = [...Array(size).keys()].filter(i => !used.includes(i));
  const i = left[Math.floor(Math.random() * left.length)];
  all[kind] = [...list, { key, i }].slice(-40);
  try { fs.mkdirSync(path.dirname(LOOKS_FILE), { recursive: true }); fs.writeFileSync(LOOKS_FILE, JSON.stringify(all, null, 1)); } catch (e) { console.log('모아 모습 기록 실패:', e.message); }
  return i;
}
// 표정에 맞는 동작을 고르되 바로 앞에서 쓴 것과 가장 많이 쓴 것을 피한다. seed가 같으면 결과도 같다.
function actPicker(seed) {
  let h = 7; for (const ch of String(seed)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  const count = {}; let last = '';
  return face => { const list = ACTS[face] || ACTS.normal; h = (h * 1103515245 + 12345) >>> 0;
    const min = Math.min(...list.map(a => (count[a] || 0) + (a === last ? 5 : 0))); const left = list.filter(a => (count[a] || 0) + (a === last ? 5 : 0) === min);
    const a = left[(h >>> 8) % left.length]; count[a] = (count[a] || 0) + 1; last = a; return a; };
}
function varyDeck(deck, look) { // look 'keep' = 이미 올린 카드라 모습을 바꾸지 않는다
  if (look === 'keep') return deck;
  const key = deck.title; const act = actPicker(key);
  deck.cards.forEach(c => {
    if (c.finale) { const [f, a] = FINALE_LOOKS[pickLook('finale', key, FINALE_LOOKS.length, 3)]; c.face = f; c.pose = a; }
    else if (c.outro) { const [f, a] = OUTRO_LOOKS[pickLook('outro', key, OUTRO_LOOKS.length, 4)]; c.face = f; c.pose = a; }
    else if (c.cover) { const [name, f, a, g, sc] = COVER_LOOKS[pickLook('cover', key, COVER_LOOKS.length, 7)]; c.face = f; c.pose = a; c.gag = g; c.scatter = sc; console.log('첫 장 모습:', name); }
    else if (!c.gag) { c.pose = act(c.face || 'normal'); if (c.pose === 'float') c.pose = 'stretch'; } // 본문 카드는 떠 있지 않는다
  });
  return deck;
}
function varyBoard(board, look) {
  if (look === 'keep') return board;
  const key = board.title + board.scenes[0].narration; const act = actPicker(key); const pile = PILE_FACES[pickLook('pile', key, PILE_FACES.length, 3)];
  board.scenes.forEach(s => { (s.moments || []).forEach(m => { m.act = act(m.face || 'normal'); }); s.character = (s.moments[0] && s.moments[0].act) || s.character; s.pileFace = /삐걱|망가|망했|고장|속상|아깝|아까|아쉬|후회|실패|틀려|틀렸|버려|놓쳤|잃/.test(s.narration) && /^(love|happy)$/.test(pile) ? 'dazed' : pile; }); // 속상한 장면에서 좋아하며 뛰지 않는다
  return board;
}

// 렌더러가 그릴 수 없는 값이 오면 안전한 기본값으로 바꾼다(그리고 품질 검사에 기록).
function sanitize(board) {
  board = fixHan(board);
  const fixes = [];
  const pick = (value, list, fallback, label) => { if (list.includes(value)) return value; fixes.push(`${label}: ${value} → ${fallback}`); return fallback; };
  const scenes = (Array.isArray(board.scenes) ? board.scenes : []).slice(0, 8).map((s, i) => ({
    id: i + 1, beat: s.beat || 'point',
    narration: wholeSentences(s.narration, i, fixes), caption: String(s.caption || '').replace(/\\n/g, '\n').trim(), badge: String(s.badge || '').slice(0, 6),
    setting: pick(s.setting, ENUMS.setting, 'desk', `장면 ${i + 1} setting`),
    props: (Array.isArray(s.props) ? s.props : []).filter(p => ENUMS.props.includes(p)).slice(0, 3),
    character: pick(s.character, ENUMS.character, 'nod', `장면 ${i + 1} character`),
    camera: pick(s.camera, ENUMS.camera, 'push_in', `장면 ${i + 1} camera`),
    motion: pick(s.motion, ENUMS.motion, 'pop', `장면 ${i + 1} motion`),
    graphic: cleanGraphic(s.graphic),
    moments: cleanMoments(s.moments),
    note: String(s.note || '').replace(/\s+/g, ' ').trim().slice(0, 40), // 소리 없이 봐도 이해되는 작은 주석 자막(있으면 cosmos가 '주석 배치'로 그린다)
  })).filter(s => s.narration);
  if (scenes.length < 3) throw new Error('내레이션이 있는 장면이 3개 미만입니다.');
  const out = { style: TEMPLATES[board.style] ? board.style : DEFAULT_STYLE, title: String(board.title || '').slice(0, 24), palette: pick(board.palette, ENUMS.palette, 'peach', 'palette'), voice: 'female', scenes };
  if (out.style === 'cosmos') varyBoard(out, board.look);
  return { board: out, fixes };
}

// 내레이션을 16자 안팎의 자막 조각으로 나누고, 글자 수에 비례해 시간을 나눈다.
function chunkNarration(text, start, dur) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  let line = '';
  words.forEach(word => {
    if (Array.from(`${line} ${word}`.trim()).length > 16 && line) { chunks.push(line); line = word; } else line = `${line} ${word}`.trim();
  });
  if (line) chunks.push(line);
  const total = chunks.reduce((n, c) => n + Array.from(c).length, 0) || 1;
  let t = start;
  return chunks.map(c => { const d = dur * Array.from(c).length / total; const item = { text: c, start: t, end: t + d }; t += d; return item; });
}

// 문장마다 실제로 읽힌 길이로 시작·끝 시간을 정한다(문장마다 바뀌는 디오라마가 말과 딱 맞게).
function exactSentences(pieces, lead) {
  let t = lead;
  return pieces.map((pc, k) => { const item = { text: pc.text, start: t, end: t + pc.seconds }; t += pc.seconds + (k < pieces.length - 1 ? BREATH_GAP : 0); return item; });
}

async function synthesize(board, work) {
  const voice = VOICES[board.voice];
  const timings = [];
  let start = 0;
  for (const [i, scene] of board.scenes.entries()) {
    const file = path.join(work, `tts_${i + 1}.mp3`);
    const raw = path.join(work, `tts_raw_${i + 1}.mp3`);
    // 문장(호흡)마다 따로 읽힌 뒤 앞뒤 무음을 자르고, 사이에 BREATH_GAP초만 두고 잇는다 → 한 문장은 한 호흡, 문장 사이는 아주 짧게 쉰다.
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03';
    const parts = breathParts(scene.narration);
    const pieces = [];
    for (const [k, part] of parts.entries()) {
      const partRaw = raw.replace(/\.mp3$/, `_${k + 1}.mp3`), partFile = file.replace(/\.mp3$/, `_${k + 1}.wav`);
      await run('edge-tts', ['--voice', voice.voice, `--rate=${voice.rate}`, `--pitch=${voice.pitch}`, '--text', readAs(breathText(part)), '--write-media', partRaw]);
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', partRaw, '-af', `${trim},areverse,${trim},areverse`, '-ar', '24000', '-ac', '1', partFile]);
      pieces.push({ text: part, file: partFile, seconds: await mediaSeconds(partFile) });
    }
    const inputs = pieces.flatMap(pc => ['-i', pc.file]);
    const pads = pieces.map((pc, k) => `[${k}:a]${k < pieces.length - 1 ? `apad=pad_dur=${BREATH_GAP}` : 'anull'}[p${k}]`).join(';');
    await run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${pads};${pieces.map((_, k) => `[p${k}]`).join('')}concat=n=${pieces.length}:v=0:a=1[a]`, '-map', '[a]', '-c:a', 'libmp3lame', '-q:a', '3', file]);
    const speech = await mediaSeconds(file);
    // 장면 시작 후 말 시작까지. 모아 리액션 소리가 들어가는 장면만 그 길이만큼 기다리고, 나머지는 바로 말한다.
    const reaction = reactionFor(scene, i);
    // 화면 전환(장면 앞뒤 0.24초)이 말과 겹치지 않게: 말은 전환이 끝난 뒤 시작하고, 끝난 뒤 0.38초 쉬고 다음 장면으로 넘어간다.
    const lead = Math.max(0.3, reaction ? reaction.length + 0.04 : 0); // 첫 문장도 모아가 먼저 움직인 뒤 말한다
    const lines = exactSentences(pieces, lead); // 화면 자막: 문장(호흡) 하나가 말이 시작될 때 통째로 나온다
    const sentences = fitSentences(lines, scene.moments);
    // 행동 먼저, 말은 겹쳐서(2026-12-09 사용자 결정): 순간(moment)마다 모아의 행동·소품·개그가 그 문장 목소리보다 ACT_LEAD초 먼저 시작한다.
    const acts = sentences.map((se, k) => k === 0 ? (i > 0 ? 0.35 : 0.05) : Math.max(0, se.start - ACT_LEAD));
    const gags = scene.moments.map((m, k) => {
      const se = sentences[k]; if (!m.gag || !se) return null;
      return { k, kind: m.gag, at: m.gag === 'tease' ? se.start : acts[k] + 0.05 };
    }).filter(Boolean);
    // 장면 끝: 말·개그가 끝나면 짧게 숨(0.2초)을 두고 바로 다음 장면으로(속도감 있게)
    const hold = g => g.kind !== 'dive' ? GAG_HOLD[g.kind] : isWriting(scene.moments[g.k])
      ? DIVE_LINE0 + writeChars(scene.moments[g.k]).reduce((a, b) => a + b, 0) * WRITE_MIN + WRITE_GAP * (diveLines(scene.moments[g.k]).length - 1) + READ_HOLD
      : DIVE_LINE0 + diveLines(scene.moments[g.k]).length * DIVE_STEP + READ_HOLD;
    const dur = Math.max(1.8, lead + speech + 0.2, ...gags.map(g => g.at + hold(g)));
    gags.forEach(g => (g.end = g.kind === 'tease' ? (sentences[g.k + 1] ? sentences[g.k + 1].start : dur) : dur));
    gags.forEach(g => { if (g.kind === 'dive' && isWriting(scene.moments[g.k])) g.write = writePlan(scene.moments[g.k], dur - g.at); });
    // 팻말은 그 낱말이 읽히는 순간에 뜬다(문장 안 글자 위치로 시각을 잡는다). 낱말이 안 나오면 그 순간(moment)의 시작.
    const signs = {};
    scene.moments.forEach((m, k) => { if (!m.sign) return;
      const word = m.sign.split(/\s+/)[0].toLowerCase();
      const hit = sentences.map(se => ({ se, idx: se.text.toLowerCase().indexOf(word) })).find(x => x.idx >= 0);
      signs[k] = hit ? Math.max(0, hit.se.start + (hit.se.end - hit.se.start) * hit.idx / Math.max(1, hit.se.text.length) - 0.05) : (sentences[k] ? sentences[k].start : lead); });
    timings.push({ start, dur, lead, speech, file, reaction, gags, signs, acts, chunks: chunkNarration(scene.narration, lead, speech), sentences, lines: lines.map(({ text, start, end }) => ({ text, start, end })) });
    start += dur;
  }
  return { timings, total: start };
}

// 장면 전환 종류(템플릿 index.html의 transitionInto와 같은 규칙)
const TRANSITIONS = ['wipe', 'whip', 'zoom', 'fade'];
const transitionInto = s => (TRANSITIONS.includes(s.transition) ? s.transition
  : ({ hook: 'wipe', setup: 'wipe', point: 'whip', twist: 'zoom', payoff: 'fade', cta: 'fade' })[s.beat] || 'wipe');

// 배경음악: 내가 넣은 음악 파일(MUSIC_DIR, 저작권 확인한 것)이 있으면 그걸 반복하고,
// 없으면 코드로 직접 만든 곡(저작권 없음)을 쓴다. 100BPM · Cmaj7-G-Am7-Fmaj7 · 패드 + 플럭 아르페지오 + 킥 + 하이햇.
const MUSIC_DIR = process.env.MUSIC_DIR || '/music';
function musicFile() {
  try { return fs.readdirSync(MUSIC_DIR).filter(f => /\.(mp3|wav|m4a|ogg)$/i.test(f)).sort().map(f => path.join(MUSIC_DIR, f))[0] || null; } catch { return null; }
}
function synthMusic(total) {
  const CH = [[261.63, 329.63, 392, 493.88], [196, 246.94, 293.66, 392], [220, 261.63, 329.63, 392], [174.61, 220, 261.63, 329.63]];
  const c = 'floor(mod(t,9.6)/2.4)';
  const pick = vals => `if(eq(${c},0),${vals[0]},if(eq(${c},1),${vals[1]},if(eq(${c},2),${vals[2]},${vals[3]})))`;
  const note = k => pick(CH.map(ch => ch[k]));
  const pad = [0, 1, 2, 3].map(k => `sin(2*PI*${note(k)}*t)`).join('+');
  const k8 = 'mod(floor(t/0.3),4)';
  const arpF = `2*if(eq(${k8},0),${note(0)},if(eq(${k8},1),${note(1)},if(eq(${k8},2),${note(2)},${note(3)})))`;
  const m8 = 'mod(t,0.3)';
  const pluck = `sin(2*PI*${arpF}*t)*exp(-9*${m8})*min(1,${m8}*300)`;
  const mb = 'mod(t,0.6)';
  const kick = `sin(2*PI*(50*${mb}+2.4*(1-exp(-30*${mb}))))*exp(-12*${mb})`;
  const d = total.toFixed(2);
  return [
    `aevalsrc='0.018*(${pad})+0.05*${pluck}+0.16*${kick}':s=44100:d=${d},lowpass=f=5200[mus0]`,
    `aevalsrc='0.035*(2*random(0)-1)*exp(-60*mod(t+0.3,0.6))':s=44100:d=${d},highpass=f=7000[hat]`,
    `[mus0][hat]amix=inputs=2:normalize=0[mus1]`,
  ];
}

// 모아 리액션 소리: 사람 말이 아니라 귀여운 '목소리 같은' 합성음(배음 3개 + 음높이 미끄러짐).
// 첫 장면 '음?'(올라감, 궁금), twist '오?!', payoff '우와~', cta '룰루', point는 짝수 번째만 '뿅'(너무 잦지 않게).
const REACTIONS = {
  hmm:  { length: 0.26, parts: [[0, 0.24, 330, 690]] },
  oh:   { length: 0.24, parts: [[0, 0.09, 520, 760], [0.11, 0.12, 640, 980]] },
  wow:  { length: 0.32, parts: [[0, 0.12, 400, 820], [0.12, 0.18, 820, 520]] },
  pyong:{ length: 0.12, parts: [[0, 0.1, 480, 1400]] },
  trill:{ length: 0.3, parts: [[0, 0.08, 700, 900], [0.1, 0.08, 760, 980], [0.2, 0.09, 840, 1100]] },
};
function reactionFor(scene, i) {
  if (scene.moments && scene.moments[0] && scene.moments[0].gag === 'tease') return { length: 0.6, giggle: true }; // 키득키득 하고 말 시작
  if (i === 0) return REACTIONS.hmm;
  if (scene.beat === 'twist') return REACTIONS.oh;
  if (scene.beat === 'payoff') return REACTIONS.wow;
  if (scene.beat === 'cta') return REACTIONS.trill;
  if (scene.beat === 'point' && i % 2 === 0) return REACTIONS.pyong;
  return null;
}
function reactionExpr(start, reaction) {
  const f = x => x.toFixed(3);
  return reaction.parts.map(([off, len, f0, f1]) => {
    const s = start + off; const x = `(t-${f(s)})`; const k = ((f1 - f0) / (2 * len)).toFixed(2);
    const phase = `(${f0}*${x}+${k}*${x}*${x})`;
    return `0.22*between(t,${f(s)},${f(s + len)})*sin(PI*${x}/${len})*(sin(2*PI*${phase})+0.45*sin(4*PI*${phase})+0.2*sin(6*PI*${phase}))`;
  }).join('+');
}

// ---------- 개그(gag) 효과음: 짧은 소리를 따로 만들어(로컬 시간 t) 제자리에 끼워 넣는다. 모두 코드로 합성(저작권 없음).
// 템플릿(cosmos.html)의 박자와 같다: snatch 커서는 1.2초부터 0.16초마다 클릭, regret은 0.35초부터 0.34초마다 땅을 친다.
// 장면(moment)이 문장보다 많으면(한 문장에 '상상 → 결과' 두 장면) 마지막 문장을 나눠 장면마다 제 몫을 준다.
// 다음 장면의 cue 바로 앞 문장부호(, ! ? … .)에서 자르고, 없으면 가운데 가까운 문장부호에서 자른다. 시각은 글자 비율로 나눈다.
function fitSentences(sentences, moments) {
  const out = sentences.map(x => ({ ...x }));
  for (let k = 1; k < (moments || []).length && out.length && out.length < moments.length; k++) {
    if (out[k]) continue;
    const se = out[k - 1], text = se.text, cue = moments[k].cue;
    const marks = [...text.matchAll(/[,!?….~]\s*/g)].map(m => m.index + m[0].length).filter(c => c > 2 && c < text.length - 2);
    const ci = cue ? text.indexOf(cue) : -1;
    let cut = ci > 2 ? (marks.filter(c => c <= ci).pop() || ci) : marks.sort((a, b) => Math.abs(a - text.length / 2) - Math.abs(b - text.length / 2))[0];
    if (!cut) break;
    const at = se.start + (se.end - se.start) * (cut / text.length);
    out.splice(k - 1, 1, { ...se, text: text.slice(0, cut).trim(), end: at }, { ...se, text: text.slice(cut).trim(), start: at });
  }
  return out;
}
const GAG_HOLD = { pile: 2.1, snatch: 3.1, tease: 0, regret: 1.5, dive: 2.0 };
const READ_HOLD = 0.9; // 칠판 마지막 줄이 다 써진 뒤 읽을 시간(초). 다 쓰자마자 장면이 바뀌던 문제(2026-12-10)
const ACT_LEAD = 0.35; // 행동이 말보다 먼저 시작하는 시간(초) // cue 뒤로 장면이 최소 이만큼 이어진다(개그가 숨 쉴 틈)
const ZIP_START = 1.2, ZIP_SEG = 0.16, POUND_START = 0.35, POUND = 0.34;
// 웃음소리: 목소리 배음 + 모음 공명(포먼트)으로 '하하하'·'히히히'를 만든다. voices = [기본음, 음절 속도, 시작 지연]
function laughExpr(len, voices, formants, gain) {
  const f = x => x.toFixed(4);
  return voices.map(([f0, rate, off]) => {
    const x = `max(0,t-${f(off)})`;
    const env = `gte(t,${f(off)})*pow(sin(PI*mod(${rate}*${x},1)),2)*exp(-1.1*${x})*lt(${x},${f(len - off)})`;
    const phase = `(${f0}*(${x}-0.05*${x}*${x}))`;
    const harm = Array.from({ length: 10 }, (_, k) => {
      const h = k + 1, fr = f0 * h;
      const a = formants.reduce((n, [fc, bw, g]) => n + g / (1 + Math.pow((fr - fc) / bw, 2)), 0.08) / h ** 0.3;
      return a < 0.03 ? null : `${a.toFixed(3)}*sin(2*PI*${h}*${phase})`;
    }).filter(Boolean).join('+');
    return `${gain}*${env}*(${harm})`;
  }).join('+');
}
const LAUGH = (len = 1.7) => laughExpr(len, [[215, 5.2, 0], [265, 5.9, 0.08], [178, 4.7, 0.15]], [[800, 180, 1], [1200, 220, 0.6]], 0.09);
const GIGGLE = (len = 0.6) => laughExpr(len, [[380, 7.5, 0], [450, 8.2, 0.05]], [[320, 120, 0.8], [2300, 300, 0.7]], 0.1);
const thump = (at, g = 0.4, hz = 75) => `${g}*gte(t,${at.toFixed(3)})*sin(2*PI*(${hz}*(t-${at.toFixed(3)})+2.5*(1-exp(-25*(t-${at.toFixed(3)})))))*exp(-13*max(0,t-${at.toFixed(3)}))`;
const blip = (at, f0, f1, len, g = 0.16) => { const x = `(t-${at.toFixed(3)})`; const k = ((f1 - f0) / (2 * len)).toFixed(2); return `${g}*between(t,${at.toFixed(3)},${(at + len).toFixed(3)})*sin(PI*${x}/${len})*sin(2*PI*(${f0}*${x}+${k}*${x}*${x}))`; };
// 한 개그의 효과음 조각들: [{ at(장면 안 시각이 아니라 영상 전체 시각), len, expr, noise? }]
const DIVE_LINE0 = 0.35, DIVE_STEP = 0.26; // 템플릿과 같은 박자: 화면 줄이 뜨는 시각(빠르게)
const diveLines = m => String((m && m.screen) || '').split('/').map(x => x.trim()).filter(Boolean).slice(0, 5);
// 칠판·종이(문서·일기장 등) dive는 도식 대신 손글씨: 확대된 동안 내내 글자가 한 자씩 슥슥 써진다(2026-12-09 사용자 결정).
const PAPER = /document|book|letter|clipboard|newspaper/;
const diveItem = m => (m && (m.item || (m.props || [])[0])) || 'document';
const isWriting = m => PAPER.test(diveItem(m)) && !diveLines(m).some(l => l.startsWith('#'));
const graphemes = s => Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(s), x => x.segment);
const WRITE_MIN = 0.06, WRITE_MAX = 0.15, WRITE_GAP = 0.18; // 한 글자 쓰는 시간(빠름~느림), 줄 바꿈 쉼
const writeChars = m => diveLines(m).map(l => graphemes(l.replace(/^!/, '')).length);
// 확대 시간(span)을 꽉 채우게 글자 속도를 맞춘다. 줄마다 {at(개그 기준 시각), ch(한 글자 시간), n(글자 수)}
function writePlan(m, span) {
  const n = writeChars(m); const total = n.reduce((a, b) => a + b, 0) || 1;
  const ch = Math.max(WRITE_MIN, Math.min(WRITE_MAX, (span - DIVE_LINE0 - READ_HOLD - WRITE_GAP * (n.length - 1)) / total));
  let at = DIVE_LINE0; return n.map(c => { const r = { at: +at.toFixed(3), ch: +ch.toFixed(3), n: c }; at += c * ch + WRITE_GAP; return r; });
}
function gagSounds(kind, T, end, extra = {}) {
  const out = [];
  if (kind === 'pile') {
    out.push({ at: T, len: 0.45, expr: blip(0, 1700, 450, 0.42, 0.09) });                               // 휘이잉(떨어지는 소리)
    out.push({ at: T + 0.4, len: 1.6, expr: Array.from({ length: 12 }, (_, k) => thump(0.02 + k * 0.1 + (k % 3) * 0.02, k ? 0.22 : 0.45, 70 + (k % 4) * 12)).join('+') }); // 쿵쿵쿵 쌓이는 소리
    out.push({ at: T + 0.6, len: 1.2, expr: DIZZY() });                                                    // 머리 빙빙(어지러움)
    out.push({ at: T + 1.2, len: 1.5, expr: LAUGH(1.5) });                                               // 웃음
  }
  if (kind === 'snatch') {
    out.push({ at: T, len: 0.2, expr: blip(0, 500, 1500, 0.12, 0.18) });                                 // 뾱(튀어나옴)
    out.push({ at: T + 0.5, len: 0.35, noise: true, expr: 'exp(-pow((t-0.12)/0.07,2))' });               // 휙(낚아챔)
    out.push({ at: T + 0.55, len: 0.3, expr: blip(0, 520, 760, 0.09, 0.2) + '+' + blip(0.11, 640, 980, 0.12, 0.2) }); // 오?!
    const zl = Math.max(0.5, end - T - ZIP_START);
    const clicks = Array.from({ length: Math.min(24, Math.floor(zl / ZIP_SEG)) }, (_, k) => blip(ZIP_SEG * (k + 1), 2200, 2000, 0.025, 0.1)).join('+');
    out.push({ at: T + ZIP_START, len: zl, expr: `0.05*sin(2*PI*(620*t+90*sin(2*PI*6.2*t)))*(1-exp(-8*t))+${clicks}` }); // 윙윙 + 딸깍딸깍
  }
  if (kind === 'dive') { // 소재 속으로 쏙: 휘익 빨려 들어가는 소리 + 뾰로롱, 화면 줄이 뜰 때마다 톡, 강조 줄은 띠용
    out.push({ at: T, len: 0.5, expr: blip(0, 300, 1300, 0.45, 0.14) });
    out.push({ at: T + 0.5, len: 0.35, expr: blip(0, 900, 1500, 0.1, 0.14) + '+' + blip(0.12, 1200, 1900, 0.14, 0.12) });
    if (extra.write) (extra.lines || []).forEach((ln, k) => { const w = extra.write[k]; if (!w) return; const at = T + w.at; // 손글씨: 글자마다 슥, 강조 줄은 끝에 띠용
      const len = w.n * w.ch + 0.1;
      out.push({ at, len, noise: true, expr: Array.from({ length: Math.min(w.n, 40) }, (_, j) => `${(0.35 + ((j * 5) % 4) * 0.08).toFixed(2)}*exp(-pow((t-${(j * w.ch + w.ch * 0.45).toFixed(3)})/${(w.ch * 0.28).toFixed(3)},2))`).join('+') });
      if (ln.startsWith('!')) out.push({ at: at + w.n * w.ch, len: 0.5, expr: blip(0, 900, 220, 0.42, 0.2) + '+' + thump(0.02, 0.25, 110) }); });
    else (extra.lines || []).forEach((ln, k) => { const at = T + DIVE_LINE0 + k * DIVE_STEP;
      if (ln.startsWith('!') || ln === '#empty' || /→\s*!/.test(ln)) out.push({ at, len: 0.5, expr: blip(0, 900, 220, 0.42, 0.2) + '+' + thump(0.02, 0.25, 110) }); // 띠용
      else if (ln === '#reading') out.push({ at, len: 1.0, expr: Array.from({ length: 8 }, (_, j) => blip(j * 0.1, 900 + ((j * 7) % 5) * 160, 1000 + ((j * 3) % 4) * 180, 0.06, 0.08)).join('+') }); // 삐빅삐빅(읽는 중)
      else out.push({ at, len: 0.12, expr: blip(0, 1400, 1700, 0.07, 0.12) }); // 톡
      if (ln.includes('→')) ln.split('→').slice(1).forEach((_, j) => out.push({ at: at + 0.12 * (j + 1), len: 0.1, expr: blip(0, 1100, 1500, 0.06, 0.1) })); });
  }
  if (kind === 'regret') {
    out.push({ at: T, len: 0.3, expr: blip(0, 600, 500, 0.07, 0.17) + '+' + blip(0.09, 700, 1400, 0.13, 0.17) }); // 엣-큥
    const n = Math.max(1, Math.floor((end - T - POUND_START) / POUND));
    out.push({ at: T + POUND_START, len: n * POUND + 0.3, expr: Array.from({ length: Math.min(n, 8) }, (_, k) => thump(k * POUND, 0.55, 52) + '+' + thump(k * POUND, 0.22, 150)).join('+') }); // 쿵! 쿵!(땅 치기)
    out.push({ at: T + POUND_START, len: n * POUND + 0.3, noise: true, expr: Array.from({ length: Math.min(n, 8) }, (_, k) => `0.8*exp(-pow((t-${(k * POUND).toFixed(3)})/0.025,2))`).join('+') }); // 퍽(두드리는 소리)
  }
  return out;
}

// 감정 효과음(코드로 합성): 표정마다 소리 하나. 높낮이 미끄럼(blip)·통통(thump)·웃음(GIGGLE)을 섞는다.
const DIZZY = () => `0.11*sin(2*PI*(700*t+90*sin(2*PI*5*t)))*exp(-1.6*t)+` + [0, 0.22, 0.44, 0.66].map((o, j) => blip(o, j % 2 ? 1500 : 1900, j % 2 ? 1900 : 1500, 0.14, 0.09)).join('+');
// 우는 소리: 떨리며 내려가는 '흐애앵' 두 번(목소리 배음 + 비브라토)
const CRY = () => [[0, 0.5], [0.52, 0.55]].map(([o, l]) => { const x = `(t-${o})`; const ph = `(560*${x}-150*${x}*${x}+4*sin(2*PI*8*${x}))`;
  return `0.13*between(t,${o},${o + l})*sin(PI*${x}/${l})*(sin(2*PI*${ph})+0.5*sin(4*PI*${ph})+0.25*sin(6*PI*${ph}))`; }).join('+');
const EMOTE = {
  surprised: { len: 0.6, expr: () => blip(0, 520, 760, 0.09, 0.24) + '+' + blip(0.11, 640, 1250, 0.16, 0.24) + '+' + thump(0, 0.3, 70) + '+' + `0.08*gte(t,0.18)*(sin(2*PI*1760*(t-0.18))+sin(2*PI*2637*(t-0.18)))*exp(-6*max(0,t-0.18))` }, // 두둥 + 오?! + 반짝
  scream: { len: 0.6, expr: () => blip(0, 1500, 500, 0.55, 0.16) + '+' + blip(0, 1530, 510, 0.55, 0.08) },           // 으아아(내려가는 비명)
  wow: { len: 0.36, expr: () => blip(0, 400, 820, 0.14, 0.18) + '+' + blip(0.14, 820, 520, 0.2, 0.18) },             // 우와
  happy: { len: 0.32, expr: () => [0, 0.09, 0.18].map((o, j) => blip(o, 700 + j * 90, 900 + j * 110, 0.09, 0.14)).join('+') }, // 또로롱
  love: { len: 0.4, expr: () => blip(0, 600, 900, 0.16, 0.15) + '+' + blip(0.18, 900, 1300, 0.2, 0.15) },
  cool: { len: 0.2, expr: () => blip(0, 480, 1400, 0.12, 0.16) },                                                     // 뾱
  dazed: { len: 1.2, expr: () => DIZZY() },                                                                          // 삐요삐요 빙글빙글
  think: { len: 0.4, expr: () => blip(0, 300, 360, 0.18, 0.14) + '+' + blip(0.2, 360, 300, 0.18, 0.12) },             // 흐음
  sad: { len: 1.1, expr: () => CRY() },                                                                              // 흐애앵(우는 소리)
  oops: { len: 0.3, expr: () => blip(0, 600, 500, 0.07, 0.17) + '+' + blip(0.09, 700, 1400, 0.13, 0.17) },            // 엣큥
  angry: { len: 0.4, expr: () => thump(0, 0.3, 90) + '+' + thump(0.14, 0.3, 90) },                                   // 쿵쿵
  tease: { len: 0.6, expr: () => GIGGLE(0.6) },                                                                       // 키득
};

// 효과음: 모아 리액션 · 캡션 '톡'(장면마다) · 전환 '휙'(wipe/whip/zoom) · 줌 '쿵' · 페이드 '차임' · point 장면 '체크' · 마무리 '띵'
function sfxGraph(timings, board, total) {
  const d = total.toFixed(2);
  const f = x => x.toFixed(3);
  const tone = [];
  const noise = [];
  const gagParts = [];
  timings.forEach((t, i) => {
    const s = board.scenes[i];
    if (t.reaction && t.reaction.giggle) gagParts.push({ at: t.start + 0.02, len: 0.6, expr: GIGGLE(0.6) });
    else if (t.reaction) tone.push(reactionExpr(t.start + 0.02, t.reaction));
    (t.gags || []).forEach(g => gagParts.push(...gagSounds(g.kind, t.start + g.at, t.start + t.dur, { lines: diveLines(s.moments[g.k]), write: g.write })));
    // '보내 주세요': 택배가 도착하듯 휙 + 띵동
    (t.sentences || []).forEach(se => { const ix = se.text.indexOf('보내'); if (ix < 0) return; const at = t.start + se.start + (se.end - se.start) * ix / Math.max(1, se.text.length);
      gagParts.push({ at, len: 0.3, noise: true, expr: 'exp(-pow((t-0.12)/0.06,2))' });
      gagParts.push({ at: at + 0.25, len: 1.3, expr: `0.16*(sin(2*PI*659*t)+0.4*sin(2*PI*1318*t))*exp(-4*t)*lt(t,0.55)+0.16*gte(t,0.45)*(sin(2*PI*523*(t-0.45))+0.4*sin(2*PI*1046*(t-0.45)))*exp(-3.5*max(0,t-0.45))` }); });
    // 모아의 감정 효과음: 순간(moment)마다 표정에 맞는 짧은 소리. 개그가 있는 순간은 개그 소리가 대신한다.
    (s.moments || []).forEach((m, k) => {
      const se = (t.sentences || [])[k]; if (!se || m.gag) return;
      const at = t.start + (t.acts ? t.acts[k] : se.start) + 0.04; // 모아가 통 튀는 순간
      const emo = EMOTE[m.face]; if (emo) gagParts.push({ at, len: emo.len, expr: emo.expr() });
      if (m.fx === 'rain') { gagParts.push({ at: at + 0.05, len: 0.45, expr: blip(0, 1700, 450, 0.42, 0.08) });
        gagParts.push({ at: at + 0.45, len: 0.8, expr: Array.from({ length: 6 }, (_, j) => thump(0.02 + j * 0.11, j ? 0.18 : 0.32, 80 + (j % 3) * 14)).join('+') }); }
      if (m.fx === 'burst') gagParts.push({ at: at + 0.08, len: 0.16, expr: blip(0, 480, 1400, 0.12, 0.15) });
    });
    Object.values(t.signs || {}).forEach(a => gagParts.push({ at: t.start + a + 0.05, len: 0.5, expr: `0.1*(sin(2*PI*1568*t)+0.5*sin(2*PI*2093*t))*exp(-6*t)` })); // 팻말 '띵'
    // (소제목 '톡'·point '체크'·마무리 '띵'은 화면 움직임 없이 소리만 나서 뺐다 — 효과음은 늘 행동과 함께)
    if (i > 0) {
      const b = t.start; const kind = transitionInto(s);
      if (kind !== 'fade') noise.push(`exp(-pow((t-${f(b - 0.03)})/0.085,2))`);
      if (kind === 'zoom') tone.push(`0.45*gte(t,${f(b)})*sin(2*PI*52*(t-${f(b)}))*exp(-7*max(0,t-${f(b)}))`);
      if (kind === 'fade') tone.push(`0.10*gte(t,${f(b)})*(sin(2*PI*1318.5*(t-${f(b)}))+0.6*sin(2*PI*1975.5*(t-${f(b)})))*exp(-4*max(0,t-${f(b)}))`);
    }
  });
  // 같은 효과음이 또 나오면 매번 조금씩 바꾼다(높낮이·빠르기 1 → 1.12 → 0.89 → 1.22 → 0.82 …)
  const seen = {}; const VAR = [1, 1.12, 0.89, 1.22, 0.82, 1.3, 0.76];
  gagParts.forEach(g => { const key = g.expr.replace(/[\d.]+/g, '#').slice(0, 120) + (g.noise ? 'n' : ''); const n = seen[key] = (seen[key] || 0) + 1; g.rate = VAR[(n - 1) % VAR.length]; });
  return [
    `aevalsrc='${tone.join('+') || '0'}':s=44100:d=${d}[tone]`,
    `aevalsrc='0.5*(2*random(1)-1)*(${noise.join('+') || '0'})':s=44100:d=${d},highpass=f=600,lowpass=f=4500[swoosh]`,
    ...gagParts.map((g, k) => `aevalsrc='${g.noise ? `0.5*(2*random(${k + 2})-1)*(${g.expr})` : g.expr}':s=44100:d=${g.len.toFixed(2)}${g.noise ? ',highpass=f=700,lowpass=f=5000' : ''}${g.rate && g.rate !== 1 ? `,asetrate=${Math.round(44100 * g.rate)},aresample=44100` : ''},adelay=${Math.round(g.at * 1000)}|${Math.round(g.at * 1000)},apad=whole_dur=${d}[gag${k}]`),
    `[tone][swoosh]${gagParts.map((_, k) => `[gag${k}]`).join('')}amix=inputs=${2 + gagParts.length}:normalize=0,pan=stereo|c0=c0|c1=c0[sfx]`,
  ];
}

function audioGraph(timings, total, board) {
  const inputs = [];
  const parts = [];
  timings.forEach((t, i) => {
    inputs.push('-i', t.file);
    parts.push(`[${i + 1}:a]aresample=44100,adelay=${Math.round((t.start + t.lead) * 1000)}|${Math.round((t.start + t.lead) * 1000)},apad=whole_dur=${total.toFixed(2)}[v${i}]`);
  });
  const n = timings.length;
  const d = total.toFixed(2);
  const fades = `afade=t=in:d=1,afade=t=out:st=${Math.max(0, total - 1.5).toFixed(2)}:d=1.5`;
  const file = musicFile();
  if (file) {
    inputs.push('-stream_loop', '-1', '-i', file);
    parts.push(`[${n + 1}:a]aresample=44100,atrim=0:${d},volume=0.35,${fades},aformat=channel_layouts=stereo[bgm]`);
  } else {
    parts.push(...synthMusic(total), `[mus1]${fades},pan=stereo|c0=c0|c1=c0[bgm]`);
  }
  parts.push(...sfxGraph(timings, board, total));
  parts.push(`${timings.map((_, i) => `[v${i}]`).join('')}amix=inputs=${n}:normalize=0,pan=stereo|c0=c0|c1=c0,asplit=2[voice][vsc]`);
  // 말할 때는 배경음악을 줄인다(사이드체인 더킹)
  parts.push('[bgm][vsc]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=350[bgmd]');
  parts.push('[voice][bgmd][sfx]amix=inputs=3:normalize=0,loudnorm=I=-18:TP=-1.5:LRA=11,aresample=44100[aout]');
  return { inputs, filter: parts.join(';'), music: file ? path.basename(file) : '자체 생성 곡(저작권 없음)' };
}

let browserPromise = null;
function browser() {
  if (!browserPromise) {
    browserPromise = chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });
  }
  return browserPromise;
}

async function render(storyboard, name, preview = false) {
  const started = Date.now();
  const { board, fixes } = sanitize(storyboard);
  const safeName = String(name || `reels_${Date.now()}`).replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 60);
  const work = fs.mkdtempSync(path.join(OUT_DIR, `${safeName}_`));
  const { timings, total } = await synthesize(board, work);

  // 영상은 2배(1440×2560, 2K)로 찍어 고화질 원본을 만들고, Notion용은 그 원본을 720×1280으로 줄여 5MB 안에 맞춘다. 미리보기는 1배.
  const page = await (await browser()).newPage({ viewport: { width: 720, height: 1280 }, deviceScaleFactor: preview ? 1 : HQ_SCALE });
  try {
    page.on('pageerror', error => console.error('template error:', error.message));
    await page.goto(`file://${TEMPLATES[board.style]}`);
    await page.waitForFunction(() => window.templateReady === true, null, { timeout: 30000 });
    await page.evaluate(([b, t]) => window.setup(b, t), [board, timings.map(({ start, dur, chunks, sentences, gags, lines, signs, acts }) => ({ start, dur, chunks, sentences, gags, lines, signs, acts }))]);
    if (preview) {
      // 미리보기: 장면마다 한 프레임만 그려 한 장으로 모은다(디자인 확인용, 몇 초면 끝난다).
      const shots = [];
      for (const t of timings) { await page.evaluate(time => window.renderAt(time), t.start + t.dur * 0.85); shots.push(await page.screenshot({ type: 'jpeg', quality: 88 })); }
      shots.forEach((jpg, i) => fs.writeFileSync(path.join(work, `scene_${String(i + 1).padStart(2, '0')}.jpg`), jpg));
      const sheet = path.join(work, 'preview.jpg');
      const cols = Math.min(4, shots.length);
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(work, 'scene_%02d.jpg'), '-vf', `scale=360:-1,tile=${cols}x${Math.ceil(shots.length / cols)}:padding=8:color=white`, '-frames:v', '1', sheet]);
      return { preview: true, seconds: Math.round(total * 10) / 10, sheet: fs.readFileSync(sheet).toString('base64') };
    }

    // 전체 길이를 소리 길이에 맞추고, 파일 크기가 Notion 한도 안에 들어가도록 비트레이트를 정한다.
    const kbps = Math.max(450, Math.min(2400, Math.floor((MAX_BYTES * 8 / 1000) / total) - 110));
    const output = path.join(work, `${safeName}.mp4`);           // Notion용(720×1280, 5MB 이하)
    const hqOutput = path.join(work, `${safeName}_2k.mp4`);      // 내 PC·인스타용 고화질 원본(1440×2560)
    // 소리를 먼저 한 파일로 섞는다(음량 정규화 포함). 영상 인코딩과 나눠야 소리 오류가 프레임 파이프를 끊지 않는다.
    const { inputs, filter } = audioGraph(timings, total, board);
    const mix = path.join(work, 'mix.wav');
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', ...inputs, '-filter_complex', filter, '-map', '[aout]', '-t', total.toFixed(2), mix]);
    const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-i', mix, '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-maxrate', '20000k', '-bufsize', '40000k',
      '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-t', total.toFixed(2), '-movflags', '+faststart', hqOutput]);
    let ffErr = '';
    ffmpeg.stderr.on('data', d => (ffErr += d));
    ffmpeg.stdin.on('error', () => {}); // 인코더가 먼저 끝나면 close 이벤트에서 오류를 알린다
    const done = new Promise((resolve, reject) => ffmpeg.on('close', code => (code === 0 ? resolve() : reject(new Error(`ffmpeg 오류: ${ffErr.slice(-600)}`)))));
    const frames = Math.ceil(total * FPS);
    const sheetTimes = timings.map(t => t.start + t.dur * 0.55);
    const sheetFrames = [];
    for (let f = 0; f < frames; f++) {
      const t = f / FPS;
      await page.evaluate(time => window.renderAt(time), t);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 92 });
      if (ffmpeg.exitCode !== null) break;
      if (!ffmpeg.stdin.write(jpg)) await new Promise(r => { ffmpeg.stdin.once('drain', r); ffmpeg.once('close', r); });
      if (sheetTimes.some(st => Math.abs(st - t) < 0.5 / FPS)) sheetFrames.push(jpg);
    }
    ffmpeg.stdin.end();
    await done;
    // Notion용: 고화질 원본을 720×1280으로 줄이고 비트레이트를 낮춰 5MB 안에 맞춘다
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', hqOutput, '-vf', 'scale=720:1280:flags=lanczos',
      '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.25)}k`, '-bufsize', `${kbps * 2}k`,
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-movflags', '+faststart', output]);

    // 장면별 대표 프레임을 한 장으로 모은 미리보기(검수·문서용)
    const sheetFile = path.join(work, 'contact_sheet.jpg');
    sheetFrames.forEach((jpg, i) => fs.writeFileSync(path.join(work, `scene_${String(i + 1).padStart(2, '0')}.jpg`), jpg));
    const cols = Math.min(4, sheetFrames.length);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(work, 'scene_%02d.jpg'), '-vf', `scale=270:-1,tile=${cols}x${Math.ceil(sheetFrames.length / cols)}:padding=8:color=white`, '-frames:v', '1', sheetFile]);

    const qa = await qualityCheck(output, board, timings, total, fixes);
    fs.writeFileSync(path.join(work, 'storyboard.json'), JSON.stringify({ board, timings: timings.map(({ file, ...t }) => t), qa }, null, 2));
    const video = fs.readFileSync(output);
    return {
      fileName: `${safeName}.mp4`, hqFileName: HQ_SCALE > 1 ? path.basename(hqOutput) : undefined, hqBytes: fs.statSync(hqOutput).size, outDir: work, seconds: Math.round(total * 10) / 10, renderSeconds: Math.round((Date.now() - started) / 1000),
      bytes: video.length, video: video.toString('base64'), sheet: fs.readFileSync(sheetFile).toString('base64'), qa,
    };
  } finally {
    await page.close();
  }
}

// 6단계 품질 기준(skill/quality.md)의 자동 검사 부분. AI 없이 코드로만 잰다.
// 항목마다 { name, ok, detail(잰 값), why(걸렸을 때 이유·고칠 곳) } — Notion '품질 검사'에 그대로 적힌다.
async function qualityCheck(file, board, timings, total, fixes) {
  const checks = [];
  const add = (name, ok, detail, why = '') => checks.push({ name, ok, detail, why: ok ? '' : why });
  const len = t => Array.from(String(t || '').replace(/\s/g, '')).length;
  const scenes = board.scenes;
  const bytes = fs.statSync(file).size;
  const words = scenes.reduce((m, s) => m + len(s.narration), 0);
  const longest = scenes.map((s, i) => ({ i: i + 1, n: len(s.narration), d: timings[i].dur })).sort((a, b) => b.d - a.d)[0];
  add('길이 15~45초', total >= 15 && total <= 45, `${total.toFixed(1)}초`,
    total > 40 ? `내레이션이 길다(전체 ${words}자, 가장 긴 장면 ${longest.i} ${longest.d.toFixed(1)}초). 장면 수를 줄이거나 문장을 짧게.` : '장면·문장이 너무 적다.');
  add('파일 5MiB 미만(무료 Notion)', bytes < 5 * 1024 * 1024, `${(bytes / 1048576).toFixed(2)}MB`, '화면 변화가 많아 용량이 크다. 렌더러 압축률(crf) 조정 필요.');
  const hook = String(scenes[0].narration || '');
  add('첫 장면 4.6초 이내(훅)', timings[0].dur <= 4.6, `${timings[0].dur.toFixed(1)}초`, `첫 장면 내레이션이 ${len(hook)}자로 길다(공유 부탁 포함). 4초면 공백 빼고 약 30자.`);
  add('훅 형식(혹시 ~있나요? + 보내 주세요)', /\?/.test(hook) && /보내\s?주세요/.test(hook) && !/있죠\?/.test(hook), hook.slice(0, 60), "훅은 단정('~있죠?') 대신 열린 질문('혹시 ~ 있나요?')과 '이 영상 보내 주세요' 공유 부탁으로.");
  add('끝에 카드뉴스 안내', /카드\s?뉴스/.test(String(scenes[scenes.length - 1].narration || '')), String(scenes[scenes.length - 1].narration || '').slice(0, 40), "마지막에 '더 궁금하면 게시물 카드뉴스를 보라'는 안내가 없다.");
  const cps = timings.map((t, i) => len(scenes[i].narration) / t.speech);
  const fast = cps.map((v, i) => [i + 1, v]).filter(([, v]) => v > 11);
  add('내레이션 속도 초당 11자 이하', !fast.length, cps.map(v => v.toFixed(1)).join(', '), `장면 ${fast.map(([i, v]) => `${i}(${v.toFixed(1)}자/초)`).join(', ')}이 빠르다. 문장을 줄이거나 나눠야 한다.`);
  const longLines = scenes.flatMap((s, i) => breathParts(s.narration).map(l => [i + 1, l.trim()])).filter(([, l]) => Array.from(l).length > 36);
  add('자막 한 문장 36자 이하(한 줄에 들어감)', !longLines.length, longLines.length ? longLines.map(([i, l]) => `${i}: ${l}`).join(' / ').slice(0, 200) : '모두 36자 이하', '문장이 길어 한 줄에 넣으려면 글씨가 작아진다. 문장을 나눠야 한다.');
  const noComma = scenes.flatMap((s, i) => breathParts(s.narration).map(l => [i + 1, l.trim()])).filter(([, l]) => Array.from(l).length > 22 && !l.includes(','));
  add('긴 문장은 쉼표로 의미 끊기', !noComma.length, noComma.length ? noComma.map(([i, l]) => `${i}: ${l}`).join(' / ').slice(0, 200) : '모두 끊김', '22자 넘는 문장에 쉼표가 없어 한 호흡에 몰아 읽는다.');
  const signs = scenes.flatMap((s, i) => (s.moments || []).filter(m => m.sign).map(m => ({ i: i + 1, sign: m.sign, gloss: m.gloss || '', focus: !!m.focus })));
  add('용어 팻말 2~5개', signs.length >= 2 && signs.length <= 5, signs.map(x => `${x.i}:${x.sign}`).join(', ') || '없음',
    signs.length < 2 ? '카드뉴스 주석 용어가 대본에 거의 안 쓰였거나 팻말 칸을 비웠다.' : '팻말이 너무 많아 화면이 복잡하다.');
  const noGloss = signs.filter(x => !x.gloss);
  add('팻말마다 사전식 정의', !noGloss.length, signs.map(x => `${x.sign}=${x.gloss || '(없음)'}`).join(', ') || '팻말 없음', `${noGloss.map(x => x.sign).join(', ')} 팻말에 풀이가 없다.`);
  const focusAt = scenes.flatMap((s, i) => (s.moments || []).map((m, k) => m.focus ? `${i + 1}-${k + 1}` : '').filter(Boolean));
  add('강조 줌 4번 이하', focusAt.length <= 4, `${focusAt.length}번 (${focusAt.join(', ') || '없음'})`, '줌이 너무 잦아 어지럽다.');
  add('마지막 장면이 정리(payoff)', ['cta', 'payoff'].includes(scenes[scenes.length - 1].beat), scenes[scenes.length - 1].beat, '마지막 장면이 한 줄 정리가 아니다.');
  const settings = new Set(scenes.map(s => s.setting)).size;
  add('무대 2종 이상(단조로움 방지)', settings >= 2, `${settings}종`, '모든 장면이 같은 무대라 단조롭다.');
  const gags = scenes.flatMap(s => (s.moments || []).map(m => m.gag).filter(g => g && g !== 'dive'));
  const flat = scenes.map((s, i) => [i + 1, s.beat === 'cta' || (s.moments || []).some(m => m.gag)]).filter(([, has]) => !has).map(([i]) => i);
  add('장면마다 개그나 소재 속으로 쏙(dive)', flat.length <= 1, flat.length ? `밋밋한 장면 ${flat.join(', ')}` : '모든 장면', `장면 ${flat.join(', ')}에 개그도 dive도 없어 밋밋하다.`);
  add('개그 2~4개(효과음)', gags.length >= 2 && gags.length <= 4, gags.join(', ') || '없음', gags.length < 2 ? '개그(깔림·키득·후회)가 적어 효과음과 재미가 줄었다.' : '개그가 너무 많다.');
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-i', file, '-vf', 'blackdetect=d=0.3:pic_th=0.95', '-af', 'volumedetect', '-f', 'null', '-']);
  const black = (stderr.match(/black_start/g) || []).length;
  add('검은 화면 없음', black === 0, `${black}구간`, '렌더링 중 빈 화면이 생겼다(장면 전환 오류).');
  const mean = Number((stderr.match(/mean_volume: (-?[\d.]+) dB/) || [])[1]);
  add('평균 음량 -30~-12dB', mean >= -30 && mean <= -12, `${mean} dB`, mean > -12 ? '소리가 너무 크다.' : '소리가 너무 작다.');
  if (fixes.length) add('렌더러 값 보정 없음', false, fixes.join('; '), '대본에 렌더러가 모르는 값이 있어 비슷한 값으로 바꿔 그렸다(화면엔 문제없을 수 있음).');
  const passed = checks.filter(c => c.ok).length;
  const bad = checks.filter(c => !c.ok);
  const summary = `${passed}/${checks.length} 통과` + (bad.length ? '\n' + bad.map(c => `❌ ${c.name} — ${c.detail}\n   이유: ${c.why}`).join('\n') : ' · 문제 없음');
  return { passed, total: checks.length, ok: passed === checks.length, checks, summary };
}

// 카드뉴스: 카드마다 3D 디오라마(우주 배경 없이) + 모아 말풍선 + 블로그 줄글을 1080×1350 JPEG로 찍는다.
const CARD_PROPS = ['phone', 'laptop', 'book', 'magnifier', 'check', 'question', 'clock', 'coin', 'chart', 'lightbulb', 'shield', 'gift', 'house', 'controller', 'cup', 'plant', 'star', 'heart', 'rocket', 'document', 'robot', 'pizza', 'cloud', 'bolt', 'screw', 'trophy'];
// 모델이 '일부'를 한자 '一부'로 쓰는 일이 있다(2026-12-11): 한글에 붙은 한자 一는 '일'로 바꾼다
const fixHan = v => typeof v === 'string' ? v.replace(/一(?=[가-힣])/g, '일').replace(/([가-힣])一/g, '$1일') : Array.isArray(v) ? v.map(fixHan) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fixHan(x)])) : v;
function cleanDeck(deck) {
  deck = fixHan(deck);
  const cut = (t, n) => Array.from(String(t || '').trim()).slice(0, n).join('');
  const cards = (deck.cards || []).slice(0, 20).map(c => ({
    heading: cut(c.heading, 60), bubble: cut(c.bubble, 220), closing: cut(c.closing, 700), closingHeading: cut(c.closingHeading, 60), body: (c.body || []).slice(0, 8).map(l => cut(l, 420)), notes: (c.notes || []).slice(0, 6).map(l => cut(l, 110)),
    setting: c.cover && !c.outro && !c.finale ? 'space' : ENUMS.setting.includes(c.setting) ? c.setting : 'room', /* 첫 장(썸네일)은 언제나 어두운 우주 배경 */ props: [...new Set((c.props || []).filter(n => CARD_PROPS.includes(n)))].slice(0, 6),
    face: ENUMS.face.includes(c.face) ? c.face : '', pose: ENUMS.character.includes(c.pose) ? c.pose : 'wave',
    gag: ['pile', 'regret', 'tease'].includes(c.gag) ? c.gag : '', item: CARD_PROPS.includes(c.item) ? c.item : '',
    palette: ENUMS.palette.includes(c.palette) ? c.palette : '',
    ...(c.cover ? { cover: true, question: cut(c.question, 90) } : {}),
    ...(c.outro ? { outro: true } : {}),
    ...(c.finale ? { finale: true, cta: cut(c.cta, 40) } : {}),
    ...(c.source ? { source: cut(c.source, 420) } : {}),
    ...(c.dive && c.dive.screen ? { dive: { item: cut(c.dive.item, 20) || 'document', screen: cut(c.dive.screen, 80) } } : {}), // 짝 릴스 장면의 칠판·화면(다 써진 모습)
  }));
  return varyDeck({ title: cut(deck.title, 40), palette: ENUMS.palette.includes(deck.palette) ? deck.palette : 'lavender', cards }, deck.look);
}
async function renderCards(rawDeck, name) {
  const deck = cleanDeck(rawDeck);
  if (deck.cards.length < 1) throw new Error('카드가 없습니다.');
  const safeName = String(name || `cards_${Date.now()}`).replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 60);
  const work = fs.mkdtempSync(path.join(OUT_DIR, `${safeName}_`));
  const page = await (await browser()).newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  try {
    page.on('pageerror', error => console.error('card template error:', error.message));
    await page.goto(`file://${TEMPLATES.cosmos}`);
    await page.waitForFunction(() => window.templateReady === true, null, { timeout: 30000 });
    const images = [];
    // 말풍선 자리 기준: 두 번째 본문 카드를 먼저 그려 그 자리를 모든 본문 카드에 쓴다
    const bodyIdx = deck.cards.map((c, i) => (!c.cover && c.body && c.body.length && c.bubble ? i : -1)).filter(i => i >= 0);
    const refIdx = bodyIdx[1] ?? bodyIdx[0];
    await page.evaluate(() => { window.BUB_FIX = null; window.BUB_PREV = null; window.__outroBub = null; window.__CARD_BOX = null; });
    if (refIdx !== undefined) {
      await page.evaluate(([d, k]) => window.renderCard(d, k), [deck, refIdx]);
      await page.evaluate(() => { window.BUB_FIX = window.__lastBub || null; });
    }
    for (let i = 0; i < deck.cards.length; i++) {
      await page.evaluate(([d, k]) => window.renderCard(d, k), [deck, i]);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
      fs.writeFileSync(path.join(work, `card_${String(i + 1).padStart(2, '0')}.jpg`), jpg);
      images.push(jpg.toString('base64'));
    }
    console.log('카드 배치', JSON.stringify(await page.evaluate(() => ({ 마지막말풍선: window.__outroBub, 본문상자: window.__cardBox }))));
    fs.writeFileSync(path.join(work, 'deck.json'), JSON.stringify(deck, null, 2));
    return { outDir: work, count: images.length, images, deck };
  } finally {
    await page.close();
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

let busy = Promise.resolve();
http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
    if (req.method === 'GET' && (req.url === '/skill' || req.url.startsWith('/skill?'))) {
      const style = new URL(req.url, 'http://x').searchParams.get('style') || DEFAULT_STYLE;
      return send(res, 200, { guide: readSkill(style), style });
    }
    if (req.method === 'POST' && req.url === '/render') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { storyboard, name, preview } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      // 한 번에 하나씩 렌더링한다(메모리와 CPU 보호).
      const job = busy.then(() => render(storyboard, name, !!preview));
      busy = job.catch(() => {});
      return send(res, 200, await job);
    }
    if (req.method === 'POST' && req.url === '/cards') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const { deck, name } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const job = busy.then(() => renderCards(deck, name));
      busy = job.catch(() => {});
      return send(res, 200, await job);
    }
    // 작성 서비스의 'Claude SVG 일러스트' 이미지 옵션: SVG를 PNG로 바꾼다. 외부 주소는 막는다.
    if (req.method === 'POST' && req.url === '/rasterize') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { svg, size } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!/^\s*<svg[\s>]/i.test(String(svg)) || String(svg).length > 400000) return send(res, 400, { error: 'SVG가 아닙니다.' });
      const px = Math.min(1536, Math.max(256, Number(size) || 1024));
      const context = await (await browser()).newContext({ viewport: { width: px, height: px }, javaScriptEnabled: false });
      try {
        await context.route('**/*', route => route.abort());
        const page = await context.newPage();
        await page.setContent(`<html><body style="margin:0;background:#fff">${String(svg).replace(/<svg/i, `<svg width="${px}" height="${px}"`)}</body></html>`);
        const png = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: px, height: px } });
        return send(res, 200, { png: png.toString('base64') });
      } finally {
        await context.close();
      }
    }
    // 인스타그램 업로드(매일 16시 AI 뉴스 릴스). 토큰은 .env의 IG_ACCESS_TOKEN.
    // 렌더러가 만든 영상 파일 내려받기(작성 서비스가 고화질 원본을 내 PC 폴더로 옮길 때): GET /file?dir=/out/…&name=…mp4
    if (req.method === 'GET' && req.url.startsWith('/file?')) {
      const q = new URL(req.url, 'http://x').searchParams;
      const file = path.resolve(String(q.get('dir') || ''), path.basename(String(q.get('name') || '')));
      if (!file.startsWith(path.resolve(OUT_DIR) + path.sep) || !file.endsWith('.mp4') || !fs.existsSync(file)) return send(res, 404, { error: '영상 파일을 찾을 수 없습니다.' });
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(file).size });
      return fs.createReadStream(file).pipe(res);
    }
    if (req.method === 'GET' && req.url === '/instagram/status') return send(res, 200, await instagram.status());
    if (req.method === 'POST' && req.url === '/instagram/carousel') {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      return send(res, 200, await instagram.publishCarousel(body.imageUrls, body.caption, body.dryRun === true));
    }
    if (req.method === 'POST' && req.url === '/instagram/publish') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { outDir, fileName, caption } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      // 렌더러가 만든 파일만 올린다.
      const file = path.resolve(String(outDir || ''), path.basename(String(fileName || '')));
      if (!file.startsWith(path.resolve(OUT_DIR) + path.sep) || !file.endsWith('.mp4') || !fs.existsSync(file)) return send(res, 400, { error: '렌더링한 영상 파일을 찾을 수 없습니다.' });
      return send(res, 200, await instagram.publishReel(file, caption));
    }
    send(res, 404, { error: '없는 주소입니다.' });
  } catch (error) {
    console.error(error);
    send(res, 500, { error: error.message });
  }
}).listen(PORT, () => console.log(`renderer http://localhost:${PORT}`));
