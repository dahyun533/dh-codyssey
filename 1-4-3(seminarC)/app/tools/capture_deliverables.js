// 제출용 캡처: 최종 studio.html에서 같은 주제를 전문적/친근 톤으로 실제 생성하고 화면과 결과(JSON)를 저장한다.
// 렌더러 컨테이너(Chromium 포함) 안에서 실행:
//   docker cp app/tools/capture_deliverables.js sns-content-143-renderer-1:/app/capture_deliverables.js
//   docker exec -e DEMO_PASSCODE=... sns-content-143-renderer-1 node /app/capture_deliverables.js
// 결과: 컨테이너 /out/deliver/*.png, *.json
const { chromium } = require('playwright');
const fs = require('node:fs');
const OUT = '/out/deliver';
fs.mkdirSync(OUT, { recursive: true });
const TOPIC = 'AI 답변을 그대로 믿기 전에 확인할 3가지';
const INFO = '확인할 것: 1) 답에 나온 출처 원문을 직접 열어 읽기 2) 날짜와 적용 조건이 지금도 맞는지 확인하기 3) 다른 독립 자료와 내용 대조하기. 이미지: 책상 위 노트북과 돋보기, 체크리스트(상표·글자 없이).';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  for (const tone of ['professional', 'friendly']) {
    await page.goto('http://studio:8080/', { waitUntil: 'networkidle' });
    await page.fill('#category', 'AI 활용');
    await page.fill('#topic', TOPIC);
    await page.fill('#audience', '과제에 AI를 쓰는 대학생');
    await page.fill('#info', INFO);
    await page.fill('#passcode', process.env.DEMO_PASSCODE);
    await page.check(`input[name="tone"][value="${tone}"]`);
    if (tone === 'professional') await page.screenshot({ path: `${OUT}/studio_1_입력화면.png`, fullPage: true });
    const responded = page.waitForResponse(r => r.url().endsWith('/api') && r.request().method() === 'POST' && (r.request().postData() || '').includes('"generate"'), { timeout: 300000 });
    await page.click('#go');
    // 진행 단계 화면(첫 단계 ✓ + 둘째 단계 진행 중). 생성이 일찍 끝나면 건너뛴다.
    if (tone === 'professional') { await page.waitForTimeout(41500); await page.locator('#progress').screenshot({ path: `${OUT}/studio_2_진행단계.png`, timeout: 3000 }).catch(() => console.log('progress capture skipped')); }
    const res = await responded;
    const data = await res.json();
    fs.writeFileSync(`${OUT}/result_${tone}.json`, JSON.stringify(data));
    if (data.error) { console.log(tone, 'ERROR', data.error); continue; }
    await page.waitForSelector('#result:not([hidden])', { timeout: 60000 });
    await page.waitForTimeout(2500);
    await page.locator('#result').screenshot({ path: `${OUT}/studio_3_결과_${tone === 'professional' ? '전문적' : '친근'}.png` });
    console.log(tone, 'ok', data.notionUrl ? 'notion saved' : 'no notion', data.review?.status || '');
  }
  await browser.close();
})().catch(error => { console.error(error.message); process.exit(1); });
