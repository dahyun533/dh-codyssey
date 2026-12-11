// 웹 화면을 띄우고 요청을 Apps Script 웹 앱으로 넘기는 서버. API 키는 보관하지 않는다.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 8080;
const TARGET = process.env.APPS_SCRIPT_URL;
if (!TARGET) throw new Error('APPS_SCRIPT_URL 환경 변수를 설정하세요.');
const PAGE = fs.readFileSync(process.env.PAGE_PATH || path.join(__dirname, 'studio.html'));
// 구독 CLI 작성 서비스(내 PC에서 실행). Docker 안에서는 host.docker.internal로 닿는다. 꺼져 있으면 Gemini 기본만 쓴다.
const WRITER = process.env.WRITER_URL || 'http://host.docker.internal:8095';
// 릴스는 버튼을 눌렀을 때만 만든다: 내 n8n(1-3-1, 5678)의 '1-4-3 전체 자동화' 웹훅으로 넘긴다.
const REELS_WEBHOOK = process.env.N8N_REELS_WEBHOOK || 'http://host.docker.internal:5678/webhook/143-reels';
const NEWS_WEBHOOK = REELS_WEBHOOK.replace(/143-reels$/, '143-news-now');   // 매일 2시와 같은 흐름을 지금 한 번

async function proxyReels(req, res) {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { passcode, pageId, upload } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!/^[0-9a-f-]{32,36}$/i.test(String(pageId || ''))) return send(res, 400, { error: 'Notion 페이지 ID가 올바르지 않습니다.' });
    const upstream = await fetch(REELS_WEBHOOK, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode, pageId, upload: upload !== false }), signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok) throw new Error(`n8n 응답 HTTP ${upstream.status} (워크플로가 켜져 있는지 확인하세요)`);
    send(res, 200, { started: true });
  } catch (error) {
    send(res, 502, { error: `릴스 제작을 시작하지 못했습니다: ${error.message}` });
  }
}

async function proxyNews(req, res) {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { passcode, link } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!passcode) return send(res, 400, { error: '시연 암호를 입력하세요.' });
    const upstream = await fetch(NEWS_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode, link: String(link || '').slice(0, 1000) }), signal: AbortSignal.timeout(15000) });
    if (!upstream.ok) throw new Error(`n8n 응답 HTTP ${upstream.status} (워크플로가 켜져 있는지 확인하세요)`);
    send(res, 200, { started: true });
  } catch (error) {
    send(res, 502, { error: `만들기를 시작하지 못했습니다: ${error.message}` });
  }
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function proxyWriter(req, res) {
  try {
    const write = req.url !== '/writer/engines'; // 글쓰기·뉴스 요청은 POST
    if (write && req.method !== 'POST') return send(res, 405, { error: 'POST만 받습니다.' });
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const target = new URL(WRITER + req.url.replace('/writer', ''));
    const body = write ? Buffer.concat(chunks) : null;
    const result = await new Promise((resolve, reject) => {
      const upstream = http.request(target, {
        method: write ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {},
        timeout: req.url === '/writer/write' ? 1800000 : write ? 60000 : 5000,
      }, r => {
        const out = [];
        r.on('data', c => out.push(c));
        r.on('end', () => resolve({ status: r.statusCode || 502, text: Buffer.concat(out).toString('utf8') }));
      });
      upstream.on('timeout', () => upstream.destroy(new Error('작성 서비스 응답 시간 초과')));
      upstream.on('error', reject);
      if (body) upstream.write(body);
      upstream.end();
    });
    send(res, result.status, JSON.parse(result.text));
  } catch (error) {
    send(res, 502, { error: `작성 서비스에 연결하지 못했습니다: ${error.message}` });
  }
}

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') return send(res, 200, PAGE, 'text/html; charset=utf-8');
  if (req.url === '/writer/engines' || req.url === '/writer/write' || ['list', 'check', 'queue'].some(x => req.url === '/writer/news/' + x)) return proxyWriter(req, res);
  if (req.method === 'POST' && req.url === '/reels/make') return proxyReels(req, res);
  if (req.method === 'POST' && req.url === '/news/run') return proxyNews(req, res);
  if (req.method !== 'POST' || req.url !== '/api') return send(res, 404, { error: '없는 주소입니다.' });
  if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { error: 'JSON만 받습니다.' });
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 20000) return send(res, 413, { error: '입력이 너무 깁니다.' });
      chunks.push(chunk);
    }
    const upstream = await fetch(TARGET, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: Buffer.concat(chunks), signal: AbortSignal.timeout(180000),
    });
    const text = await upstream.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`Apps Script 응답을 읽지 못했습니다 (HTTP ${upstream.status}). 웹 앱 배포를 확인하세요.`); }
    send(res, 200, data);
  } catch (error) {
    send(res, 502, { error: error.message });
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
