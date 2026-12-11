"""8단계 n8n 워크플로 JSON을 만든다. python app/tools/build_workflows.py
API 키는 넣지 않는다. 암호·주소는 n8n 컨테이너 환경 변수($env)에서 읽는다(compose.yaml).

워크플로 하나(1-4-3 전체 자동화)에 모든 흐름을 줄(가로 레인)로 나눠 한눈에 보이게 둔다.
  줄 1  매일 02:00 Hacker News AI 글 1개 · 03~05시 예약한 글 → 글·이미지·Notion ─┐
  줄 2  studio 릴스 버튼(웹훅) → 암호 확인 ───────┴→ 줄 3 [공용] 릴스 만들고 올리기 → 결과 카드 ─┐
  줄 4  (비움: 로블록스 추천은 1-3-1 워크플로로 — 2026-12-09)
  줄 5  매일 02:10  세미나 B 3줄 요약 → 요약 카드 ──────────────────────────────────────────────┤
  줄 6  어느 단계든 실패(오류 출력) → 실패 카드 ────────────────────────────────────────────────┤
  줄 7  [공용] Discord 보내기 ←─────────────────────────────────────────────────────────────────┘
같은 일을 하는 노드(릴스 만들기, Discord 보내기)는 한 벌만 두고 여러 줄이 함께 쓴다.
실패는 노드의 오류 출력으로 받아 같은 실행 안에서 카드로 알리므로, 한 줄이 실패해도 다른 줄은 계속 돈다.
id 143allinone0001: 처리한 기사 기록(staticData)을 이어 쓰려고 예전 id 유지.
"""
import json, uuid
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / '8단계_n8n-도커-자동화' / 'workflows'
NS = uuid.UUID('6b1f0c2e-1430-4c43-9a43-000000000143')
TZ = 'Asia/Seoul'
WF_ID = '143allinone0001'
FOOTER = '1-4-3 자동화'
# 릴스 영상 스타일: 'classic'(파스텔 디오라마) | 'cosmos'(우주 디오라마 + 모아 상상극 대본 + 모션그래픽 카드)
REELS_STYLE = 'cosmos'
X, Y = 260, 330   # 노드 간격(가로), 줄 간격(세로)

def nid(key): return str(uuid.uuid5(NS, key))

nodes, conn, notes = [], {}, []

def add(node, col, row, dy=0):
    node['id'] = nid('one:' + node['name'])
    node['position'] = [col * X, row * Y + dy]
    nodes.append(node); return node['name']

def link(a, b, out=0):
    conn.setdefault(a, {'main': []})
    while len(conn[a]['main']) <= out: conn[a]['main'].append([])
    conn[a]['main'][out].append({'node': b, 'type': 'main', 'index': 0})

def chain(*names):
    for a, b in zip(names, names[1:]): link(a, b)

def lane(row, title, text, cols, color, col0=0):
    notes.append({'id': nid('one:note%d' % row), 'name': '설명 %d' % row, 'type': 'n8n-nodes-base.stickyNote', 'typeVersion': 1,
                  'position': [col0 * X - 40, row * Y - 150], 'parameters': {
                      'content': '### %s\n%s' % (title, text), 'height': Y - 40, 'width': cols * X + 40, 'color': color}})

# ── 노드 모양 ─────────────────────────────────────────────────────────
def schedule(name, hour, minute=0):
    return {'name': name, 'type': 'n8n-nodes-base.scheduleTrigger', 'typeVersion': 1.2,
            'parameters': {'rule': {'interval': [{'field': 'days', 'daysInterval': 1, 'triggerAtHour': hour, 'triggerAtMinute': minute}]}}}

def apps(name, action, payload_expr, timeout=360000, on_error='continueErrorOutput'):
    """Apps Script 웹 앱 호출: { action, payload: { passcode, ... } }"""
    node = {'name': name, 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'parameters': {
        'method': 'POST', 'url': '={{ $env.APPS_SCRIPT_URL }}', 'sendBody': True, 'contentType': 'raw',
        'rawContentType': 'text/plain;charset=utf-8',
        'body': "={{ JSON.stringify({ action: '%s', payload: Object.assign({ passcode: $env.DEMO_PASSCODE }, %s) }) }}" % (action, payload_expr),
        'options': {'timeout': timeout, 'redirect': {'redirect': {'followRedirects': True}}}}}
    if on_error: node['onError'] = on_error
    return node

