// دودآزمایی مرورگری ۲: جدول (کیبورد فارسی)، چیستان با راهنما و پنل مدیریت.
// پیش‌نیاز: سرور روی base با ADMIN_PASSWORD=admin-pass-123 و DATA_DIR=dbDir در حال اجرا باشد.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { userIdFor } from '../server/accounts.js';
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require('/opt/npm-tools/node_modules/playwright'); } })();
const base = process.argv[2] || 'http://localhost:3111';
const dbDir = process.argv[3] || '/tmp/vz-run';
const out = process.argv[4] || '/tmp';
const stages = JSON.parse(readFileSync(new URL('../data/stages/stages-001-050.json', import.meta.url)));
const errors = [];
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? '✓' : '✗'} ${name}`); if (!ok) failed++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, locale: 'fa-IR', isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const uid = 'flow' + Math.floor(Math.random() * 1e6);
await page.goto(base);
await page.fill('#acc-name', uid); await page.fill('#acc-pass', 'pass-1234'); await page.fill('#acc-pass2', 'pass-1234'); await page.click('#acc-go');

await page.waitForSelector('.hero');

// کاربر را تا مرحله‌ی ۵ پیش می‌بریم (مثل بازیکنی که قبلاً آن‌ها را حل کرده) و ۲۰۰ سکه می‌دهیم.
const db = new DatabaseSync(`${dbDir}/vazhechi.sqlite`);
db.exec('PRAGMA busy_timeout = 5000');
for (let i = 1; i <= 5; i++) db.prepare("INSERT OR IGNORE INTO progress(user_id, stage_id, state, started_at, completed_at) VALUES (?, ?, '{}', 1, 1)").run(userIdFor(uid), i);
const adminTok = (await (await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-pass-123' }) })).json()).token;
const adj = await fetch(`${base}/api/admin/users/${userIdFor(uid)}/coins`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok }, body: JSON.stringify({ delta: 200, reason: 'آزمون خودکار', requestId: 'req-' + uid + '-aaaa' }) });
check('admin coin adjust', adj.ok);

// ── جدول: مرحله ۶ ──
await page.evaluate(() => { location.hash = '#/stage/6'; });
await page.waitForSelector('#xw');
await page.screenshot({ path: `${out}/e2e-crossword.png` });
check('no horizontal overflow on 360px crossword screen', !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)));
check('keyboard fits the screen', await page.evaluate(() => { const r = document.querySelector('#kbd').getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; }));
check('grid fits the screen', await page.evaluate(() => { const r = document.querySelector('#xw').getBoundingClientRect(); return r.left >= -1 && r.right <= window.innerWidth + 1; }));
const cw = stages.find((s) => s.id === 6).parts[0];
// یک کلمه را با «آشکار کردن کلمه» می‌گیریم (۵۰ سکه) و بقیه را با کیبورد فارسی تایپ می‌کنیم.
await page.click('[data-hint="reveal_word"]');
await page.waitForSelector('.sheet [data-act="ok"]');
await page.click('.sheet [data-act="ok"]');
await page.waitForTimeout(600);
const coinsAfterHint = Number((await page.textContent('.coin')).replace(/[^\d۰-۹]/g, '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
check(`hint deducted 50 coins (balance ${coinsAfterHint})`, coinsAfterHint === 150);
const letters = (w) => Array.from(w.normalize('NFKC'));
for (let pass = 0; pass < cw.entries.length; pass++) {
  const unsolved = await page.$$eval('#clues button:not(.done)', (els) => els.map((e) => Number(e.dataset.e)));
  if (!unsolved.length) break;
  const e = unsolved[0];
  await page.click(`#clues [data-e="${e}"]`);
  const ans = letters(cw.entries[e].answer);
  const texts = await page.$$eval('#xw .xc.sel', (els) => els.map((x) => x.textContent.replace(/[۰-۹]/g, '').trim()));
  for (let i = 0; i < ans.length; i++) {
    if (texts[i]) continue; // این خانه از پیش معلوم است (تقاطع/راهنما)
    await page.click(`#kbd [data-k="${ans[i]}"]`);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(500);
  if (await page.$('.sheet [data-act="next"]')) break;
}
await page.waitForSelector('.sheet [data-act="next"]', { timeout: 8000 }).catch(() => {});
check('crossword stage completes', !!(await page.$('.sheet [data-act="next"]')));
await page.screenshot({ path: `${out}/e2e-crossword-done.png` });

