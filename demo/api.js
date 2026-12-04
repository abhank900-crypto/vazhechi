// «سرور» داخل مرورگر برای نسخه‌ی تک‌فایل: همان موتور بازی و اقتصاد سرور اصلی، با ذخیره‌ی محلی.
import { openDb, now } from '../server/db.js';
import { HttpError, bad, unauthorized, notFound } from '../server/errors.js';
import * as eco from '../server/economy.js';
import * as st from '../server/stages.js';
import { getSettings, ensureDailyMissions, ensureChannels, HINT_KINDS, DAILY_LOGIN_COINS } from '../server/settings.js';
import { LANDS, TOTAL_STAGES } from '../shared/lands.js';
import { parseJpegDataUrl } from '../shared/avatar.js';

import { sha256 } from './sha256.js';

const ACC_KEY = 'vazhechi.demo.accounts.v1';
const nameKey = (n) => String(n ?? '').normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase();
const loadAcc = () => { try { return JSON.parse(localStorage.getItem(ACC_KEY) || '{}'); } catch { return {}; } };
const saveAcc = (a) => { try { localStorage.setItem(ACC_KEY, JSON.stringify(a)); } catch { /* ذخیره‌سازی غیرفعال */ } };
const slowHash = (pw, salt) => { let h = pw + salt; for (let i = 0; i < 3000; i++) h = sha256(h + salt); return h; };
const randSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createDemoApi() {
  eco.avatarHooks.url = (row) => `data:image/jpeg;base64,${row.data}`; // نسخه‌ی تک‌فایل: عکس داخل خود مرورگر است
  const db = openDb(':memory:');
  ensureDailyMissions(db);
  ensureChannels(db);
  const store = new st.StageStore(db, 'stages');
  store.seed();

  const userOf = (token) => {
    const uid = token.startsWith('demo:') ? token.slice(5) : '';
    const u = uid ? eco.getUser(db, uid) : null;
    if (!u || !Object.values(loadAcc()).some((a) => a.uid === uid)) throw unauthorized('نشست شما منقضی شده؛ دوباره وارد شوید.');
    return u;
  };
  const sessionFor = (u) => ({ token: 'demo:' + u.id, user: profileOf(u), isAdmin: false });
  const profileOf = (u) => ({ id: u.id, name: u.name, username: u.username, coins: u.coins, ...eco.levelInfo(u.xp), createdAt: u.created_at, ...eco.avatarInfo(db, u) });
  const idParam = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > TOTAL_STAGES) throw bad('bad_stage', 'شماره‌ی مرحله نامعتبر است.'); return n; };

  const routes = [];
  const R = (method, pattern, fn) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, fn });
  };

  R('GET', '/api/health', () => ({ ok: true, time: now(), stages: store.ids().length }));
  R('GET', '/api/config', () => ({
    lands: LANDS.map(({ id, key, name, from, to, theme, blurb, special, rewardCoins }) => ({ id, key, name, from, to, theme, blurb, special, rewardCoins })),
    totalStages: TOTAL_STAGES, builtStages: store.ids().length, dailyCoins: DAILY_LOGIN_COINS,
    hints: Object.entries(HINT_KINDS).map(([k, v]) => ({ kind: k, ...v })),
    prices: getSettings(db).prices, rewards: getSettings(db).rewards,
    channels: db.prepare('SELECT id, name, url, description, reward FROM channels WHERE active = 1 ORDER BY sort, rowid').all(),
    devAuth: false, eitaaAuth: false, eitaaSdkUrl: null,
  }));
  R('POST', '/api/auth/register', (c) => {
    const name = String(c.body.name ?? '').replace(/\s+/g, ' ').trim(); const pw = c.body.password;
    if (name.length < 2 || name.length > 32 || !/^[\p{L}\p{N} _.\-\u200c]+$/u.test(name)) throw bad('bad_name', 'نام باید ۲ تا ۳۲ نویسه و فقط حرف، عدد، فاصله، «_»، «-» و «.» باشد.');
    if (typeof pw !== 'string' || pw.length < 6 || pw.length > 72) throw bad('bad_password', 'رمز عبور باید ۶ تا ۷۲ نویسه باشد.');
    const acc = loadAcc(); const key = nameKey(name);
    if (acc[key]) throw new HttpError(409, 'name_taken', 'این نام قبلاً ثبت شده است؛ نام دیگری انتخاب کنید یا وارد شوید.');
    const salt = randSalt(); const uid = 'u_' + sha256(key).slice(0, 20);
    acc[key] = { uid, salt, hash: slowHash(pw, salt) }; saveAcc(acc);
    return sessionFor(eco.upsertUser(db, { id: uid, name, username: null, source: 'demo' }));
  });
  R('POST', '/api/auth/login', (c) => {
    const acc = loadAcc(); const a = acc[nameKey(c.body.name)]; const pw = typeof c.body.password === 'string' ? c.body.password.slice(0, 200) : '';
    const h = slowHash(pw, a ? a.salt : 'x');
    if (!a || h !== a.hash) throw unauthorized('نام یا رمز عبور نادرست است.');
    return sessionFor(eco.getUser(db, a.uid));
  });
  R('GET', '/api/me', (c) => {
    const u = userOf(c.token);
    return { user: profileOf(u), stats: eco.userStats(db, u.id), isAdmin: false, achievements: eco.listAchievements(db, u.id), inventory: eco.getInventory(db, u.id), continueStage: st.continueStageId(db, store, u.id), daily: eco.dailyStatus(db, u.id) };
  });
  R('POST', '/api/me/name', (c) => {
    const u = userOf(c.token);
    const name = eco.cleanDisplayName(c.body.name);
    if (name.length < 2) throw bad('bad_name', 'نام باید حداقل ۲ نویسه باشد.');
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, u.id);
    return { name };
  });
  R('POST', '/api/me/avatar', (c) => eco.setAvatarPreset(db, userOf(c.token).id, c.body.preset));
  R('POST', '/api/me/avatar/upload', (c) => {
    const u = userOf(c.token); const img = parseJpegDataUrl(c.body.image);
    if (!img) throw bad('bad_image', 'عکس نامعتبر است؛ فقط تصویر JPEG تا ۶۰ کیلوبایت پذیرفته می‌شود.');
    return eco.setAvatarUpload(db, u.id, img.bytes);
  });
  R('GET', '/api/leaderboard', (c) => eco.leaderboard(db, userOf(c.token).id, c.q.get('by') === 'stages' ? 'stages' : 'coins', 20));
  R('GET', '/api/wallet', (c) => { const u = userOf(c.token); return { coins: u.coins, ...eco.getLedger(db, u.id, { before: c.q.get('before'), limit: c.q.get('limit') }) }; });
  R('GET', '/api/rewards', (c) => { const u = userOf(c.token); return { daily: eco.dailyStatus(db, u.id), missions: eco.listMissions(db, u.id), channels: eco.channelList(db, u.id), balance: u.coins }; });
  R('POST', '/api/rewards/daily', (c) => eco.claimDaily(db, userOf(c.token).id));
  R('POST', '/api/rewards/mission/:id', (c) => eco.claimMission(db, userOf(c.token).id, c.p.id));
  R('POST', '/api/rewards/channel/:id/open', (c) => eco.openChannel(db, userOf(c.token).id, c.p.id));
  R('POST', '/api/rewards/channel/:id/claim', (c) => eco.claimChannel(db, userOf(c.token).id, c.p.id));
  R('GET', '/api/shop', (c) => {
    const u = userOf(c.token); const prices = getSettings(db).prices;
    return { balance: u.coins, inventory: eco.getInventory(db, u.id), items: Object.entries(HINT_KINDS).map(([kind, v]) => ({ kind, ...v, price: prices[kind] })) };
  });
  R('POST', '/api/shop/buy', (c) => eco.buyHint(db, userOf(c.token).id, { kind: c.body.kind, purchaseId: c.body.purchaseId, qty: c.body.qty ?? 1, confirm: c.body.confirm }));
  R('GET', '/api/lands', (c) => { const u = userOf(c.token); return { lands: st.landsForUser(db, store, u.id), continueStage: st.continueStageId(db, store, u.id) }; });
  R('GET', '/api/lands/:id/stages', (c) => ({ stages: st.listStagesForUser(db, store, userOf(c.token).id, Number(c.p.id)) }));
  R('POST', '/api/lands/:id/claim', (c) => st.claimLand(db, store, userOf(c.token).id, Number(c.p.id)));
  R('GET', '/api/stages/:id', (c) => st.openStage(db, store, userOf(c.token).id, idParam(c.p.id)));
  R('POST', '/api/stages/:id/start', (c) => st.startStage(db, store, userOf(c.token).id, idParam(c.p.id)));
  R('POST', '/api/stages/:id/restart', (c) => st.restartStage(db, store, userOf(c.token).id, idParam(c.p.id)));
  R('POST', '/api/stages/:id/answer', (c) => st.checkAnswer(db, store, userOf(c.token).id, idParam(c.p.id), c.body));
  R('POST', '/api/stages/:id/hint', (c) => st.useHint(db, store, userOf(c.token).id, idParam(c.p.id), c.body));
  R('POST', '/api/client-error', () => ({ ok: true }));

  /** @returns {{status:number, json:any}} */
  function handle(method, rawPath, bodyText, headers = {}) {
    try {
      const url = new URL(rawPath, 'http://local');
      const h = headers.Authorization || headers.authorization || '';
      const token = h.startsWith('Bearer ') ? h.slice(7) : '';
      for (const r of routes) {
        if (r.method !== method) continue;
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        const p = {}; r.keys.forEach((k, i) => { p[k] = decodeURIComponent(m[i + 1]); });
        let body = {};
        if (method === 'POST' && bodyText) { try { body = JSON.parse(bodyText); } catch { throw bad('bad_json', 'درخواست نامعتبر است.'); } }
        return { status: 200, json: r.fn({ token, body, q: url.searchParams, p }) };
      }
      throw notFound('مسیر پیدا نشد.');
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, json: { error: err.code, message: err.message, ...(err.need !== undefined ? { need: err.need, have: err.have } : {}) } };
      console.error(err);
      return { status: 500, json: { error: 'server_error', message: 'خطای داخلی؛ دوباره تلاش کنید.' } };
    }
  }
  return { handle, db, store };
}
