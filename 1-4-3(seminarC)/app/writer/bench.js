// 세 구독 CLI를 같은 실제 프롬프트(퓨샷 포함)로 한 번씩 돌려 토큰·시간·채점을 잰다. 저장(publish)은 하지 않는다.
//   node app/writer/bench.js            → benchmark.json (화면의 엔진 선택 옆에 표시)
//   node app/writer/bench.js claude     → 한 엔진만
const fs = require('node:fs');
const { RUNNERS, ENGINES, appsScript, BENCH_FILE } = require('./writer');

const REQUEST = {
  answers: { 주제: '자취생 전기요금 줄이는 5가지 방법', '대상 독자': '처음 혼자 사는 20대', '참고 정보': '' },
  category: '생활 정보', mode: 'dynamic',
};

(async () => {
  const only = process.argv[2];
  const prompt = await appsScript('prompt', REQUEST);
  const results = [];
  for (const engine of Object.keys(RUNNERS)) {
    if (only && engine !== only) continue;
    const model = ENGINES[engine].model;
    const started = Date.now();
    try {
      const written = await RUNNERS[engine](prompt.prompt, prompt.schema, model);
      const seconds = (Date.now() - started) / 1000;
      const checked = await appsScript('review', { ...REQUEST, output: written.output });
      results.push({
        engine, model, seconds: Math.round(seconds), input: written.tokens.input, output: written.tokens.output,
        total: written.tokens.input + written.tokens.output, pass: checked.pass, average: checked.review.average,
        issues: checked.issues.slice(0, 4),
      });
    } catch (error) {
      results.push({ engine, model, error: error.message.slice(0, 300) });
    }
    console.log(JSON.stringify(results[results.length - 1]));
  }
  const previous = (() => { try { return JSON.parse(fs.readFileSync(BENCH_FILE, 'utf8')); } catch { return { results: [] }; } })();
  const merged = Object.keys(RUNNERS).map(e => results.find(r => r.engine === e) || previous.results.find(r => r.engine === e)).filter(Boolean);
  fs.writeFileSync(BENCH_FILE, JSON.stringify({ date: new Date().toISOString().slice(0, 10), topic: REQUEST.answers.주제, promptChars: prompt.prompt.length, results: merged }, null, 2));
})().catch(error => { console.error(error.message); process.exit(1); });
