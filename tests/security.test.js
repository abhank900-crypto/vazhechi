// آزمایش‌های امنیتی (۸ مورد الزامی + موارد تکمیلی). هر آزمایش واقعاً به سرور در حال اجرا درخواست می‌زند.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { startTestServer, pid } from './helpers.js';

const SECRET = 'S3CRET-session-value-for-tests-0123456789';
const BOT = '123456:BOT-TOKEN-should-never-leak-ABCDEFGHIJ';
const env = { SESSION_SECRET: SECRET, EITAA_BOT_TOKEN: BOT };
const adminToken = async (t) => (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
const give = (t, adm, id, delta) => t.call('POST', `/api/admin/users/${id}/coins`, { token: adm, body: { delta, reason: 'test', requestId: pid() } });

test('S1 دسترسی به داده‌ی حساب کاربر دیگر', async () => {
  const t = await startTestServer(env);
  const a = await t.login('alice'); const b = await t.login('bob');
  const adm = await adminToken(t);
  await give(t, adm, 'dev_alice', 500);
  // هیچ مسیر کاربری شناسه‌ی کاربر را از ورودی نمی‌پذیرد؛ فقط توکن تعیین‌کننده است
  const meB = await t.call('GET', '/api/me', { token: b });
  assert.equal(meB.user.id, 'dev_bob'); assert.equal(meB.user.coins, 0);
  for (const p of ['/api/users/dev_alice', '/api/me/dev_alice', '/api/wallet/dev_alice', '/api/admin/users/dev_alice']) {
    const r = await t.call('GET', p, { token: b });
    assert.ok([401, 404].includes(r.status), `${p} → ${r.status}`);
    assert.equal(JSON.stringify(r).includes('alice'), false);
  }
  assert.equal((await t.call('GET', '/api/wallet?userId=dev_alice', { token: b })).coins, 0); // پارامتر نادیده گرفته می‌شود
  assert.equal((await t.call('GET', '/api/me', { token: a })).user.coins, 500);
  // توکن دستکاری‌شده و بدون توکن
  const forged = a.slice(0, -3) + (a.endsWith('AAA') ? 'BBB' : 'AAA');
  assert.equal((await t.call('GET', '/api/me', { token: forged })).status, 401);
  assert.equal((await t.call('GET', '/api/me')).status, 401);
  assert.equal((await t.call('GET', '/api/me', { token: 'dev_alice' })).status, 401); // شناسه‌ی خالی احراز هویت نیست
  await t.close();
});

test('S2 افزایش غیرمجاز سکه', async () => {
  const t = await startTestServer(env);
  const a = await t.login('carl');
  const tries = [
    ['POST', '/api/me', { coins: 9999 }], ['POST', '/api/me/name', { name: 'x', coins: 9999 }],
    ['POST', '/api/wallet', { delta: 9999 }], ['POST', '/api/rewards/daily', { amount: 9999, coins: 9999 }],
    ['POST', '/api/stages/1/answer', { coins: 9999, reward: 9999 }], ['POST', '/api/client-error', { coins: 9999 }],
  ];
  for (const [m, p, body] of tries) await t.call(m, p, { token: a, body });
  const coins = (await t.call('GET', '/api/me', { token: a })).user.coins;
  assert.equal(coins, 20); // فقط جایزه‌ی روزانه‌ی ۲۰ سکه‌ای (مقدار از بدنه خوانده نمی‌شود)
  // مسیر مدیر با توکن کاربر و با توکن کاربر جعلی
  assert.equal((await give(t, a, 'dev_carl', 1000)).status, 401);
  // توکن نشست کاربر نباید به‌عنوان توکن مدیر پذیرفته شود
  assert.equal((await t.call('GET', '/api/admin/stats', { token: a })).status, 401);
  // دفتر مالی در سطح پایگاه داده قابل ویرایش/حذف نیست
  const db = t.app.db;
  assert.throws(() => db.prepare('UPDATE ledger SET delta = 99999').run(), /append-only/);
  assert.throws(() => db.prepare('DELETE FROM ledger').run(), /append-only/);
  await adminToken(t); // ورود مدیر یک رکورد حسابرسی می‌سازد
  assert.throws(() => db.prepare('UPDATE admin_audit SET action = 1').run(), /append-only/);
  assert.throws(() => db.prepare('UPDATE users SET coins = -5').run());
  const sum = db.prepare('SELECT SUM(delta) s FROM ledger WHERE user_id = ?').get('dev_carl').s;
  assert.equal(sum, coins); // موجودی = مجموع دفتر
  await t.close();
});

test('S3 دریافت دوباره‌ی جایزه', async () => {
  const t = await startTestServer(env);
  const a = await t.login('dina');
  await t.call('POST', '/api/rewards/channel/mehdilands/open', { token: a });
  const r = await Promise.all(Array.from({ length: 12 }, () => t.call('POST', '/api/rewards/channel/mehdilands/claim', { token: a })));
  assert.equal(r.filter((x) => x.amount === 1000).length, 1);
  assert.equal((await t.call('POST', '/api/rewards/channel/mehdilands/claim', { token: a })).amount || 0, 0); // ۲۰۰ یا ۴۲۹، هرگز پرداخت دوباره
  await new Promise((r) => setTimeout(r, 10500)); // پنجره‌ی سرعت‌گیر مالی تمام شود
  const d = await Promise.all(Array.from({ length: 6 }, () => t.call('POST', '/api/rewards/daily', { token: a })));
  assert.equal(d.filter((x) => x.amount === 20).length, 1);
  await new Promise((r) => setTimeout(r, 10500));
  // خروج و ورود دوباره، یا حذف حساب و ساخت دوباره، راه گرفتن دوباره‌ی جایزه نیست
  assert.equal((await t.call('POST', '/api/me/delete', { token: a, body: { confirm: true } })).status, 200);
  const a2 = await t.login('dina');
  assert.equal((await t.call('POST', '/api/rewards/channel/mehdilands/claim', { token: a2 })).amount, 0);
  assert.equal((await t.call('POST', '/api/rewards/daily', { token: a2 })).amount, 0);
  assert.equal((await t.call('GET', '/api/me', { token: a2 })).user.coins, 0);
  await t.close();
});

test('S4 ورود به پنل مدیر با حساب عادی', async () => {
  const t = await startTestServer(env);
  const a = await t.login('erfan');
  for (const [m, p] of [['GET', '/api/admin/stats'], ['GET', '/api/admin/users'], ['GET', '/api/admin/audit'], ['GET', '/api/admin/backup'], ['GET', '/api/admin/channels'], ['PUT', '/api/admin/settings'], ['DELETE', '/api/admin/users/dev_erfan'], ['PUT', '/api/admin/stages/1']]) {
    assert.equal((await t.call(m, p, { token: a, body: {} })).status, 401, `${m} ${p}`);
    assert.equal((await t.call(m, p, { body: {} })).status, 401, `${m} ${p} (بدون توکن)`);
  }
  assert.equal((await t.call('POST', '/api/admin/login', { body: { password: 'wrong' } })).status, 401);
  assert.equal((await t.call('POST', '/api/admin/login', { token: a, body: { password: '' } })).status === 200, false);
  // ورود آزمایشی با شناسه‌ی مدیر فقط در حالت توسعه؛ در production بسته است
  const p = await startTestServer({ ...env, NODE_ENV: 'production' });
  assert.equal((await p.call('POST', '/api/auth/dev', { body: { id: 'boss', name: 'x' } })).status >= 400, true);
  await p.close();
  // سرعت‌گیر ورود مدیر (حدس رمز)
  const codes = []; for (let i = 0; i < 8; i++) codes.push((await t.call('POST', '/api/admin/login', { body: { password: 'g' + i } })).status);
  assert.ok(codes.includes(429));
  await t.close();
});

test('S5 تغییر شناسه‌ی کاربر در درخواست API (IDOR)', async () => {
  const t = await startTestServer(env);
  const a = await t.login('fara'); const b = await t.login('gita');
  const adm = await adminToken(t);
  await give(t, adm, 'dev_fara', 500);
  // شناسه در بدنه/کوئری/هدر نادیده گرفته می‌شود
  await t.call('POST', '/api/rewards/channel/mithaqdigital/open', { token: b });
  await t.call('POST', '/api/rewards/channel/mithaqdigital/claim', { token: b, body: { userId: 'dev_fara', user_id: 'dev_fara' } });
  const res = await fetch(t.base + '/api/rewards/daily?userId=dev_fara', { method: 'POST', headers: { Authorization: `Bearer ${b}`, 'X-User-Id': 'dev_fara', 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'dev_fara' }) });
  assert.equal(res.status, 200);
  const fara = await t.call('GET', '/api/me', { token: a });
  assert.equal(fara.user.coins, 500); // دست‌نخورده
  const gita = await t.call('GET', '/api/me', { token: b });
  assert.equal(gita.user.coins, 1020); // ۱۰۰۰ + ۲۰ برای خودش
  // پیشرفت مرحله‌ی کاربر دیگر
  await t.call('POST', '/api/stages/1/start', { token: a });
  const sb = await t.call('GET', '/api/stages/1', { token: b });
  assert.equal(JSON.stringify(sb).includes('dev_fara'), false);
  // توکن کاربر دیگر را نمی‌توان با تغییر payload ساخت
  const [payload, sig] = a.split('.');
  const evil = Buffer.from(Buffer.from(payload, 'base64url').toString().replace('dev_fara', 'dev_gita')).toString('base64url') + '.' + sig;
  assert.equal((await t.call('GET', '/api/me', { token: evil })).status, 401);
  await t.close();
});

