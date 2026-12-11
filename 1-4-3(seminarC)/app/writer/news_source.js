// 뉴스 원문 찾기(토큰 0): GeekNews 제목·소개글의 영어 이름과 숫자로 Hacker News 공식 검색·GitHub 공개 검색에서 원문 주소를 찾고,
// 글을 내려받아 같은 뉴스인지 코드로 맞춰 본다. GeekNews 글 페이지는 프로그램 접근을 막으므로(403) 열지 않는다.
const UA = { 'User-Agent': 'news-source-reader/1.0' };
const MIN_TEXT = 2500;   // 원문이 이보다 짧으면 쓸 사실이 모자란다
const MAX_TEXT = 14000;  // AI에 보내는 원문 길이(영어 약 3,500토큰)
const STOP = /^(AI|Show|Ask|HN|GN|the|an?|of|in|for|and|CEO|API|to|by|with|on)$/i;
const SKIP_HOST = /(^|\.)(x|twitter|youtube|facebook|instagram|linkedin|reddit)\.com$|(^|\.)(youtu\.be|hada\.io)$|^localhost$|^[\d.]+$|^\[|\.local$/i;

const names = text => [...new Set((String(text).match(/[A-Za-z][A-Za-z0-9.+-]*[A-Za-z0-9]/g) || []).filter(x => !STOP.test(x)))];
// 확인용 낱말: 이름 + 두 자리 이상 숫자(연도 빼고)
const proofs = n => [...new Set([...names(`${n.title} ${n.summary}`), ...(`${n.title} ${n.summary}`.match(/\d[\d,.]*\d/g) || []).filter(x => !/^(19|20)\d\d$/.test(x))])].map(x => x.toLowerCase());

async function get(url, type = 'text') {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000), redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  if (type === 'json') return r.json();
  if (!/text\/|html|xml|json/.test(r.headers.get('content-type') || 'text/')) throw new Error('글이 아닌 파일');
  return (await r.text()).slice(0, 3000000);
}
function plain(html) {
  const body = (html.match(/<article[\s\S]*<\/article>/i) || html.match(/<main[\s\S]*<\/main>/i) || [html])[0];
  return body.replace(/<(script|style|nav|footer|header|noscript|svg|form|aside)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|li|h\d|div|tr|blockquote)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&(#39|rsquo|lsquo|#8217);/g, "'").replace(/&(quot|ldquo|rdquo);/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#?\w+;/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}
async function pageText(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol) || SKIP_HOST.test(u.hostname) || (/\.pdf$/i.test(u.pathname) && !/(^|\.)arxiv\.org$/.test(u.hostname))) throw new Error('읽지 않는 주소');
  const ax = /(^|\.)arxiv\.org$/.test(u.hostname) && u.pathname.match(/^\/(?:abs|pdf|html)\/([\w.\/-]+?)(?:\.pdf)?$/); // 논문: 본문 전체(html)를 먼저, 없으면 초록
  if (ax) return get(`https://arxiv.org/html/${ax[1]}`).then(plain).catch(async () => plain(await get(`https://arxiv.org/abs/${ax[1]}`)));
  const gh = u.hostname === 'github.com' && u.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/?$/);
  if (gh) return get(`https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/HEAD/README.md`).then(t => t.replace(/<[^>]+>/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').trim());
  return plain(await get(url));
}
async function searchHN(news) {
  const a = names(news.title); const q = [...a, ...names(news.summary).filter(x => !a.includes(x))].slice(0, 8).join(' ');
  if (!q) return [];
  const since = Math.floor(Date.now() / 1000) - 7 * 86400;
  const r = await get(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&optionalWords=${encodeURIComponent(q)}&tags=story&hitsPerPage=5&numericFilters=created_at_i>${since}`, 'json');
  return (r.hits || []).map(h => h.url).filter(Boolean);
}
async function searchGitHub(news) { // '이름 - 설명' 꼴의 도구 소개 글만
  const m = news.title.replace(/^(Show|Ask) (GN|HN):\s*/i, '').match(/^([A-Za-z][\w.+-]{1,30})\s+[-–—:]\s/); if (!m) return [];
  const extra = names(news.summary).filter(x => x.toLowerCase() !== m[1].toLowerCase()).slice(0, 1);
  const out = [];
  for (const q of [[m[1], ...extra].join(' '), m[1]]) {
    const r = await get(`https://api.github.com/search/repositories?q=${encodeURIComponent(q + ' in:name,description,readme')}&per_page=4`, 'json').catch(() => ({}));
    out.push(...(r.items || []).filter(x => x.name.toLowerCase().includes(m[1].toLowerCase())).map(x => x.html_url));
  }
  return out;
}
// 결과: { url, text, score } 또는 null
async function findSource(news) {
  const want = proofs(news); if (want.length < 3) return null; // 맞춰 볼 이름·숫자가 없으면 같은 뉴스인지 알 수 없다
  const urls = [...new Set([...(await searchHN(news).catch(() => [])), ...(await searchGitHub(news).catch(() => []))])].slice(0, 8);
  let best = null;
  for (const url of urls) {
    try {
      const text = await pageText(url); const low = `${text} ${url}`.toLowerCase();
      const hit = want.filter(w => low.includes(w)).length; const score = hit / want.length;
      if (text.length >= MIN_TEXT && hit >= 3 && score >= 0.75 && (!best || score > best.score)) best = { url, text: text.slice(0, MAX_TEXT), score };
    } catch { /* 막혔거나 못 읽는 글은 넘어간다 */ }
  }
  return best;
}
module.exports = { findSource, get, plain, pageText, proofs };
