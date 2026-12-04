import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

const reg = (t, name, password) => t.call('POST', '/api/auth/register', { body: { name, password } });
const login = (t, name, password) => t.call('POST', '/api/auth/login', { body: { name, password } });

test('ثبت‌نام با نام و رمز: نشست می‌دهد، رمز ذخیره نمی‌شود، نام تکراری رد می‌شود', async () => {
  const t = await startTestServer();
  const r = await reg(t, 'علی‌رضا', 'secret-123');
  assert.equal(r.status, 200); assert.ok(r.token); assert.equal(r.user.name, 'علی‌رضا');
  assert.equal((await t.call('GET', '/api/me', { token: r.token })).user.name, 'علی‌رضا');
  const row = t.app.db.prepare('SELECT * FROM credentials').get();
  assert.equal(JSON.stringify(row).includes('secret-123'), false);
  assert.match(row.hash, /^[0-9a-f]{64}$/);
  // نام تکراری (با ی/ک عربی و حروف بزرگ هم)
  assert.equal((await reg(t, 'علی‌رضا', 'other-pass-1')).status, 409);
  assert.equal((await reg(t, 'Sara', 'pass-1234')).status, 200);
  assert.equal((await reg(t, 'sara ', 'pass-9999')).status, 409);
  assert.equal((await reg(t, 'ك' + 'ي', 'pass-1234')).status, 200);
  assert.equal((await reg(t, 'کی', 'pass-1234')).status, 409);
  await t.close();
});

test('ثبت‌نام: اعتبارسنجی نام و رمز', async () => {
  const t = await startTestServer();
  for (const [n, p] of [['', 'pass-1234'], ['a', 'pass-1234'], ['x'.repeat(33), 'pass-1234'], ['<img src=x onerror=alert(1)>', 'pass-1234'], ['ok name', '123'], ['ok name', 'x'.repeat(73)], [{ $ne: 1 }, 'pass-1234'], ['ok name', { $ne: 1 }]]) {
    assert.equal((await reg(t, n, p)).status, 400, JSON.stringify([n, p]).slice(0, 40));
  }
  assert.equal(t.app.db.prepare('SELECT COUNT(*) n FROM credentials').get().n, 0);
  await t.close();
});

test('ورود: رمز درست/غلط، پیام یکسان برای نام ناموجود، سقف حدس رمز', async () => {
  const t = await startTestServer();
  await reg(t, 'نیما', 'good-pass-1');
  const ok = await login(t, 'نیما', 'good-pass-1');
  assert.equal(ok.status, 200);
  const wrong = await login(t, 'نیما', 'bad-pass-1');
  const ghost = await login(t, 'نیست', 'bad-pass-1');
  assert.equal(wrong.status, 401); assert.equal(ghost.status, 401);
  assert.equal(wrong.message, ghost.message);
  assert.equal((await login(t, { $ne: 1 }, { $ne: 1 })).status, 401);
  const codes = []; for (let i = 0; i < 10; i++) codes.push((await login(t, 'نیما', 'guess' + i)).status);
  assert.ok(codes.includes(429));
  assert.equal((await login(t, 'نیما', 'good-pass-1')).status, 429); // هنوز در پنجره‌ی محدودیت
  await t.close();
});

test('هر حساب فقط داده‌ی خودش را می‌بیند و حذف حساب، ورود را می‌بندد', async () => {
  const t = await startTestServer();
  const a = (await reg(t, 'حساب اول', 'pass-1234')).token;
  const b = (await reg(t, 'حساب دوم', 'pass-1234')).token;
  await t.call('POST', '/api/rewards/channel/mehdilands/open', { token: a });
  await t.call('POST', '/api/rewards/channel/mehdilands/claim', { token: a });
  assert.equal((await t.call('GET', '/api/me', { token: a })).user.coins, 1000);
  assert.equal((await t.call('GET', '/api/me', { token: b })).user.coins, 0);
  assert.equal((await t.call('POST', '/api/me/delete', { token: a, body: { confirm: true } })).status, 200);
  assert.equal((await login(t, 'حساب اول', 'pass-1234')).status, 401);
  await t.close();
});
