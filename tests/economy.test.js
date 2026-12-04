import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, pid } from './helpers.js';
import { tehranDay, msUntilTehranMidnight } from '../server/db.js';
import { signInitData, verifyInitData } from '../server/auth.js';

// پاسخ‌های درست را از فایل مرحله می‌خوانیم (آزمایش از بیرون، مثل بازیکنی که حل می‌کند).
const answersOf = (app, id) => app.store.get(id);

async function solveLetters(t, token, stageId, partIdx = 0) {
  const part = answersOf(t.app, stageId).parts[partIdx];
  let last;
  for (const w of part.targets) last = await t.call('POST', `/api/stages/${stageId}/answer`, { token, body: { part: partIdx, word: w } });
  return last;
}

test('ثبت‌نام/ورود آزمایشی و پروفایل', async () => {
  const t = await startTestServer();
  const token = await t.login('alice', 'آلیس');
  const me = await t.call('GET', '/api/me', { token });
  assert.equal(me.user.coins, 0);
  assert.equal(me.user.level, 1);
  assert.equal(me.user.title, 'تازه‌کار');
  assert.equal(me.continueStage, 1);
  assert.equal((await t.call('GET', '/api/me')).status, 401);
  assert.equal((await t.call('GET', '/api/me', { token: token + 'x' })).status, 401);
  await t.close();
});

test('ورود آزمایشی در production خاموش است', async () => {
  const t = await startTestServer({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40) });
  const r = await t.call('POST', '/api/auth/dev', { body: { id: 'hacker' } });
  assert.equal(r.status, 403);
  await t.close();
});

test('جایزه‌ی روزانه: دقیقاً ۲۰ سکه و فقط یک‌بار در روز (حتی با کلیک‌های هم‌زمان)', async () => {
  const t = await startTestServer();
  const token = await t.login('bob');
  const results = await Promise.all(Array.from({ length: 6 }, () => t.call('POST', '/api/rewards/daily', { token })));
  const granted = results.filter((r) => r.status === 200 && r.already === false);
  assert.equal(granted.length, 1);
  assert.equal(granted[0].amount, 20);
  const me = await t.call('GET', '/api/me', { token });
  assert.equal(me.user.coins, 20);
  assert.equal(me.daily.claimed, true);
  const again = await t.call('POST', '/api/rewards/daily', { token });
  assert.equal(again.already, true);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 20);
  await t.close();
});

test('مرز روز بر مبنای Asia/Tehran است', () => {
  // ۲۰:۳۰ UTC = ۰۰:۰۰ تهران (UTC+3:30)
  assert.equal(tehranDay(Date.UTC(2026, 10, 29, 20, 29, 59)), '2026-11-29');
  assert.equal(tehranDay(Date.UTC(2026, 10, 29, 20, 30, 0)), '2026-11-30');
  const ms = msUntilTehranMidnight(Date.UTC(2026, 10, 29, 20, 0, 0));
  assert.ok(Math.abs(ms - 30 * 60 * 1000) <= 1000);
});

test('مرحله: پاداش اصلی فقط یک‌بار؛ تکرار مرحله پاداش ندارد', async () => {
  const t = await startTestServer();
  const token = await t.login('carol');
  const r1 = await solveLetters(t, token, 1);
  assert.equal(r1.stage.done, true);
  assert.equal(r1.reward.firstTime, true);
  assert.equal(r1.reward.coins, 20 + 10); // معمولی + بدون راهنما
  const coins1 = (await t.call('GET', '/api/me', { token })).user.coins;
  assert.equal(coins1, 30);
  // بازی دوباره‌ی همان مرحله
  await t.call('POST', '/api/stages/1/restart', { token });
  const r2 = await solveLetters(t, token, 1);
  assert.ok(!r2.reward || r2.reward.firstTime === false);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, coins1);
  await t.close();
});

test('قفل مراحل: مرحله‌ی بعد پیش از تکمیل قبلی باز نمی‌شود', async () => {
  const t = await startTestServer();
  const token = await t.login('dave');
  assert.equal((await t.call('GET', '/api/stages/2', { token })).status, 403);
  assert.equal((await t.call('POST', '/api/stages/5/answer', { token, body: { word: 'ابر' } })).status, 403);
  await solveLetters(t, token, 1);
  assert.equal((await t.call('GET', '/api/stages/2', { token })).status, 200);
  await t.close();
});