test('S6 دسترسی مستقیم به داده‌ی پایگاه داده و فایل‌های سرور', async () => {
  const t = await startTestServer(env);
  const paths = ['/data/vazhechi.db', '/data/vazhechi.db-wal', '/vazhechi.db', '/data/stages/stages-001-050.json', '/server/config.js', '/server/db.js', '/package.json', '/.env', '/.git/config', '/tests/security.test.js', '/tools/content.mjs', '/..%2fserver%2fconfig.js', '/%2e%2e/server/config.js', '/public/../server/config.js', '/admin/../../etc/passwd', '/api/../server/db.js', '/node_modules/', '/docs/DEPLOY.md', '/%00'];
  for (const p of paths) {
    const r = await fetch(t.base + p);
    const body = await r.text();
    assert.ok(r.status === 404 || r.status === 400 || body.startsWith('<!doctype html') || body.startsWith('<!DOCTYPE'), `${p} → ${r.status}`);
    assert.equal(body.includes('SELECT') || body.includes(SECRET) || body.includes('"answers"') || body.includes('SQLite format'), false, p);
  }
  // مسیرهای ناشناخته‌ی API هیچ نشانی از ساختار داخلی نمی‌دهند
  const e = await t.call('GET', '/api/db');
  assert.equal(e.status, 404);
  // خطای داخلی: بدنه‌ی عمومی، بدون stack/مسیر فایل
  const raw = await (await fetch(t.base + '/api/stages/x%00y', { headers: { Authorization: 'Bearer ' + await t.login('hami') } })).text();
  assert.equal(/\/home\/|node:|at .*\(|\.js:\d+/.test(raw), false);
  await t.close();
});

test('S7 دست‌کاری درخواست خرید راهنما', async () => {
  const t = await startTestServer(env);
  const a = await t.login('ida'); const b = await t.login('jalal'); const c = await t.login('kamal'); const d = await t.login('lotf');
  const adm = await adminToken(t);
  await give(t, adm, 'dev_ida', 100);
  const coins = async (tok) => (await t.call('GET', '/api/me', { token: tok })).user.coins;
  const buy = (tok, body) => t.call('POST', '/api/shop/buy', { token: tok, body });
  // قیمت از سمت کاربر پذیرفته نمی‌شود
  const r1 = await buy(a, { kind: 'letter', purchaseId: pid(), confirm: true, price: 1, amount: 1, qty: 1 });
  assert.equal(r1.status, 200); assert.equal(await coins(a), 70);
  // تعداد منفی / اعشاری / نوع ناشناخته / بدون تأیید
  for (const body of [{ kind: 'letter', purchaseId: pid(), confirm: true, qty: -5 }, { kind: 'free', purchaseId: pid(), confirm: true }, { kind: '__proto__', purchaseId: pid(), confirm: true }, { kind: 'letter', purchaseId: pid() }, { kind: 'letter', confirm: true }, { kind: 'letter', purchaseId: 'short', confirm: true }, { kind: 'letter', purchaseId: { $ne: 1 }, confirm: true }]) {
    const before = await coins(a); const r = await buy(a, body);
    if (r.status === 200) assert.equal(before - await coins(a) >= 30, true, JSON.stringify(body)); // اگر پذیرفته شد، باید قیمت کامل کسر شود
  }
  // تکرار همان purchaseId: فقط یک‌بار
  await give(t, adm, 'dev_kamal', 100);
  const id = pid(); const before = await coins(c);
  const rs = await Promise.all([1, 2, 3, 4].map(() => buy(c, { kind: 'letter', purchaseId: id, confirm: true })));
  assert.equal(rs.filter((x) => x.status === 200 && !x.replay).length <= 1, true);
  assert.equal(before - await coins(c), 30);
  // شناسه‌ی خرید کاربر دیگر
  const hid = pid(); await give(t, adm, 'dev_jalal', 100);
  assert.equal((await buy(c, { kind: 'letter', purchaseId: hid, confirm: true })).status, 200);
  const jb = await coins(b); const rb = await buy(b, { kind: 'letter', purchaseId: hid, confirm: true });
  assert.notEqual(rb.status, 200); assert.equal(await coins(b), jb);
  // راهنمای داخل مرحله با شناسه‌ی خرید تکراری، راهنمای رایگان نمی‌دهد
  await give(t, adm, 'dev_lotf', 100);
  await t.call('POST', '/api/stages/1/start', { token: d });
  const sid = pid(); const c0 = await coins(d);
  const h1 = await t.call('POST', '/api/stages/1/hint', { token: d, body: { kind: 'riddle_hint', purchaseId: sid, confirm: true } });
  const c1 = await coins(d);
  const h2 = await t.call('POST', '/api/stages/1/hint', { token: d, body: { kind: 'riddle_hint', purchaseId: sid, confirm: true } });
  assert.equal(await coins(d) <= c1, true);
  if (h1.status === 200) assert.equal(c0 - c1, 25);
  assert.equal(h2.status === 200 && c1 === await coins(d) && !h2.replay, false); // یا خطا، یا بازپخش بدون کسر دوباره
  // موجودی منفی هرگز
  assert.ok(t.app.db.prepare('SELECT MIN(coins) m FROM users').get().m >= 0);
  await t.close();
});

function walk(dir) { return readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; }); }

