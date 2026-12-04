import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { openDb } from '../server/db.js';
import { ensureChannels } from '../server/settings.js';

// JPEG حداقلی معتبر برای آزمون (شروع FFD8FF، پایان FFD9، حجم > ۲۰۰ بایت)
const jpeg = () => { const b = Buffer.alloc(400, 7); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[398] = 0xff; b[399] = 0xd9; return b; };
const dataUrl = (b) => 'data:image/jpeg;base64,' + b.toString('base64');

test('عکس پروفایل: آماده، بارگذاری، اعتبارسنجی و نمایش', async () => {
  const t = await startTestServer();
  const a = await t.login('ava'); const b = await t.login('bea');
  assert.equal((await t.call('POST', '/api/me/avatar', { token: a, body: { preset: 5 } })).avatar, 'preset:5');
  for (const p of [0, 17, 'x', null, 2.5, -1]) assert.equal((await t.call('POST', '/api/me/avatar', { token: a, body: { preset: p } })).status, 400);
  const up = await t.call('POST', '/api/me/avatar/upload', { token: a, body: { image: dataUrl(jpeg()) } });
  assert.equal(up.avatar, 'upload'); assert.match(up.avatarUrl, /^\/avatar\/[0-9a-f]{24}\.jpg\?v=\d+$/);
  const img = await fetch(t.base + up.avatarUrl.split('?')[0]);
  assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal((await img.arrayBuffer()).byteLength, 400);
  assert.equal((await t.call('GET', '/api/me', { token: a })).user.avatarUrl, up.avatarUrl);
  // رد: PNG/SVG/متن/بزرگ/امضای نادرست/حدس کلید
  const png = 'data:image/png;base64,' + jpeg().toString('base64');
  const svg = 'data:image/svg+xml;base64,' + Buffer.from('<svg onload=alert(1)>').toString('base64');
  const bad = jpeg(); bad[0] = 0;
  const big = Buffer.alloc(70000, 1); big[0] = 0xff; big[1] = 0xd8; big[2] = 0xff; big[69998] = 0xff; big[69999] = 0xd9;
  for (const image of [png, svg, 'hello', dataUrl(bad), dataUrl(big), { $ne: 1 }, '']) {
    assert.equal((await t.call('POST', '/api/me/avatar/upload', { token: b, body: { image } })).status, 400);
  }
  assert.equal((await fetch(t.base + '/avatar/000000000000000000000000.jpg')).status, 404);
  assert.equal((await fetch(t.base + '/avatar/../server/db.js')).status === 200, false);
  assert.equal((await t.call('POST', '/api/me/avatar/upload', { body: { image: dataUrl(jpeg()) } })).status, 401);
  // حذف حساب، عکس را هم پاک می‌کند
  const c = await t.login('cyrus');
  const upc = await t.call('POST', '/api/me/avatar/upload', { token: c, body: { image: dataUrl(jpeg()) } });
  assert.equal((await fetch(t.base + upc.avatarUrl.split('?')[0])).status, 200);
  assert.equal((await t.call('POST', '/api/me/delete', { token: c, body: { confirm: true } })).status, 200);
  assert.equal((await fetch(t.base + upc.avatarUrl.split('?')[0])).status, 404);
  await t.close();
});

test('برترین‌ها: رتبه‌بندی بر پایه‌ی سکه و مرحله، فقط داده‌ی عمومی', async () => {
  const t = await startTestServer();
  const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'admin-pass-123' } })).token;
  const names = ['pia1', 'pia2', 'pia3']; const tok = {};
  for (const n of names) tok[n] = await t.login(n, n);
  const give = (id, d) => t.call('POST', `/api/admin/users/${id}/coins`, { token: adm, body: { delta: d, reason: 'آزمون رتبه', requestId: Math.random().toString(36).slice(2) + Date.now() } });
  await give('dev_pia1', 50); await give('dev_pia2', 500); await give('dev_pia3', 200);
  let r = await t.call('GET', '/api/leaderboard?by=coins', { token: tok.pia3 });
  assert.deepEqual(r.top.map((x) => x.name), ['pia2', 'pia3', 'pia1']);
  assert.equal(r.me.rank, 2); assert.equal(r.top[1].me, true);
  const flat = JSON.stringify(r);
  for (const leak of ['dev_p', 'password', 'hash', 'salt', 'username', 'id"']) assert.equal(flat.includes(leak), false, leak);
  // مرحله: pia1 یک مرحله کامل می‌کند
  t.app.db.prepare("INSERT INTO progress(user_id, stage_id, state, started_at, completed_at) VALUES ('dev_pia1', 1, '{}', 1, 1)").run();
  r = await t.call('GET', '/api/leaderboard?by=stages', { token: tok.pia1 });
  assert.equal(r.top[0].name, 'pia1'); assert.equal(r.top[0].stages, 1);
  assert.equal((await t.call('GET', '/api/leaderboard')).status, 401);
  // مسدود و حذف‌شده دیده نمی‌شوند
  await t.call('POST', '/api/admin/users/dev_pia2/ban', { token: adm, body: { banned: true } });
  r = await t.call('GET', '/api/leaderboard?by=coins', { token: tok.pia3 });
  assert.equal(r.top.some((x) => x.name === 'pia2'), false);
  await t.close();
});

test('مهاجرت کانال‌ها: پایگاه قدیمی (۲ کانال، ۱۰۰ سکه) به ۳ کانال و ۱۰۰۰ سکه می‌رسد، یک‌بار', () => {
  const db = openDb(':memory:');
  const ins = db.prepare('INSERT INTO channels(id, name, url, description, reward, active, sort) VALUES (?,?,?,?,?,1,?)');
  ins.run('mehdilands', 'مهدی لند', 'https://eitaa.com/Mehdilands', 'قدیمی', 100, 0);
  ins.run('mithaqdigital', 'میثاق دیجیتال', 'https://eitaa.com/MITHAQDigital', 'قدیمی', 100, 1);
  ensureChannels(db);
  const rows = db.prepare('SELECT id, reward, url FROM channels ORDER BY sort').all();
  assert.deepEqual(rows.map((r) => [r.id, r.reward]), [['mehdilands', 1000], ['mithaqdigital', 1000], ['vazhechi', 1000]]);
  assert.equal(rows[2].url, 'https://eitaa.com/vazhechi');
  db.prepare("UPDATE channels SET reward = 777 WHERE id = 'vazhechi'").run(); // تغییر مدیر
  ensureChannels(db);
  assert.equal(db.prepare("SELECT reward FROM channels WHERE id = 'vazhechi'").get().reward, 777); // دوباره بازنویسی نمی‌شود
});