test('پاسخ‌های درست در نمای مرحله لو نمی‌رود', async () => {
  const t = await startTestServer();
  const token = await t.login('eve');
  const v = await t.call('GET', '/api/stages/3', { token }); // چیستان
  const raw = JSON.stringify(v);
  assert.ok(!raw.includes('پیاز'), 'پاسخ چیستان نباید در نما باشد');
  const g = await t.call('GET', '/api/stages/1', { token });
  assert.ok(g.stage.parts[0].targets.every((x) => x.word === null));
  await t.close();
});

test('پاسخ چیستان: نرمال‌سازی و پاسخ‌های جایگزین', async () => {
  const t = await startTestServer();
  const token = await t.login('frank');
  for (const id of [1, 2]) await solveLetters(t, token, id);
  const ok = await t.call('POST', '/api/stages/3/answer', { token, body: { part: 0, word: '  پیاز! ' } });
  assert.equal(ok.result, 'correct');
  assert.equal(ok.stage.done, true);
  await t.close();
});

test('پاسخ غلط پاداش نمی‌دهد و سکه را عوض نمی‌کند', async () => {
  const t = await startTestServer();
  const token = await t.login('gina');
  for (const id of [1, 2]) await solveLetters(t, token, id);
  const before = (await t.call('GET', '/api/me', { token })).user.coins;
  const r = await t.call('POST', '/api/stages/3/answer', { token, body: { part: 0, word: 'هندوانه' } });
  assert.equal(r.result, 'wrong');
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, before);
  await t.close();
});

test('کلمه‌ی اضافه: ۲ سکه و فقط یک‌بار برای هر کلمه', async () => {
  const t = await startTestServer();
  const token = await t.login('hank');
  const bonus = answersOf(t.app, 1).parts[0].bonus;
  if (!bonus.length) return; // مرحله‌ای بدون کلمه‌ی اضافه
  const w = bonus[0];
  const a = await t.call('POST', '/api/stages/1/answer', { token, body: { part: 0, word: w } });
  assert.equal(a.result, 'bonus');
  assert.equal(a.gained.coins, 2);
  const b = await t.call('POST', '/api/stages/1/answer', { token, body: { part: 0, word: w } });
  assert.equal(b.result, 'dup');
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 2);
  await t.close();
});

test('کلمه‌ی ساخته‌شده از حروف ناموجود/تکراری پذیرفته نمی‌شود', async () => {
  const t = await startTestServer();
  const token = await t.login('ivy');
  const r = await t.call('POST', '/api/stages/1/answer', { token, body: { part: 0, word: 'دریادریا' } });
  assert.equal(r.result, 'invalid');
  await t.close();
});

test('خرید راهنما: بدون تأیید رد می‌شود، موجودی ناکافی عملیات را انجام نمی‌دهد', async () => {
  const t = await startTestServer();
  const token = await t.login('jack');
  const noConfirm = await t.call('POST', '/api/shop/buy', { token, body: { kind: 'letter', purchaseId: pid() } });
  assert.equal(noConfirm.status, 400);
  assert.equal(noConfirm.error, 'confirm_required');
  const poor = await t.call('POST', '/api/shop/buy', { token, body: { kind: 'letter', purchaseId: pid(), confirm: true } });
  assert.equal(poor.status, 402);
  assert.equal(poor.error, 'insufficient_coins');
  const me = await t.call('GET', '/api/me', { token });
  assert.equal(me.user.coins, 0);
  assert.equal(me.inventory.letter, 0);
  await t.close();
});

test('خرید راهنما: کسر سکه + افزودن به انبار اتمیک و تکرار همان شناسه بی‌اثر است', async () => {
  const t = await startTestServer();
  const token = await t.login('kate');
  await t.call('POST', '/api/rewards/daily', { token }); // ۲۰
  await solveLetters(t, token, 1); // +۳۰ = ۵۰
  const id = pid();
  const buys = await Promise.all([1, 2, 3].map(() => t.call('POST', '/api/shop/buy', { token, body: { kind: 'letter', purchaseId: id, confirm: true } })));
  assert.ok(buys.every((b) => b.status === 200));
  const me = await t.call('GET', '/api/me', { token });
  assert.equal(me.user.coins, 20); // ۵۰ − ۳۰
  assert.equal(me.inventory.letter, 1);
  const w = await t.call('GET', '/api/wallet', { token });
  assert.equal(w.rows.filter((r) => r.kind === 'shop').length, 1);
  await t.close();
});