test('S8 جست‌وجوی کلید و رمز در فایل‌های عمومی و پاسخ‌ها', async () => {
  const t = await startTestServer(env);
  const secrets = [SECRET, BOT, 'admin-pass-123', 'BOT-TOKEN'];
  const patterns = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /AKIA[0-9A-Z]{16}/, /AIza[0-9A-Za-z_-]{35}/, /sk-[A-Za-z0-9]{32,}/, /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/, /(?:password|secret|token)\s*[:=]\s*['"][^'"]{8,}['"]/i];
  for (const f of walk('public').filter((p) => ['.js', '.html', '.css', '.json', '.webmanifest', '.svg'].includes(extname(p)))) {
    const text = readFileSync(f, 'utf8');
    for (const s of secrets) assert.equal(text.includes(s), false, `${f} حاوی رمز`);
    for (const re of patterns) assert.equal(re.test(text), false, `${f} الگوی ${re}`);
    assert.equal(/"answers"\s*:/.test(text), false, `${f} حاوی پاسخ مرحله`);
  }
  // هر چیزی که سرور واقعاً سرو می‌کند
  const tok = await t.login('kian'); const adm = await adminToken(t);
  const bodies = [];
  for (const p of ['/', '/index.html', '/admin/', '/admin/admin.js', '/js/app.js', '/js/api.js', '/sw.js', '/manifest.webmanifest']) bodies.push(await (await fetch(t.base + p)).text());
  for (const p of ['/api/config', '/api/health', '/api/me', '/api/rewards', '/api/shop', '/api/lands', '/api/stages/1', '/api/lands/1/stages']) { const r = await fetch(t.base + p, { headers: { Authorization: `Bearer ${tok}` } }); bodies.push(await r.text()); }
  const adminResp = await fetch(t.base + '/api/admin/stats', { headers: { Authorization: `Bearer ${adm}` } }); bodies.push(await adminResp.text());
  for (const b of bodies) for (const s of secrets) assert.equal(b.includes(s), false, 'درز رمز');
  // پاسخ مرحله هرگز در پاسخ API نیست
  const stage = JSON.parse(bodies[bodies.length - 2 - 0 - 1] ?? '{}');
  const stored = t.app.db.prepare('SELECT data FROM stages LIMIT 1').get();
  const real = stored ? JSON.parse(stored.data) : null;
  const apiStage = await (await fetch(t.base + '/api/stages/1', { headers: { Authorization: `Bearer ${tok}` } })).text();
  if (real) for (const part of real.parts) for (const a of (part.answers || [])) assert.equal(apiStage.includes(`"${a}"`), false, 'پاسخ در خروجی مرحله');
  void stage;
  // هدرها
  const h = await fetch(t.base + '/');
  assert.ok(h.headers.get('content-security-policy')?.includes("script-src 'self'"));
  assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
  // خطای کاربر: توکن و رشته‌های بلند در گزارش خطا پاک می‌شوند
  await t.call('POST', '/api/client-error', { token: tok, body: { message: `boom Bearer ${tok} hash=abcdef123 ${'Z'.repeat(50)}`, detail: SECRET + SECRET } });
  const log = JSON.stringify(t.app.db.prepare('SELECT * FROM error_log').all());
  assert.equal(log.includes(tok), false); assert.equal(log.includes('Z'.repeat(40)), false);
  await t.close();
});

