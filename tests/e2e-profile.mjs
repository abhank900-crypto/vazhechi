// عکس پروفایل (آماده و گالری) و صفحه‌ی برترین‌ها + عکس‌های صفحه برای بازبینی ظاهر.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const target = process.argv[2]; const out = process.argv[3] || '/tmp';
let failed = 0; const check = (n, ok) => { console.log(`${ok ? '✓' : '✗'} ${n}`); if (!ok) failed++; };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const reg = async (name) => {
  await page.goto(target); await page.waitForSelector('#acc-name');
  await page.fill('#acc-name', name); await page.fill('#acc-pass', 'pass-1234'); await page.fill('#acc-pass2', 'pass-1234'); await page.click('#acc-go'); await page.waitForSelector('.hero');
};
const base = target.split('#')[0];
await reg('نگار' + Math.floor(Math.random() * 1e5));
await page.screenshot({ path: `${out}/light-home.png` });
// پروفایل → عکس آماده
await page.goto(base + '#/profile'); await page.waitForSelector('#change-av');
await page.screenshot({ path: `${out}/light-profile.png` });
await page.click('#change-av'); await page.waitForSelector('.av-pick');
check('۱۶ عکس آماده', (await page.locator('.av-pick').count()) === 16);
await page.screenshot({ path: `${out}/light-avatar-sheet.png` });
await page.click('[data-preset="4"]'); await page.waitForFunction(() => document.querySelector('.hero .av.emo')?.textContent.trim() === '🐯', null, { timeout: 5000 }).catch(() => {});
check('عکس آماده انتخاب و ذخیره شد', (await page.locator('.hero .av.emo').first().innerText()).trim() === '🐯');
// عکس از گالری: یک PNG ساختگی ۳۰۰×۲۰۰ که کلاینت به JPEG مربعی کوچک می‌کند
await page.click('#change-av2'); await page.waitForSelector('#av-file', { state: 'attached' });
const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 300, 200); gr.addColorStop(0, '#f43'); gr.addColorStop(1, '#36f'); g.fillStyle = gr; g.fillRect(0, 0, 300, 200); g.fillStyle = '#fff'; g.fillRect(100, 60, 100, 80); return c.toDataURL('image/png').split(',')[1]; });
writeFileSync(`${out}/gallery.png`, Buffer.from(png, 'base64'));
await page.setInputFiles('#av-file', `${out}/gallery.png`); await page.waitForTimeout(900);
const src = await page.locator('.hero .av img').first().getAttribute('src');
check('عکس گالری ذخیره و نمایش داده شد', !!src && /^(\/avatar\/[0-9a-f]{24}\.jpg|data:image\/jpeg)/.test(src));
const dim = await page.locator('.hero .av img').first().evaluate((i) => new Promise((r) => { if (i.complete) r([i.naturalWidth, i.naturalHeight]); else i.onload = () => r([i.naturalWidth, i.naturalHeight]); }));
check('عکس مربع ۲۰۰×۲۰۰ است', dim[0] === 200 && dim[1] === 200);
// فایل غیرعکس
await page.click('#change-av2'); await page.waitForSelector('#av-file', { state: 'attached' });
writeFileSync(`${out}/fake.png`, 'not an image');
await page.setInputFiles('#av-file', `${out}/fake.png`); await page.waitForTimeout(600);
check('فایل غیرعکس رد شد (پیام خطا)', (await page.locator('.toast.err').count()) >= 1);
await page.keyboard.press('Escape');
// برترین‌ها
await page.goto(base + '#/top'); await page.waitForSelector('.lb');
check('کارت خودم در جدول با عکس', (await page.locator('.lb.me .av img').count()) === 1);
await page.screenshot({ path: `${out}/light-top.png` });
await page.click('[data-by="stages"]'); await page.waitForTimeout(700);
check('تب بیشترین مرحله', (await page.locator('[data-by="stages"][aria-selected="true"]').count()) === 1);
check('نوار ناوبری ۷ تب', (await page.locator('.nav [data-tab]').count()) === 7);
// صفحه‌های دیگر برای بازبینی ظاهر
for (const [h, f] of [['#/rewards', 'rewards'], ['#/map', 'map'], ['#/shop', 'shop'], ['#/wallet', 'wallet'], ['#/stage/1', 'stage1']]) {
  await page.goto(base + h); await page.waitForTimeout(700);
  const go = page.locator('[data-act="go"]'); if (await go.count()) { await go.first().click(); await page.waitForTimeout(400); }
  await page.screenshot({ path: `${out}/light-${f}.png` });
}
const ov = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
check('بدون سرریز افقی', !ov);
check('بدون خطای JS', errors.length === 0); if (errors.length) console.log(errors);
await browser.close(); process.exit(failed ? 1 : 0);
