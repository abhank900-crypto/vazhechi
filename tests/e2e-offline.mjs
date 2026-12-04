// دودآزمایی نسخه‌ی تک‌فایل (file://) در Chromium با نمای موبایل.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const file = process.argv[2] || 'dist/vazhechi-play.html';
const out = process.argv[3] || '/tmp';
let failed = 0; const check = (n, ok) => { console.log(`${ok ? '✓' : '✗'} ${n}`); if (!ok) failed++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const url = 'file://' + process.cwd() + '/' + file;
await page.goto(url); await page.waitForSelector('#acc-name', { timeout: 10000 });
check('اولین صفحه: ثبت‌نام با نام و رمز', (await page.locator('#acc-pass').count()) === 1);
await page.screenshot({ path: `${out}/offline-register.png` });
await page.fill('#acc-name', 'علی'); await page.fill('#acc-pass', 'abc'); await page.fill('#acc-pass2', 'abc'); await page.click('#acc-go');
await page.waitForTimeout(300);
check('رمز کوتاه رد شد', (await page.locator('.hero').count()) === 0);
await page.fill('#acc-pass', 'pass-1234'); await page.fill('#acc-pass2', 'xxxxxx'); await page.click('#acc-go'); await page.waitForTimeout(300);
check('تکرار رمز نامطابق رد شد', (await page.locator('.hero').count()) === 0);
await page.fill('#acc-pass2', 'pass-1234'); await page.click('#acc-go'); await page.waitForSelector('.hero', { timeout: 10000 });
check('ثبت‌نام و ورود به بازی', true);
await page.screenshot({ path: `${out}/offline-home.png` });
await page.goto(url + '#/rewards'); await page.waitForSelector('.chcard');
check('دکمه‌ی دریافت تا باز کردن کانال غیرفعال', (await page.locator('[data-claim="mehdilands"][disabled]').count()) === 1);
await page.click('[data-open="mehdilands"]'); await page.waitForTimeout(300);
await page.click('[data-claim="mehdilands"]');
await page.waitForFunction(() => document.querySelector('[data-claim="mehdilands"]')?.textContent.includes('دریافت شد'));
check('دریافت سکه‌ی کانال', true);
await page.click('#daily'); await page.waitForTimeout(400);
const coins = async () => (await page.locator('.coin.live').first().innerText());
check('موجودی ۱۰۲۰ (۱۰۰۰ + ۲۰)', /۱٬۰۲۰|۱۰۲۰/.test(await coins()));
await page.reload(); await page.waitForSelector('.chcard');
check('پس از بارگذاری دوباره ذخیره مانده', /۱٬۰۲۰|۱۰۲۰/.test(await coins()) && (await page.locator('[data-claim="mehdilands"][disabled]').count()) === 1);
// ربات: هر ۱۰۰۰ مرحله را با موتور داخل صفحه حل می‌کند
const res = await page.evaluate(() => {
  const api = window.__VZ_DEMO; const call = (m, p, b) => api.handle(m, p, b ? JSON.stringify(b) : undefined, { Authorization: 'Bearer ' + localStorage.getItem('vazhechi.session') });
  let done = 0; const bad = [];
  for (let id = 1; id <= 1000; id++) {
    const stage = api.store.get(id);
    call('GET', `/api/stages/${id}`);
    if (stage.timeLimit) call('POST', `/api/stages/${id}/start`);
    let last;
    stage.parts.forEach((part, pi) => {
      if (part.type === 'letters') part.targets.forEach((w) => { last = call('POST', `/api/stages/${id}/answer`, { part: pi, word: w }).json; });
      if (part.type === 'crossword') part.entries.forEach((e, ei) => { last = call('POST', `/api/stages/${id}/answer`, { part: pi, entry: ei, word: e.answer }).json; });
      if (part.type === 'riddle') last = call('POST', `/api/stages/${id}/answer`, { part: pi, word: part.answers.at(-1) }).json;
    });
    if (last?.stage?.done) done++; else bad.push(id);
  }
  const claims = [1, 2, 3, 4, 5, 6, 7].map((l) => call('POST', `/api/lands/${l}/claim`).json.amount);
  return { done, bad, claims, me: call('GET', '/api/me').json.stats.completed };
});
check('ربات هر ۱۰۰۰ مرحله را حل کرد', res.done === 1000 && res.bad.length === 0 && res.me === 1000);
check('جایزه‌ی هفت سرزمین ۳۰۰ تا ۱۰۰۰', res.claims.join() === '300,400,500,600,700,800,1000');
await page.goto(url + '#/profile'); await page.waitForSelector('#logout'); await page.click('#logout');
await page.waitForTimeout(300); await page.getByText('خروج', { exact: true }).last().click().catch(() => {});
await page.waitForSelector('#acc-name');
await page.click('#tab-in'); await page.fill('#acc-name', 'علی'); await page.fill('#acc-pass', 'wrong-pass'); await page.click('#acc-go'); await page.waitForTimeout(400);
check('ورود با رمز غلط رد شد', (await page.locator('.hero').count()) === 0 && (await page.locator('#acc-name').count()) === 1);
await page.fill('#acc-pass', 'pass-1234'); await page.click('#acc-go'); await page.waitForSelector('.hero');
check('ورود با رمز درست؛ پیشرفت برگشت', true);
await page.goto(url + '#/stage/1'); await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/offline-stage.png` });
check('بدون خطای JS', errors.length === 0); if (errors.length) console.log(errors);
await browser.close(); process.exit(failed ? 1 : 0);
