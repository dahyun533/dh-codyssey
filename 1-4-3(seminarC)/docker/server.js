// 웹 화면을 띄우고 요청을 Apps Script 웹 앱으로 넘기는 서버. API 키는 보관하지 않는다.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 8080;
const TARGET = process.env.APPS_SCRIPT_URL;
if (!TARGET) throw new Error('APPS_SCRIPT_URL 환경 변수를 설정하세요.');
const PAGE = fs.readFileSync(process.env.PAGE_PATH || path.join(__dirname, '..', 'studio(v.코랩 후).html'));

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/') return send(res, 200, PAGE, 'text/html; charset=utf-8');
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
