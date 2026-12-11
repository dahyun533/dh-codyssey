// 5단계 비교 실험: zero / static / dynamic × 공통 팩트 시트 5종 × 반복 N회. 저장하지 않고 채점만 모은다.
//   node app/tools/run_experiment.js [반복 수]  → 5단계_퓨샷-상업성/실험결과.json
// 테스트 소재는 퓨샷 예시 소재(문구점·홈카페·프린트점·엑셀·난방비·빵집·중고거래)와 겹치지 않게 골랐다(데이터 누수 방지).
const fs = require('node:fs');
const path = require('node:path');
const { appsScript } = require('../writer/writer');

const SHEETS = [
  { id: 'info', category: '생활 정보', topic: '여름철 에어컨 전기요금 아끼는 4가지 방법', audience: '처음 혼자 사는 20대', info: '' },
  { id: 'promo', category: '동네 가게', topic: '동네 헬스장 첫 달 반값 이벤트 소개', audience: '운동을 미뤄 온 직장인', info: '헬스장 이름: 바른몸 피트니스(가상). 12월 한 달 첫 달 이용료 50% 할인, 1:1 체형 상담 1회 포함. 자사 홍보 글이다.' },
  { id: 'experience', category: '일상 에세이', topic: '한 달 동안 매일 아침 10분 산책해 본 기록', audience: '아침이 힘든 대학생', info: '' },
  { id: 'trend', category: 'AI 활용 가이드', topic: 'AI 요약 도구로 강의 노트 정리하는 3단계', audience: '시험 준비하는 대학생', info: '' },
  { id: 'curation', category: '게임 콘텐츠', topic: '친구와 함께 하기 좋은 협동 퍼즐 게임 고르는 기준 3가지', audience: '주말에 같이 놀 게임을 찾는 10대', info: '' },
];
const MODES = ['zero', 'static', 'dynamic'];

(async () => {
  const repeats = Number(process.argv[2]) || 1;
  const jobs = [];
  for (let r = 0; r < repeats; r++) for (const sheet of SHEETS) for (const mode of MODES) jobs.push({ r, sheet, mode });
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { r, sheet, mode } = jobs[next++];
      try {
        const out = await appsScript('experiment', { mode, sheet });
        const rec = out.recognition || [];
        results.push({
          sheet: sheet.id, mode, repeat: r, examples: out.examples, seconds: out.seconds, pass: out.review.pass,
          facts_ok: out.review.facts_ok, disclosure_ok: out.review.disclosure_ok, copied: out.review.copied,
          average: out.review.average, scores: out.review.scores, ai_isms: out.review.ai_isms.length,
          recognition: rec.length ? rec.filter(x => x.truth === x.guess).length / rec.length : null, guesses: rec, metrics: out.metrics,
        });
        console.log(sheet.id, mode, out.review.average, out.review.pass);
      } catch (error) {
        results.push({ sheet: sheet.id, mode, repeat: r, error: error.message });
        console.log(sheet.id, mode, 'ERR', error.message);
      }
    }
  };
  await worker(); // 무료 등급 분당 한도(429)를 피하려고 하나씩
  const summary = MODES.map(mode => {
    const rows = results.filter(x => x.mode === mode && !x.error);
    const avg = key => { const v = rows.map(x => x[key]).filter(x => typeof x === 'number'); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 100) / 100 : null; };
    return { mode, runs: rows.length, errors: results.filter(x => x.mode === mode && x.error).length, pass: rows.filter(x => x.pass).length,
      average: avg('average'), aiIsms: avg('ai_isms'), recognition: avg('recognition'), seconds: avg('seconds') };
  });
  const file = path.join(__dirname, '..', '..', '5단계_퓨샷-상업성', '실험결과.json');
  fs.writeFileSync(file, JSON.stringify({ date: new Date().toISOString().slice(0, 10), repeats, sheets: SHEETS, summary, results }, null, 2));
  console.log(JSON.stringify(summary));
})();
