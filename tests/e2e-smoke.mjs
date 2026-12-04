// دودآزمایی مرورگری: node tests/e2e-smoke.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const base = process.argv[2] || 'http://localhost:3111';
const out = process.argv[3] || '/tmp';
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, locale: 'fa-IR', timezoneId: 'Asia/Tehran', hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const uid = 'e2e' + Math.floor(Math.random() * 1e6);

await page.goto(base);
await page.waitForSelector('#acc-name');
await shot('01-login');
await page.fill('#acc-name', uid); await page.fill('#acc-pass', 'pass-1234'); await page.fill('#acc-pass2', 'pass-1234'); await page.click('#acc-go');

await page.waitForSelector('.hero');
await shot('02-home');
await page.click('#daily');
await page.waitForSelector('#daily[disabled]');
console.log('daily claimed ok');

// مرحله ۱ با کشیدن حروف روی چرخ
await page.click('#cont');
await page.waitForSelector('.wheel');
await page.waitForSelector('.chapter');
await shot('03a-story');
await page.click('[data-act="go"]');
await page.waitForSelector('.sheet', { state: 'detached' });
await shot('03-stage1');
const tiles = await page.$$eval('.tile', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
const find = (ch, used) => tiles.findIndex((t, i) => t.t === ch && !used.includes(i));
async function drag(word) {
  const used = [];
  for (const ch of word) used.push(find(ch, used));
  await page.mouse.move(tiles[used[0]].x, tiles[used[0]].y);
  await page.mouse.down();
  for (const i of used.slice(1)) await page.mouse.move(tiles[i].x, tiles[i].y, { steps: 6 });
  await page.mouse.up();
}
for (const w of ['یار', 'یاد', 'دریا']) { await drag(w); await page.waitForTimeout(500); }
await page.waitForSelector('.sheet');
await shot('04-stage1-done');
console.log('sheet text:', (await page.textContent('.sheet')).replace(/\s+/g, ' ').slice(0, 120));
await page.click('[data-act="back"]');
await page.waitForSelector('.stage-grid');
await shot('05-land');
for (const tab of ['rewards', 'shop', 'wallet', 'profile', 'map']) {
  await page.click(`.nav [data-tab="${tab}"]`);
  await page.waitForTimeout(500);
  await shot('06-' + tab);
}
// افقی نبودن اسکرول
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
console.log('horizontal overflow:', overflow);
console.log('errors:', JSON.stringify(errors));
await browser.close();