test('هیچ مسیری سکه را منفی نمی‌کند', async () => {
  const t = await startTestServer();
  const token = await t.login('liam');
  await solveLetters(t, token, 1); // ۳۰ سکه
  await solveLetters(t, token, 2); // ۳۰ سکه → ۶۰
  const u = t.app.db.prepare('SELECT coins FROM users WHERE id = ?').get('dev_liam');
  assert.equal(u.coins, 60);
  // «حل کامل» ۱۰۰ سکه می‌خواهد؛ موجودی ۶۰
  const r = await t.call('POST', '/api/stages/3/hint', { token, body: { kind: 'solve', purchaseId: pid(), confirm: true } });
  assert.equal(r.status, 402);
  assert.equal(t.app.db.prepare('SELECT coins FROM users WHERE id = ?').get('dev_liam').coins, 60);
  // محدودیت CHECK پایگاه داده نیز جلوی منفی شدن را می‌گیرد
  assert.throws(() => t.app.db.prepare('UPDATE users SET coins = -1 WHERE id = ?').run('dev_liam'));
  await t.close();
});

test('راهنما در مرحله: کسر سکه، ثبت تراکنش، نبودن پاداش «بدون راهنما»', async () => {
  const t = await startTestServer();
  const token = await t.login('mona');
  await t.call('POST', '/api/rewards/daily', { token }); // ۲۰
  await solveLetters(t, token, 1); // ۵۰
  await solveLetters(t, token, 2); // ۸۰
  const need = 25; // راهنمای چیستان
  const h = await t.call('POST', '/api/stages/3/hint', { token, body: { kind: 'riddle_hint', purchaseId: pid(), confirm: true } });
  assert.equal(h.status, 200);
  assert.equal(h.price, need);
  assert.equal(h.balance, 80 - need);
  assert.ok(h.info.hint);
  const solved = await t.call('POST', '/api/stages/3/answer', { token, body: { part: 0, word: 'پیاز' } });
  assert.equal(solved.reward.noHintBonus, 0);
  assert.equal(solved.reward.coins, 20);
  await t.close();
});

test('راهنمای بی‌اثر (کاربرد ندارد) هزینه‌ای ندارد', async () => {
  const t = await startTestServer();
  const token = await t.login('nick');
  await t.call('POST', '/api/rewards/daily', { token });
  const r = await t.call('POST', '/api/stages/1/hint', { token, body: { kind: 'riddle_hint', purchaseId: pid(), confirm: true } });
  assert.equal(r.status, 409);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 20);
  await t.close();
});

test('مأموریت کانال (خوداظهاری): دریافت فوری، یک‌بار برای هر کانال، مستقل از دیگری', async () => {
  const t = await startTestServer();
  const token = await t.login('olga');
  const rw = await t.call('GET', '/api/rewards', { token });
  assert.deepEqual(rw.channels.map((c) => [c.id, c.name, c.url, c.reward]), [
    ['mehdilands', 'مهدی لند', 'https://eitaa.com/Mehdilands', 1000],
    ['mithaqdigital', 'میثاق دیجیتال', 'https://eitaa.com/MITHAQDigital', 1000],
    ['vazhechi', 'واژه‌چی', 'https://eitaa.com/vazhechi', 1000],
  ]);
  // درخواست «بررسی/تأیید» دیگر وجود ندارد
  assert.equal((await t.call('POST', '/api/rewards/channel/mehdilands/request', { token })).status, 404);
  // بدون باز کردن کانال، دریافت ممکن نیست
  assert.equal((await t.call('POST', '/api/rewards/channel/mehdilands/claim', { token })).status, 409);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 0);
  await t.call('POST', '/api/rewards/channel/mehdilands/open', { token });
  const claims = await Promise.all([1, 2, 3, 4, 5].map(() => t.call('POST', '/api/rewards/channel/mehdilands/claim', { token })));
  assert.equal(claims.filter((c) => c.already === false && c.amount === 1000).length, 1);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 1000);
  const rw2 = await t.call('GET', '/api/rewards', { token });
  assert.equal(rw2.channels.find((c) => c.id === 'mehdilands').claimed, true);
  assert.equal(rw2.channels.find((c) => c.id === 'mithaqdigital').claimed, false);
  await t.call('POST', '/api/rewards/channel/mithaqdigital/open', { token });
  const second = await t.call('POST', '/api/rewards/channel/mithaqdigital/claim', { token });
  assert.equal(second.amount, 1000);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 2000);
  const hist = await t.call('GET', '/api/wallet', { token });
  assert.equal(hist.rows.filter((x) => x.kind === 'channel').length, 2);
  assert.equal((await t.call('POST', '/api/rewards/channel/nope/claim', { token })).status, 404);
  await t.close();
});