def http(name, method, url, body=None, timeout=60000, on_error='continueErrorOutput'):
    p = {'method': method, 'url': url, 'options': {'timeout': timeout}}
    if body: p.update({'sendBody': True, 'specifyBody': 'json', 'jsonBody': body})
    node = {'name': name, 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'parameters': p}
    if on_error: node['onError'] = on_error
    return node

def code(name, js, on_error=None):
    node = {'name': name, 'type': 'n8n-nodes-base.code', 'typeVersion': 2, 'parameters': {'jsCode': js}}
    if on_error: node['onError'] = on_error
    return node

def iff(name, expr):
    cond = {'id': nid(name + 'c'), 'leftValue': expr, 'rightValue': '', 'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}
    return {'name': name, 'type': 'n8n-nodes-base.if', 'typeVersion': 2.2, 'parameters': {
        'conditions': {'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose', 'version': 2}, 'combinator': 'and', 'conditions': [cond]}, 'options': {}}}

FAIL = '실패 카드'    # 오류 출력이 모이는 곳
SEND = '카드 꾸리기'  # 모든 카드가 모이는 곳

# ── 줄 1: 매일 2시 AI 뉴스 ───────────────────────────────────────────
R = 0
lane(R, '① 매일 02:00 Hacker News AI 글 1개 · 03~05시 예약한 글 → 카드뉴스 + 릴스 (2·3·5단계)',
     "02:00 최근 Hacker News AI 글을 추천+댓글 순으로 보고, 안 쓴 글 중 원문을 읽을 수 있는 첫 1개(2026-12-10 사용자 결정, Tavily 안 씀). 03·04·05:00 studio에서 '밤에 만들기'로 예약한 글을 하나씩(없으면 끝). 원문 읽기 → 사실 정리 → 인스타·블로그·X 글 → Hacker News 전용 Notion 표 → 카드뉴스 → 줄 ③ 릴스. 결과는 Notion과 내 PC 폴더에 저장하고, 인스타 게시는 n8n 환경 변수 IG_AUTO_POST=1일 때만.", 7, 4)