// ── چیستان با راهنما: مرحله ۸ (پیش‌نیاز: ۱ تا ۷ کامل) ──
for (let i = 6; i <= 7; i++) db.prepare("INSERT OR IGNORE INTO progress(user_id, stage_id, state, started_at, completed_at) VALUES (?, ?, '{}', 1, 1)").run(userIdFor(uid), i);
await page.click('.sheet [data-act="back"]');
await page.evaluate(() => { location.hash = '#/stage/8'; });
await page.waitForSelector('#ans');
await page.fill('#ans', 'هندوانه');
await page.click('#send');
await page.waitForSelector('.toast.err');
check('wrong riddle answer rejected', true);
await page.click('[data-hint="riddle_hint"]');
await page.waitForSelector('.sheet [data-act="ok"]');
await page.click('.sheet [data-act="ok"]');
await page.waitForSelector('.hintbox');
check('riddle hint displayed', !!(await page.$('.hintbox')));
await page.fill('#ans', ' «دستکش»! ');
await page.click('#send');
await page.waitForSelector('.sheet [data-act="next"]');
const sheetText = await page.textContent('.sheet');
check('no-hint bonus NOT given after buying hint', !sheetText.includes('حل بدون راهنما'));
await page.screenshot({ path: `${out}/e2e-riddle-done.png` });
await page.click('.sheet [data-act="back"]');

// ── کیف پول: تراکنش‌ها ثبت شده‌اند ──
await page.evaluate(() => { location.hash = '#/wallet'; });
await page.waitForSelector('.tx');
const txText = await page.textContent('#txs');
check('wallet lists hint spend + stage rewards', txText.includes('استفاده از راهنما') && txText.includes('پاداش مرحله'));
await page.screenshot({ path: `${out}/e2e-wallet.png` });

// ── پنل مدیریت (مرورگر) ──
const apage = await ctx.newPage();
await apage.setViewportSize({ width: 1100, height: 800 });
apage.on('pageerror', (e) => errors.push('admin pageerror: ' + e.message));
apage.on('console', (m) => { if (m.type() === 'error' && !/401|403/.test(m.text())) errors.push('admin console: ' + m.text()); });
await apage.goto(base + '/admin');
await apage.waitForSelector('#pw');
await apage.fill('#pw', 'wrong'); await apage.click('#go');
await apage.waitForSelector('.toast.err');
check('admin wrong password rejected', !!(await apage.$('#pw')));
await apage.fill('#pw', 'admin-pass-123'); await apage.click('#go');
await apage.waitForSelector('.stat');
await apage.screenshot({ path: `${out}/e2e-admin-dash.png` });
for (const t of ['users', 'channels', 'stages', 'settings', 'missions', 'logs', 'backup']) {
  await apage.click(`[data-t="${t}"]`);
  await apage.waitForTimeout(400);
  const bad = await apage.$('#view .err');
  check(`admin tab ${t} renders`, !bad);
}
await apage.click('[data-t="users"]');
await apage.fill('#q', uid); await apage.click('#s');
await apage.waitForSelector('[data-u]');
await apage.click('[data-u]');
await apage.waitForSelector('#adj');
await apage.fill('#delta', '5'); await apage.fill('#reason', 'تست رابط'); await apage.click('#adj');
await apage.waitForSelector('.toast.ok');
check('admin UI coin adjust works', true);
await apage.screenshot({ path: `${out}/e2e-admin-users.png` });

// یک کاربر عادی نباید به ادمین دسترسی پیدا کند (حتی با توکن نشست خودش)
const userTok = await page.evaluate(() => localStorage.getItem('vazhechi.session'));
const r = await fetch(base + '/api/admin/stats', { headers: { Authorization: 'Bearer ' + userTok } });
check('normal user token rejected by admin API', r.status === 401);

console.log('console/page errors:', JSON.stringify(errors));
if (errors.length) failed++;
await browser.close();
console.log(failed ? `FAILED: ${failed}` : 'ALL E2E CHECKS PASSED');
process.exit(failed ? 1 : 0);