test('مدیریت مأموریت کانال: ویرایش، غیرفعال‌سازی، شمار دریافت‌کنندگان و تاریخچه', async () => {
  const t = await startTestServer();
  const token = await t.login('pari');
  await t.call('POST', '/api/rewards/channel/mehdilands/open', { token });
  await t.call('POST', '/api/rewards/channel/mehdilands/claim', { token });
  const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
  const list = await t.call('GET', '/api/admin/channels', { token: adm });
  assert.equal(list.channels.find((c) => c.id === 'mehdilands').recipients, 1);
  const bad = await t.call('PUT', '/api/admin/channels/mehdilands', { token: adm, body: { name: 'x', url: 'javascript:alert(1)', reward: 100 } });
  assert.equal(bad.status, 400);
  const ok = await t.call('PUT', '/api/admin/channels/mithaqdigital', { token: adm, body: { name: 'میثاق', url: 'https://eitaa.com/MITHAQDigital', reward: 150, active: true, description: 'د' } });
  assert.equal(ok.status, 200);
  await t.call('POST', '/api/rewards/channel/mithaqdigital/open', { token });
  assert.equal((await t.call('POST', '/api/rewards/channel/mithaqdigital/claim', { token })).amount, 150);
  await t.call('PUT', '/api/admin/channels/mehdilands', { token: adm, body: { name: 'مهدی لند', url: 'https://eitaa.com/Mehdilands', reward: 100, active: false } });
  assert.equal((await t.call('GET', '/api/rewards', { token })).channels.length, 2);
  const pay = await t.call('GET', '/api/admin/channels/mehdilands/payouts', { token: adm });
  assert.equal(pay.payouts.length, 1);
  assert.equal((await t.call('PUT', '/api/admin/channels/mehdilands', { token, body: { name: 'x', url: 'https://eitaa.com/x1', reward: 1 } })).status, 401);
  await t.close();
});

test('امنیت پنل مدیریت: کاربر عادی و رمز غلط هیچ دسترسی ندارد', async () => {
  const t = await startTestServer();
  const user = await t.login('mallory');
  for (const [m, p] of [['GET', '/api/admin/stats'], ['GET', '/api/admin/users'], ['GET', '/api/admin/backup'], ['GET', '/api/admin/settings']]) {
    assert.equal((await t.call(m, p)).status, 401, p);
    assert.equal((await t.call(m, p, { token: user })).status, 401, `${p} با توکن کاربر عادی`);
  }
  assert.equal((await t.call('POST', '/api/admin/users/dev_mallory/coins', { token: user, body: { delta: 999999, reason: 'هک', requestId: 'abcdefgh1' } })).status, 401);
  assert.equal((await t.call('POST', '/api/admin/login', { body: { password: 'wrong' } })).status, 401);
  assert.equal((await t.call('POST', '/api/admin/login', { token: user })).status, 403); // کاربر عادی با نشست خودش
  // توکن کاربر با ادعای نقش مدیر جعل‌شدنی نیست
  const forged = Buffer.from(JSON.stringify({ role: 'admin', who: 'x', exp: 9999999999 })).toString('base64url') + '.AAAA';
  assert.equal((await t.call('GET', '/api/admin/stats', { token: forged })).status, 401);
  assert.equal((await t.call('GET', '/api/me', { token: forged })).status, 401);
  await t.close();
});

test('ادمین با شناسه‌ی ایتا (ADMIN_IDS) وارد می‌شود', async () => {
  const t = await startTestServer();
  const boss = await t.login('boss');
  const r = await t.call('POST', '/api/admin/login', { token: boss });
  assert.equal(r.status, 200);
  assert.equal((await t.call('GET', '/api/admin/stats', { token: r.token })).status, 200);
  await t.close();
});

