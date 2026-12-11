// PDF용 화면 캡처. 렌더러 컨테이너(Chromium 포함) 안에서 실행한다(내 PC에 브라우저를 따로 받지 않기 위해).
//   docker cp app/tools/capture_screens.js sns-content-143-renderer-1:/app/capture.js
//   docker exec -e N8N_EMAIL=... -e N8N_PASSWORD=... sns-content-143-renderer-1 node /app/capture.js
// 결과: 컨테이너 /out/capture/*.png
const { chromium } = require('playwright');
const fs = require('node:fs');
const OUT = '/out/capture';
fs.mkdirSync(OUT, { recursive: true });
const FLOWS = { c5146221c2ae5d: 'n8n_1_AI뉴스', '7428803430ae50': 'n8n_2_로블록스', '7cff529477425e': 'n8n_3_릴스' };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const shot = async (name, opts = {}) => { await page.screenshot({ path: `${OUT}/${name}.png`, ...opts }); console.log(name); };

  await page.goto('http://studio:8080/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await shot('studio_입력화면', { fullPage: true });
  await page.click('#tabNews'); await page.waitForTimeout(4000);
  await shot('studio_뉴스탭');
  await page.click('#tabRoblox'); await page.waitForTimeout(300);
  await page.selectOption('#engine', 'claude').catch(() => {});
  await page.waitForTimeout(300);
  await page.locator('form').screenshot({ path: `${OUT}/studio_엔진선택.png` });

  await page.goto('http://n8n:5678/signin', { waitUntil: 'networkidle' });
  await page.fill('input[type=email], input[name=emailOrLdapLoginId], input[name=email]', process.env.N8N_EMAIL);
  await page.fill('input[type=password]', process.env.N8N_PASSWORD);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  await page.goto('http://n8n:5678/home/workflows', { waitUntil: 'networkidle' }); await page.waitForTimeout(2500);
  await shot('n8n_워크플로목록');
  for (const [id, name] of Object.entries(FLOWS)) {
    await page.goto(`http://n8n:5678/workflow/${id}`, { waitUntil: 'networkidle' }); await page.waitForTimeout(3500);
    // n8n의 'Production Checklist' 안내 창을 숨긴다(설정은 바꾸지 않음)
    await page.evaluate(() => { for (const el of document.querySelectorAll('div')) { if (el.firstElementChild && /^Production Checklist/.test(el.innerText || '') && el.getBoundingClientRect().width < 500) { el.style.display = 'none'; break; } } });
    await page.waitForTimeout(300);
    await page.keyboard.press('Shift+1'); await page.waitForTimeout(800);
    await shot(name);
  }
  await page.goto('http://n8n:5678/home/executions', { waitUntil: 'networkidle' }); await page.waitForTimeout(2500);
  await shot('n8n_실행기록');
  await browser.close();
})().catch(error => { console.error(error.message); process.exit(1); });