add(schedule('매일 2시', 2), 0, R + 1, -Y // 2)
for k, hour in enumerate((3, 4, 5)): add(schedule('예약 %d시' % hour, hour), 0, R, -Y // 4 - 130 * (2 - k))  # 한 글에 30~50분이라 한 시간 간격
add(code('무엇을 만들까', r"""// 02시 = 오늘의 인기 AI 글, 03~05시 = 예약한 글, studio 버튼 = 붙여 넣은 글(주소가 없으면 인기 글)
const button = $('지금 수집 (웹훅)').isExecuted ? ($('지금 수집 (웹훅)').first().json.body || {}) : null;
const link = button ? String(button.link || '') : '';
const mode = button ? (link ? 'link' : 'auto') : $('매일 2시').isExecuted ? 'auto' : 'night';
return [{ json: { mode, link } }];"""), 1, R)
add(http('Hacker News 글', 'POST', '={{ $env.WRITER_URL }}/news/pick', timeout=120000,
         body='={{ JSON.stringify({ passcode: $env.DEMO_PASSCODE, mode: $json.mode, link: $json.link }) }}'), 2, R)
add(code('새 글 고르기', r"""const seen = $getWorkflowStaticData('global');
seen.done = seen.done || [];
const { mode, items = [] } = $input.first().json;
// 직접 고른 글은 예전에 만들었어도 다시 만든다. 자동은 안 쓴 글만: 작성 서비스가 앞에서부터 보며 원문을 읽을 수 있는 첫 글 1개를 쓴다
const fresh = items.filter(n => n.id && (mode !== 'auto' || !seen.done.includes(n.id)));
return fresh.length ? [{ json: { ...fresh[0], mode, candidates: fresh } }] : [];   // 새 글이나 예약이 없으면 여기서 끝"""), 3, R)
# 작성 엔진 기본값 = Antigravity CLI(2026-12-08 사용자 결정). WRITER_ENGINE=gemini로 두면 예전처럼 Apps Script(Gemini API)가 쓴다.
ENGINE = "($env.WRITER_ENGINE || 'antigravity')"
WRITER = "['claude','codex','antigravity'].includes(%s)" % ENGINE
add({'name': '글·이미지·Notion 저장', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueErrorOutput', 'parameters': {
    # 원문 읽기는 작성 서비스(내 PC :8095)만 할 수 있어 엔진과 상관없이 거기로 보낸다. 작성 엔진: 기본 Antigravity CLI
    'method': 'POST', 'url': "={{ $env.WRITER_URL }}/write",
    'sendBody': True, 'contentType': 'raw', 'rawContentType': 'text/plain;charset=utf-8',
    'body': "={{ JSON.stringify({ passcode: $env.DEMO_PASSCODE, newsId: $json.id, candidates: $json.candidates, manual: $json.mode !== 'auto', category: 'AI 뉴스', channels: ['instagram', 'blog', 'x'], engine: %s, model: $env.WRITER_MODEL || '', image: 'cloudflare' }) }}" % ENGINE,
    'options': {'timeout': 1800000, 'redirect': {'redirect': {'followRedirects': True}}}}}, 4, R)
add(code('기사 기록·릴스 입력', r"""const seen = $getWorkflowStaticData('global');
const item = $('새 글 고르기').first().json;
const out = $input.first().json;
if (out.error) throw new Error(out.error);          // → 실패 카드
seen.done = [...(seen.done || []), ...(out.skipped || []), out.newsId || item.id].slice(-300);   // 원문이 빈약해 건너뛴 글도 다시 읽지 않는다
const caption = out.result?.instagramCaption || '';
const hashtags = Array.isArray(out.result?.instagramHashtags) ? out.result.instagramHashtags.join(' ') : '';
return [{ json: { pageId: out.notionPageId || '', upload: $env.IG_AUTO_POST === '1', style: '""" + REELS_STYLE + r"""', caption: [caption, hashtags].filter(Boolean).join('\n\n'),
  article: { title: out.newsTitle || item.title, sourceUrl: out.sourceUrl || out.newsId || item.id || '', hnUrl: /ycombinator/.test(out.newsId || '') ? out.newsId : '', geekUrl: out.geekUrl || '', notionUrl: out.notionUrl, review: out.review?.status, writer: out.writer?.engine || 'gemini', caption, hashtags, imageUrl: out.imageUrl || '' } } }];""",
    on_error='continueErrorOutput'), 5, R)
# studio '지금 만들기' 버튼(2026-12-10 사용자 요청): 붙여 넣은 글(link)로, 주소가 없으면 오늘의 인기 AI 글로 매일 2시와 같은 길을 지금 한 번 돈다.
add({'name': '지금 수집 (웹훅)', 'type': 'n8n-nodes-base.webhook', 'typeVersion': 2, 'webhookId': nid('143-news-now'),
     'parameters': {'httpMethod': 'POST', 'path': '143-news-now', 'responseMode': 'onReceived', 'options': {}}}, 0, R, Y // 2)
add(iff('수집 암호 확인', "={{ $json.body.passcode === $env.DEMO_PASSCODE }}"), 1, R, Y // 2)
chain('지금 수집 (웹훅)', '수집 암호 확인', '무엇을 만들까')
for h in (3, 4, 5): link('예약 %d시' % h, '무엇을 만들까')
chain('매일 2시', '무엇을 만들까', 'Hacker News 글', '새 글 고르기', '글·이미지·Notion 저장', '기사 기록·릴스 입력')
# 카드뉴스(2026-12-08 사용자 결정: 같은 뉴스를 같은 인스타 계정에 여러 장 게시물로). 실패해도 릴스·로블록스는 계속.
add({'name': '카드뉴스 (Codex)', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueErrorOutput', 'parameters': {
    'method': 'POST', 'url': "={{ $env.WRITER_URL }}/cardnews/auto",
    'sendBody': True, 'contentType': 'raw', 'rawContentType': 'application/json',
    'body': "={{ JSON.stringify({ passcode: $env.DEMO_PASSCODE, pageId: $json.pageId, title: $json.article.title, publish: $json.upload, output: $('글·이미지·Notion 저장').first().json.result }) }}",
    'options': {'timeout': 2400000}}}, 6, R, -Y // 3)
link('기사 기록·릴스 입력', '카드뉴스 (Codex)')
# 카드뉴스를 먼저 만들고, 잘 만들어졌을 때만 릴스를 만든다(2026-12-09 사용자 결정): 릴스가 카드뉴스의 일상 예시·주석 용어를 따라 쓴다.
add(code('릴스 입력 (카드 뒤)', "return $('기사 기록·릴스 입력').all();   // 카드뉴스 응답 대신 기사·캡션 정보를 릴스로 넘긴다"), 7, R, -Y // 3)
link('카드뉴스 (Codex)', '릴스 입력 (카드 뒤)')

# ── 줄 2: studio 릴스 버튼 ────────────────────────────────────────────
R = 1
lane(R, '② studio 릴스 버튼 (7단계) — 누를 때만',
     "studio '🎬 릴스 만들기' → 이 웹훅(시연 암호 확인) → 줄 ③ 릴스로. '인스타에 바로 올리기'를 켰으면 결과를 Discord로.", 4, 6, col0=1)
add({'name': '릴스 버튼 (웹훅)', 'type': 'n8n-nodes-base.webhook', 'typeVersion': 2, 'webhookId': nid('143-reels-webhook'),
     'parameters': {'httpMethod': 'POST', 'path': '143-reels', 'responseMode': 'onReceived', 'options': {}}}, 1, R)
add(iff('시연 암호 확인', "={{ $json.body.passcode === $env.DEMO_PASSCODE && /^[0-9a-f-]{32,36}$/i.test($json.body.pageId || '') }}"), 2, R)
add(code('버튼 입력', "return [{ json: { pageId: $input.first().json.body.pageId, upload: $input.first().json.body.upload !== false, style: ['classic','cosmos'].includes($input.first().json.body.style) ? $input.first().json.body.style : '" + REELS_STYLE + "', caption: '' } }];"), 3, R)
chain('릴스 버튼 (웹훅)', '시연 암호 확인', '버튼 입력')
# 버튼으로 만들 때도 매일 자동과 같은 형식(2026-12-09 사용자 결정): Codex가 카드뉴스와 릴스 스토리보드를 한 번에 쓰고,
# 카드를 Notion에 먼저 올린 뒤(2026-12-10부터 인스타 카드뉴스도 바로 게시) 릴스는 그 스토리보드로 만든다. 카드가 실패해도 릴스는 예전처럼 따로 쓴다.
add({'name': '카드뉴스 (버튼)', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueRegularOutput', 'parameters': {
    'method': 'POST', 'url': "={{ $env.WRITER_URL }}/cardnews/auto",
    'sendBody': True, 'contentType': 'raw', 'rawContentType': 'application/json',
    'body': "={{ JSON.stringify({ passcode: $env.DEMO_PASSCODE, pageId: $json.pageId, publish: $json.upload }) }}",
    'options': {'timeout': 2400000}}}, 4, R, Y // 3)
add(code('버튼 → 릴스', "return $('버튼 입력').all();   // 카드뉴스 응답 대신 버튼 입력을 릴스로 넘긴다"), 5, R, Y // 3)
chain('버튼 입력', '카드뉴스 (버튼)', '버튼 → 릴스')

# ── 줄 3: [공용] 릴스 만들고 올리기 ───────────────────────────────────
R = 2
lane(R, '③ [공용] 릴스 만들고 올리기 (7단계) — ①·② 가 함께 씀',
     "입력 { pageId, caption?, upload } → 스킬 지침 → 스토리보드(사실 검사) → 3D 렌더 → Notion 첨부 → (upload면) 인스타 직접 게시 → 릴스 모음 기록 → 결과 카드. 실패하면 Notion Reels 열에 '실패'와 사유.", 10, 5, col0=5)
S = "$('릴스 시작').first().json"
add(code('릴스 시작', 'return $input.all();   // ①·② 어느 쪽에서 왔든 여기서부터 같은 길'), 5, R)
add(http('스킬 지침', 'GET', "={{ $env.RENDERER_URL }}/skill?style=" + "{{ %s.style || 'classic' }}" % S), 6, R)
# 대본도 Antigravity CLI가 쓴다(작성 서비스가 Apps Script에서 지시문을 받아 쓰고, 정리·사실 검사·Notion 저장은 Apps Script).
add({'name': '스토리보드', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueErrorOutput', 'parameters': {
    'method': 'POST', 'url': "={{ %s ? $env.WRITER_URL + '/storyboard' : $env.APPS_SCRIPT_URL }}" % WRITER,
    'sendBody': True, 'contentType': 'raw', 'rawContentType': 'text/plain;charset=utf-8',
    'body': "={{ %s ? JSON.stringify({ passcode: $env.DEMO_PASSCODE, pageId: %s.pageId, style: %s.style || 'classic', engine: %s, model: $env.WRITER_MODEL || '' }) : JSON.stringify({ action: 'storyboard', payload: { passcode: $env.DEMO_PASSCODE, pageId: %s.pageId, guide: $json.guide, style: %s.style || 'classic' } }) }}" % (WRITER, S, S, ENGINE, S, S),
    'options': {'timeout': 1800000, 'redirect': {'redirect': {'followRedirects': True}}}}}, 7, R)
add(http('렌더링', 'POST', '={{ $env.RENDERER_URL }}/render', timeout=1800000,
         body="={{ JSON.stringify({ storyboard: Object.assign({}, $json.storyboard, { style: %s.style || 'classic' }), name: 'reels_' + %s.pageId.replace(/-/g, '').slice(-12) }) }}" % (S, S)), 8, R)
add(apps('Notion 첨부', 'attachVideo', "{ pageId: %s.pageId, video: $json.video, fileName: 'reels.mp4', qa: $json.qa.summary }" % S), 9, R)
add(iff('올릴까?', '={{ %s.upload === true }}' % S), 10, R)
add(http('인스타 게시', 'POST', '={{ $env.RENDERER_URL }}/instagram/publish', timeout=900000,
         body="={{ JSON.stringify({ outDir: $('렌더링').first().json.outDir, fileName: $('렌더링').first().json.hqFileName || $('렌더링').first().json.fileName, caption: %s.caption || $('스토리보드').first().json.instagramCaption || '' }) }}" % S), 11, R, -Y // 4)
add(apps('릴스 모음 기록', 'recordReel', "{ pageId: %s.pageId, permalink: $json.permalink || '' }" % S, 60000, on_error='continueRegularOutput'), 12, R, -Y // 4)
add(code('릴스 결과', r"""let r = {}; try { r = $('인스타 게시').first().json; } catch (e) {}
const igError = r.error ? String(r.error.message || r.error).slice(0, 300) : '';   // 인스타만 실패: 영상은 Notion에 있으니 '실패'로 적지 않는다
return [{ json: { ok: true, uploaded: !!r.permalink, reelUrl: r.permalink || '', username: r.username || '', igError } }];"""), 13, R)
add(apps('릴스 실패 기록', 'reelsStatus', "{ pageId: %s.pageId, status: '실패', note: String(($json.error && ($json.error.message || $json.error)) || '알 수 없는 오류').slice(0, 500) }" % S, 60000, on_error='continueRegularOutput'), 11, R, Y // 3)
add(code('릴스 실패 결과', r"""let error = '알 수 없는 오류';
for (const n of ['인스타 게시', 'Notion 첨부', '렌더링', '스토리보드', '스킬 지침']) { try { const e = $(n).first().json.error; if (e) { error = e.message || String(e); break; } } catch (x) {} }
return [{ json: { ok: false, uploaded: false, reelUrl: '', error: error.slice(0, 500) } }];"""), 12, R, Y // 3)
add(code('결과 카드', r"""// 만들 때마다 Discord 리포트 1장: 제목 · 노션 페이지 · 인스타 카드뉴스 · 인스타 릴스 · 원문.
// ①(매일 2시·3시)에서 왔으면 기사 정보로, ②(studio 버튼)에서 왔으면 버튼 입력의 pageId로 만든다. 실패도 같은 카드에 이유를 적는다.
const r = $input.first().json || {};
const link = (label, url) => url ? '[' + label + '](' + url + ')' : '';
const daily = $('기사 기록·릴스 입력').isExecuted;
const cardNode = daily ? '카드뉴스 (Codex)' : '카드뉴스 (버튼)';
let cards = {};
try { cards = $(cardNode).first().json || {}; } catch (e) {}
const a = daily ? $('기사 기록·릴스 입력').first().json.article : {};
const pageId = daily ? '' : String($('버튼 입력').first().json.pageId || '').replace(/-/g, '');
const notionUrl = a.notionUrl || (pageId ? 'https://www.notion.so/' + pageId : '');
const cardText = cards.igError ? 'Notion 저장 ✅ · 인스타 게시 ⚠️ ' + cards.igError.slice(0, 200) : cards.permalink ? link('게시물 보기', cards.permalink) + ' (' + (cards.count || '?') + '장)'
  : cards.count ? 'Notion에만 저장 (' + cards.count + '장)' : cards.error ? '⚠️ ' + String(cards.error.message || cards.error).slice(0, 200) : '-';
const reelText = r.igError ? 'Notion 저장 ✅ · 인스타 게시 ⚠️ ' + r.igError : r.reelUrl ? link('게시물 보기', r.reelUrl) : r.ok === false ? '⚠️ ' + String(r.error || '실패').slice(0, 300) : 'Notion에만 저장';
const go = [link('노션 페이지', notionUrl), link('인스타 카드뉴스', cards.permalink), link('인스타 릴스', r.reelUrl), link('원문', a.sourceUrl), link('Hacker News', a.hnUrl), link('GeekNews 참고', a.geekUrl)].filter(Boolean).join(' · ') || '-';
const failed = r.ok === false || !!cards.error;
let saved = {}; try { saved = $('내 PC에 저장').first().json || {}; } catch (e) {}
return [{ json: { hook: 'news', image: a.imageUrl, embed: {
  author: { name: daily ? '📰 오늘의 AI 뉴스 콘텐츠 리포트' : '🎬 카드뉴스 + 릴스 리포트 (studio 버튼)' },
  title: String(a.title || cards.title || '(제목 없음)').slice(0, 250), url: notionUrl || undefined,
  description: daily ? [a.caption, a.hashtags].filter(Boolean).join('\n\n').slice(0, 1500) : undefined,
  color: failed ? 15158332 : 3447003,
  fields: [ ...(saved.dir ? [{ name: '💾 내 PC 폴더', value: saved.dir.slice(-200), inline: false }] : []), { name: '🎴 인스타 카드뉴스', value: cardText, inline: true }, { name: '🎬 인스타 릴스', value: reelText, inline: true },
            ...(daily ? [{ name: '채점', value: a.review || '-', inline: true }, { name: '작성', value: a.writer || '-', inline: true }] : []),
            { name: '바로 가기', value: go, inline: false } ],
  footer: { text: '""" + FOOTER + r""" · ' + (daily ? ($('지금 수집 (웹훅)').isExecuted ? 'studio 지금 만들기' : $('매일 2시').isExecuted ? '매일 2시' : '밤 예약') : 'studio 버튼') } } } }];"""), 14, R)
link('릴스 입력 (카드 뒤)', '릴스 시작'); link('버튼 → 릴스', '릴스 시작')
# 내 PC에 저장(2026-12-10 사용자 요청): 영상이 Notion에 붙은 뒤 카드뉴스·릴스·캡션을 study/인스타_올릴것/날짜_제목 폴더로. 실패해도 계속.
add({'name': '내 PC에 저장', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueRegularOutput', 'parameters': {
    'method': 'POST', 'url': "={{ $env.WRITER_URL }}/export",
    'sendBody': True, 'contentType': 'raw', 'rawContentType': 'application/json',
    'body': "={{ JSON.stringify({ passcode: $env.DEMO_PASSCODE, pageId: %s.pageId, hq: { outDir: $('렌더링').first().json.outDir, fileName: $('렌더링').first().json.hqFileName } }) }}" % S,
    'options': {'timeout': 600000}}}, 9, R, Y // 3)
chain('릴스 시작', '스킬 지침', '스토리보드', '렌더링', 'Notion 첨부', '내 PC에 저장', '올릴까?')
link('올릴까?', '인스타 게시', 0); link('올릴까?', '릴스 결과', 1)
chain('인스타 게시', '릴스 모음 기록', '릴스 결과', '결과 카드')
for n in ['스킬 지침', '스토리보드', '렌더링', 'Notion 첨부']: link(n, '릴스 실패 기록', 1)
link('인스타 게시', '릴스 결과', 1)   # 인스타 게시만 실패하면 Notion에는 '완료'로 두고 결과 카드에 이유만 적는다
chain('릴스 실패 기록', '릴스 실패 결과', '결과 카드')

# ── 줄 4: (비움) 로블록스 추천은 2026-12-09 사용자 결정으로 1-4-3에서 뺐다. 매일 로블록스 알림은 1-3-1 워크플로(로블록스 게임 추천 알림, 오전 9시 Discord)가 따로 한다.

# ── 줄 5: 매일 02:10 세미나 B 요약 ────────────────────────────────────
R = 4
lane(R, '⑤ [꺼짐] 세미나 B 뉴스 3줄 요약 (예전 Make 아침 7시를 옮김)',
     "GeekNews 최신 기사 1개 → Gemini 3줄 요약 → Cloudflare 썸네일 → 세미나 B Notion 표. ①과 이미지 한도가 겹치지 않게 10분 늦게.", 3, 2)
add({**schedule('매일 2시 10분', 2, 10), 'disabled': True}, 0, R)  # 2026-12-09 사용자 결정: 세미나 B 요약은 이제 필요 없어 꺼 둔다(다시 켜려면 이 줄의 disabled를 뺀다)
add(apps('요약·Notion 저장', 'seminarBNews', '{}', 300000), 1, R)
add(code('요약 카드', r"""const j = $input.first().json;
if (j.error) throw new Error(j.error);               // → 실패 카드
if (!j.saved) return [];                             // 새 기사 없음
return [{ json: { hook: 'news', image: j.imageUrl, embed: {
  author: { name: '🗞️ 세미나 B · 오늘의 뉴스 3줄 요약' }, title: String(j.title || '').slice(0, 250), url: j.notionUrl || undefined,
  description: String(j.summary || '').slice(0, 4000), color: 15105570,
  fields: [{ name: '바로 가기', value: [j.notionUrl && '[노션 요약](' + j.notionUrl + ')', j.sourceUrl && '[GeekNews 원문](' + j.sourceUrl + ')'].filter(Boolean).join(' · ') || '-', inline: false }],
  footer: { text: '""" + FOOTER + r""" · 매일 02:10 (세미나 B 요약)' } } } }];""", on_error='continueErrorOutput'), 2, R)
chain('매일 2시 10분', '요약·Notion 저장', '요약 카드')

# ── 줄 6: 실패 카드 ───────────────────────────────────────────────────
R = 5
lane(R, '⑥ 실패 알림', '각 단계의 오류 출력이 여기로 모인다 → Discord 뉴스 채널에 경고(멈춘 단계·오류·실행 기록). 다른 줄은 그대로 계속 돈다.', 2, 3)
add(code(FAIL, r"""let step = '-'; try { step = $prevNode.name; } catch (e) {}
const link = 'http://localhost:5678/workflow/' + $workflow.id + '/executions/' + $execution.id;
return $input.all().slice(0, 1).map(i => ({ json: { hook: 'news', embed: {
  author: { name: '⚠️ n8n 자동화 실패' }, title: step, color: 15158332,
  description: String((i.json.error && (i.json.error.message || i.json.error)) || '알 수 없는 오류').slice(0, 1500),
  fields: [{ name: '실행 기록', value: '[n8n에서 보기](' + link + ')', inline: true }], footer: { text: '""" + FOOTER + r"""' } } } }));"""), 1, R)
for n in ['Hacker News 글', '글·이미지·Notion 저장', '기사 기록·릴스 입력', '카드뉴스 (Codex)', '요약·Notion 저장', '요약 카드']: link(n, FAIL, 1)

# ── 줄 7: [공용] Discord 보내기 ───────────────────────────────────────
R = 6
lane(R, '⑦ [공용] Discord 보내기 — 모든 카드가 여기로',
     '입력 { hook: news|roblox, embed, image? } — 생성 이미지(data URL)는 공개 주소가 없어 파일로 첨부해 카드 안에 보여 준다. @멘션은 막는다.', 3, 1, col0=1)
add(code(SEND, r"""// 항목마다 Discord 요청 본문을 만든다. 생성 이미지는 파일로 첨부한다.
const out = [];
for (const item of $input.all()) {
  const { hook = 'news', embed = {}, image = '' } = item.json;
  const url = hook === 'roblox' ? ($env.DISCORD_WEBHOOK_ROBLOX || $env.DISCORD_WEBHOOK_URL) : ($env.DISCORD_WEBHOOK_NEWS || $env.DISCORD_WEBHOOK_URL);
  if (!url) continue;                                    // 웹후크를 안 정했으면 조용히 건너뛴다
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(image || '');
  if (!m) { out.push({ json: { url, hasFile: false, payload: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [embed] }) } }); continue; }
  const ext = m[1].split('/')[1].replace('jpeg', 'jpg');
  const card = { ...embed, image: { url: 'attachment://cover.' + ext } };
  const cover = await this.helpers.prepareBinaryData(Buffer.from(m[2], 'base64'), 'cover.' + ext, m[1]);
  out.push({ json: { url, hasFile: true, payload: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [card], attachments: [{ id: 0, filename: 'cover.' + ext }] }) }, binary: { cover } });
}
return out;"""), 1, R)
add(iff('이미지 첨부?', '={{ $json.hasFile }}'), 2, R)
add({'name': '보내기 (파일 첨부)', 'type': 'n8n-nodes-base.httpRequest', 'typeVersion': 4.2, 'onError': 'continueRegularOutput',
     'parameters': {'method': 'POST', 'url': '={{ $json.url }}', 'sendBody': True, 'contentType': 'multipart-form-data',
     'bodyParameters': {'parameters': [{'parameterType': 'formData', 'name': 'payload_json', 'value': '={{ $json.payload }}'},
                                       {'parameterType': 'formBinaryData', 'name': 'files[0]', 'inputDataFieldName': 'cover'}]},
     'options': {'timeout': 60000}}}, 3, R, -Y // 4)
add(http('보내기', 'POST', '={{ $json.url }}', body='={{ $json.payload }}', on_error='continueRegularOutput'), 3, R, Y // 4)
for n in ['결과 카드', '요약 카드', FAIL]: link(n, SEND)
link(SEND, '이미지 첨부?'); link('이미지 첨부?', '보내기 (파일 첨부)', 0); link('이미지 첨부?', '보내기', 1)

# ── 저장 ──────────────────────────────────────────────────────────────
names = [n['name'] for n in nodes]
assert len(names) == len(set(names)), names
for a, c in conn.items():
    assert a in names, a
    for outs in c['main']:
        for t in outs: assert t['node'] in names, t
wf = {'id': WF_ID, 'name': '1-4-3 전체 자동화', 'nodes': nodes + notes, 'connections': conn, 'active': False,
      'settings': {'executionOrder': 'v1', 'timezone': TZ}, 'pinData': {}, 'tags': []}
OUT.mkdir(parents=True, exist_ok=True)
for old in OUT.glob('*.json'):
    old.unlink()
(OUT / '1-4-3_전체_자동화.json').write_text(json.dumps(wf, ensure_ascii=False, indent=2), encoding='utf-8')
print('1 workflow,', len(nodes), 'nodes →', OUT)