test('ادمین: تغییر سکه نیازمند دلیل است، ثبت می‌شود و تکرار با همان requestId بی‌اثر است', async () => {
  const t = await startTestServer();
  const token = await t.login('peter');
  const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
  const noReason = await t.call('POST', '/api/admin/users/dev_peter/coins', { token: adm, body: { delta: 50, reason: '', requestId: 'req-12345678' } });
  assert.equal(noReason.status, 400);
  const body = { delta: 50, reason: 'جبران خطا', requestId: 'req-12345678' };
  await t.call('POST', '/api/admin/users/dev_peter/coins', { token: adm, body });
  await t.call('POST', '/api/admin/users/dev_peter/coins', { token: adm, body });
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 50);
  const over = await t.call('POST', '/api/admin/users/dev_peter/coins', { token: adm, body: { delta: -80, reason: 'تست منفی', requestId: 'req-87654321' } });
  assert.equal(over.status, 402);
  const w = await t.call('GET', '/api/wallet', { token });
  assert.ok(w.rows.some((r) => r.kind === 'admin' && r.reason.includes('جبران خطا')));
  await t.close();
});

test('ادمین: افزودن/ویرایش/حذف مرحله و اعتبارسنجی', async () => {
  const t = await startTestServer();
  const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
  const bad = await t.call('PUT', '/api/admin/stages/60', { token: adm, body: { stage: { kind: 'letters' } } });
  assert.equal(bad.status, 400);
  const riddle = await t.call('POST', '/api/admin/riddle', { token: adm, body: { id: 51, title: 'چیستان آزمایشی', question: 'سفید است و از ابر می‌آید و آب می‌شود.', answers: ['برف', 'بارش برف'] } });
  assert.equal(riddle.ok, true);
  assert.ok(t.app.store.get(51));
  assert.equal((await t.call('DELETE', '/api/admin/stages/51', { token: adm })).ok, true);
  assert.equal(t.app.store.get(51), null);
  await t.close();
});

test('تنظیم پاداش و قیمت توسط مدیر اعمال می‌شود و ورودی نامعتبر رد می‌شود', async () => {
  const t = await startTestServer();
  const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
  assert.equal((await t.call('PUT', '/api/admin/settings', { token: adm, body: { prices: { letter: -5 } } })).status, 400);
  assert.equal((await t.call('PUT', '/api/admin/settings', { token: adm, body: { prices: { letter: 1.5 } } })).status, 400);
  const ok = await t.call('PUT', '/api/admin/settings', { token: adm, body: { prices: { letter: 35 }, rewards: { normal: 25 } } });
  assert.equal(ok.settings.prices.letter, 35);
  const token = await t.login('quinn');
  const r = await solveLetters(t, token, 1);
  assert.equal(r.reward.coins, 25 + 10);
  await t.close();
});

test('اعتبارسنجی initData ایتا (الگوریتم سازگار با تلگرام — تأییدنشده با مستندات ایتا)', () => {
  const token = '123456:TEST-TOKEN';
  const now = Math.floor(Date.now() / 1000);
  const fields = { auth_date: String(now), query_id: 'q1', user: JSON.stringify({ id: 42, first_name: 'علی', last_name: 'رضایی' }) };
  const signed = signInitData(fields, token);
  const v = verifyInitData(signed, token, 3600, now);
  assert.equal(v.id, '42');
  assert.equal(v.name, 'علی رضایی');
  assert.throws(() => verifyInitData(signed, 'other-token', 3600, now));
  assert.throws(() => verifyInitData(signed.replace('q1', 'q2'), token, 3600, now)); // دست‌کاری
  assert.throws(() => verifyInitData(signed, token, 3600, now + 7200)); // منقضی
  assert.throws(() => verifyInitData(signed, '', 3600, now)); // بدون توکن پیکربندی‌شده
  assert.throws(() => verifyInitData('user=%7B%22id%22%3A1%7D', token, 3600, now)); // بدون hash
});

test('ورود با initData واقعی از مسیر API', async () => {
  const token = '999:SECRET';
  const t = await startTestServer({ EITAA_BOT_TOKEN: token });
  const now = Math.floor(Date.now() / 1000);
  const initData = signInitData({ auth_date: String(now), user: JSON.stringify({ id: 777, first_name: 'سارا' }) }, token);
  const ok = await t.call('POST', '/api/auth/eitaa', { body: { initData } });
  assert.equal(ok.status, 200);
  assert.equal(ok.user.id, '777');
  const forged = await t.call('POST', '/api/auth/eitaa', { body: { initData: initData.replace('777', '778') } });
  assert.equal(forged.status, 401);
  const none = await t.call('POST', '/api/auth/eitaa', { body: {} });
  assert.equal(none.status, 401);
  await t.close();
});