// ───── تکمیلی ─────
test('X1 حذف حساب: داده‌ی شخصی پاک، دفتر بدون نام، رویداد حسابرسی ثبت می‌شود', async () => {
  const t = await startTestServer(env);
  const a = await t.login('lila', 'لیلا');
  await t.call('POST', '/api/rewards/daily', { token: a });
  assert.equal((await t.call('POST', '/api/me/delete', { token: a, body: {} })).status, 400); // بدون تأیید
  assert.equal((await t.call('POST', '/api/me/delete', { token: a, body: { confirm: true } })).status, 200);
  assert.equal((await t.call('GET', '/api/me', { token: a })).status, 401);
  const u = t.app.db.prepare('SELECT * FROM users WHERE id = ?').get('dev_lila');
  assert.equal(u.name.includes('لیلا'), false); assert.equal(u.coins, 0);
  assert.equal(t.app.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action = 'delete_account'").get().n, 1);
  assert.equal(JSON.stringify(t.app.db.prepare('SELECT * FROM ledger').all()).includes('لیلا'), false);
  // حذف توسط مدیر نیز ثبت می‌شود
  await t.login('mani'); const adm = await adminToken(t);
  assert.equal((await t.call('DELETE', '/api/admin/users/dev_mani', { token: adm })).status, 200);
  assert.equal(t.app.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action = 'delete_account'").get().n, 2);
  await t.close();
});

test('X2 حسابرسی مدیر: ورود، تغییر سکه و ویرایش کانال ثبت می‌شود', async () => {
  const t = await startTestServer(env);
  await t.login('nima'); const adm = await adminToken(t);
  await give(t, adm, 'dev_nima', 40);
  await t.call('PUT', '/api/admin/channels/mehdilands', { token: adm, body: { name: 'مهدی لند', url: 'https://eitaa.com/Mehdilands', reward: 100, active: true } });
  const actions = (await t.call('GET', '/api/admin/audit', { token: adm })).items.map((x) => x.action);
  for (const a of ['login', 'edit_channel']) assert.ok(actions.includes(a), a);
  assert.ok(actions.some((a) => /coin|adjust/.test(a)));
  // تکرار requestId مدیر دوباره سکه نمی‌دهد
  const rid = pid(); await t.call('POST', '/api/admin/users/dev_nima/coins', { token: adm, body: { delta: 10, reason: 'اصلاح آزمایشی', requestId: rid } });
  await t.call('POST', '/api/admin/users/dev_nima/coins', { token: adm, body: { delta: 10, reason: 'اصلاح آزمایشی', requestId: rid } });
  assert.equal(t.app.db.prepare('SELECT coins FROM users WHERE id = ?').get('dev_nima').coins, 50);
  await t.close();
});

test('X3 اعتبارسنجی ورودی: نام نمایشی پاک‌سازی می‌شود و بدنه‌ی بزرگ رد می‌شود', async () => {
  const t = await startTestServer(env);
  const a = await t.login('omid', '<img src=x onerror=alert(1)>‮\u0000نام');
  const me = await t.call('GET', '/api/me', { token: a });
  assert.equal(/[\u0000‮]/.test(me.user.name), false);
  assert.ok(me.user.name.length <= 40);
  assert.equal((await t.call('POST', '/api/channel', { token: a, body: {} })).status, 404);
  const sqli = await t.call('POST', '/api/rewards/channel/' + encodeURIComponent("x' OR '1'='1") + '/claim', { token: a });
  assert.equal(sqli.status, 404);
  // مسیر مدیر: آدرس غیر Eitaa رد می‌شود
  const adm = await adminToken(t);
  for (const url of ['javascript:alert(1)', 'http://evil.com/x', 'https://eitaa.com.evil.com/x', 'https://evil.com/eitaa.com/x']) {
    assert.equal((await t.call('PUT', '/api/admin/channels/mehdilands', { token: adm, body: { name: 'ab', url, reward: 1 } })).status, 400, url);
  }
  const big = await fetch(t.base + '/api/me/name', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a}` }, body: JSON.stringify({ name: 'x'.repeat(300000) }) }).then((r) => r.status, () => 'connection-closed');
  assert.ok(big === 413 || big === 'connection-closed', String(big)); // سرور بدنه‌ی بیش از ۲۰۰ کیلوبایت را نمی‌پذیرد
  await t.close();
});