test('جایزه‌ی پایان سرزمین فقط پس از تکمیل همه‌ی مراحل آن', async () => {
  const t = await startTestServer();
  const token = await t.login('rita');
  const r = await t.call('POST', '/api/lands/1/claim', { token });
  assert.equal(r.status, 409);
  await t.close();
});

test('جایزه‌ی پایان سرزمین: پس از تکمیل ۱۰۰ مرحله، یک‌بار ۳۰۰ سکه', async () => {
  const t = await startTestServer();
  const token = await t.login('lana');
  const ins = t.app.db.prepare("INSERT INTO progress(user_id, stage_id, state, started_at, completed_at) VALUES ('dev_lana', ?, '{}', 1, 1)");
  for (let i = 1; i <= 99; i++) ins.run(i);
  assert.equal((await t.call('POST', '/api/lands/1/claim', { token })).status, 409); // یک مرحله‌ی مانده
  ins.run(100);
  const rs = await Promise.all([1, 2, 3].map(() => t.call('POST', '/api/lands/1/claim', { token })));
  assert.equal(rs.filter((r) => r.already === false && r.amount === 300).length, 1);
  assert.equal((await t.call('GET', '/api/me', { token })).user.coins, 300);
  const lands = await t.call('GET', '/api/lands', { token });
  assert.equal(lands.lands[0].percent, 100);
  assert.equal(lands.lands[0].rewardClaimed, true);
  await t.close();
});

test('ذخیره و بازیابی پیشرفت پس از ورود دوباره (چند دستگاه)', async () => {
  const t = await startTestServer();
  const tokenA = await t.login('sam');
  await solveLetters(t, tokenA, 1);
  const tokenB = await t.login('sam'); // دستگاه دیگر
  const me = await t.call('GET', '/api/me', { token: tokenB });
  assert.equal(me.continueStage, 2);
  assert.equal(me.user.coins, 30);
  const s1 = await t.call('GET', '/api/stages/1', { token: tokenB });
  assert.equal(s1.stage.done, true);
  await t.close();
});

test('مرحله‌ی زمان‌دار: پیش از شروع پاسخ نمی‌پذیرد', async () => {
  const t = await startTestServer();
  const token = await t.login('tim');
  // آماده‌سازی تا مرحله‌ی ۲۵ را مستقیم در پایگاه داده باز می‌کنیم
  const db = t.app.db;
  db.prepare("INSERT INTO users(id,name,created_at,last_seen) SELECT id,name,created_at,last_seen FROM users WHERE 0").run();
  for (let i = 1; i <= 24; i++) db.prepare("INSERT OR IGNORE INTO progress(user_id, stage_id, state, started_at, completed_at) VALUES ('dev_tim', ?, '{}', 1, 1)").run(i);
  const v = await t.call('GET', '/api/stages/25', { token });
  assert.equal(v.stage.timed, true);
  assert.equal(v.stage.needsStart, true);
  const early = await t.call('POST', '/api/stages/25/answer', { token, body: { part: 0, word: 'تار' } });
  assert.equal(early.status, 409);
  const started = await t.call('POST', '/api/stages/25/start', { token });
  assert.ok(started.stage.remainingMs > 0);
  await t.close();
});

test('خطاهای نامعتبر: JSON خراب، متد نامجاز، مسیر ناموجود', async () => {
  const t = await startTestServer();
  const res = await fetch(t.base + '/api/auth/dev', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  assert.equal(res.status, 400);
  assert.equal((await t.call('GET', '/api/nope')).status, 404);
  assert.equal((await t.call('DELETE', '/api/me')).status, 405);
  assert.equal((await t.call('GET', '/api/stages/abc', { token: await t.login('uma') })).status, 400);
  await t.close();
});

test('محدودکننده‌ی نرخ: ارسال پیاپی پاسخ پس از سقف، ۴۲۹ می‌دهد و نشست دیگر تأثیری نمی‌پذیرد', async () => {
  const t = await startTestServer({ ANSWER_RATE_PER_MIN: '5' });
  const a = await t.login('rl1');
  const b = await t.login('rl2');
  const codes = [];
  for (let i = 0; i < 8; i++) codes.push((await t.call('POST', '/api/stages/1/answer', { token: a, body: { part: 0, word: 'ابر' } })).status);
  assert.ok(codes.includes(429));
  assert.equal((await t.call('POST', '/api/stages/1/answer', { token: b, body: { part: 0, word: 'ابر' } })).status, 200);
  await t.close();
});
