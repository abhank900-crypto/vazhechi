// سرور HTTP بدون وابستگی بیرونی: API + فایل‌های ایستا.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { openDb, now, tehranDay } from './db.js';
import { HttpError, bad, unauthorized, forbidden, notFound, tooMany } from './errors.js';
import * as auth from './auth.js';
import * as eco from './economy.js';
import * as accounts from './accounts.js';
import * as st from './stages.js';
import { getSettings, saveSettings, ensureDailyMissions, ensureChannels, HINT_KINDS, MISSION_KINDS, DAILY_LOGIN_COINS } from './settings.js';
import { LANDS, TOTAL_STAGES } from '../shared/lands.js';
import { parseJpegDataUrl } from '../shared/avatar.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// ─── محدودکننده‌ی نرخ درخواست (در حافظه) ───
class RateLimiter {
  constructor() { this.hits = new Map(); }
  check(key, limit, windowMs) {
    const t = Date.now();
    const arr = (this.hits.get(key) || []).filter((x) => t - x < windowMs);
    if (arr.length >= limit) { this.hits.set(key, arr); return false; }
    arr.push(t);
    this.hits.set(key, arr);
    if (this.hits.size > 20000) for (const [k, v] of this.hits) if (!v.length || t - v[v.length - 1] > windowMs) this.hits.delete(k);
    return true;
  }
}

export function createApp(cfg, { db: injectedDb } = {}) {
  const db = injectedDb || openDb(cfg.dbPath);
  ensureDailyMissions(db);
  ensureChannels(db);
  const store = new st.StageStore(db, cfg.stagesDir);
  const seeded = store.seed();
  const limiter = new RateLimiter();
  const routes = [];
  const route = (method, pattern, opts, handler) => {
    if (typeof opts === 'function') { handler = opts; opts = {}; }
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, opts, handler });
  };

  // ─── ابزارهای مشترک ───
  const userOf = (req) => {
    const h = req.headers.authorization || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
    const p = auth.verifySession(tok, cfg.sessionSecret);
    if (!p || p.role !== 'user') throw unauthorized('نشست شما منقضی شده؛ دوباره وارد شوید.');
    const u = eco.getUser(db, p.uid);
    if (!u) throw unauthorized();
    if (u.deleted_at) throw unauthorized('این حساب حذف شده است.');
    if (u.banned) throw forbidden('حساب شما مسدود شده است.');
    return u;
  };
  const adminOf = (req) => {
    const h = req.headers.authorization || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
    const a = auth.verifyAdminToken(cfg, tok);
    if (!a) throw unauthorized('دسترسی مدیر لازم است.');
    return a.who;
  };
  const profileOf = (u) => ({
    id: u.id, name: u.name, username: u.username, coins: u.coins, ...eco.levelInfo(u.xp), createdAt: u.created_at, ...eco.avatarInfo(db, u),
  });
  const idParam = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > TOTAL_STAGES) throw bad('bad_stage', 'شماره‌ی مرحله نامعتبر است.');
    return n;
  };

  // ═════════════ عمومی ═════════════
  route('GET', '/api/health', () => ({ ok: true, time: now(), stages: store.ids().length }));

  route('GET', '/api/config', () => ({
    lands: LANDS.map(({ id, key, name, from, to, theme, blurb, special, rewardCoins }) => ({ id, key, name, from, to, theme, blurb, special, rewardCoins })),
    totalStages: TOTAL_STAGES,
    builtStages: store.ids().length,
    dailyCoins: DAILY_LOGIN_COINS,
    hints: Object.entries(HINT_KINDS).map(([k, v]) => ({ kind: k, ...v })),
    prices: getSettings(db).prices,
    rewards: getSettings(db).rewards,
    channels: db.prepare('SELECT id, name, url, description, reward FROM channels WHERE active = 1 ORDER BY sort, rowid').all(),
    devAuth: cfg.allowDevAuth,
    eitaaAuth: !!cfg.eitaaBotToken,
    eitaaSdkUrl: cfg.eitaaSdkUrl || null,
  }));

  // ═════════════ ورود ═════════════
  route('POST', '/api/auth/eitaa', { rate: ['auth', 20, 60000] }, (req, body) => {
    const v = auth.verifyInitData(body.initData, cfg.eitaaBotToken, cfg.initDataMaxAgeSec);
    const u = eco.upsertUser(db, { id: v.id, name: v.name, username: v.username, source: 'eitaa' });
    if (u.banned) throw forbidden('حساب شما مسدود شده است.');
    return { token: auth.signSession({ role: 'user', uid: u.id }, cfg.sessionSecret, cfg.sessionTtlSec), user: profileOf(u), isAdmin: auth.isAdminUser(cfg, u.id) };
  });

  // ثبت‌نام و ورود با نام و رمز عبور
  const sessionFor = (u) => ({ token: auth.signSession({ role: 'user', uid: u.id }, cfg.sessionSecret, cfg.sessionTtlSec), user: profileOf(u), isAdmin: auth.isAdminUser(cfg, u.id) });
  route('POST', '/api/auth/register', { rate: ['auth', 20, 60000] }, (req, body) => sessionFor(accounts.register(db, { name: body.name, password: body.password })));
  route('POST', '/api/auth/login', { rate: ['auth', 20, 60000] }, (req, body) => {
    // سقف حدس رمز برای هر نام (جدا از سقف هر IP)
    if (!limiter.check('login:' + accounts.nameKey(String(body.name ?? '')).slice(0, 64), 8, 300000)) throw tooMany('تلاش‌های ناموفق زیاد بود؛ چند دقیقه بعد دوباره تلاش کنید.');
    const u = accounts.login(db, { name: body.name, password: body.password });
    if (u.banned) throw forbidden('حساب شما مسدود شده است.');
    return sessionFor(u);
  });

  // ورود آزمایشی (بدون ایتا) — در production به‌طور پیش‌فرض خاموش است.
  route('POST', '/api/auth/dev', { rate: ['auth', 20, 60000] }, (req, body) => {
    if (!cfg.allowDevAuth) throw forbidden('ورود آزمایشی غیرفعال است.');
    const id = String(body.id || '').trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(id)) throw bad('bad_id', 'شناسه باید ۳ تا ۳۲ نویسه‌ی انگلیسی/عدد باشد.');
    const u = eco.upsertUser(db, { id: `dev_${id}`, name: String(body.name || id).slice(0, 40), source: 'dev' });
    return { token: auth.signSession({ role: 'user', uid: u.id }, cfg.sessionSecret, cfg.sessionTtlSec), user: profileOf(u), isAdmin: false };
  });

  // ═════════════ پروفایل و کیف پول ═════════════
  route('GET', '/api/me', (req) => {
    const u = userOf(req);
    const stats = eco.userStats(db, u.id);
    return {
      user: profileOf(u), stats, isAdmin: auth.isAdminUser(cfg, u.id),
      achievements: eco.listAchievements(db, u.id), inventory: eco.getInventory(db, u.id),
      continueStage: st.continueStageId(db, store, u.id),
      daily: eco.dailyStatus(db, u.id),
    };
  });

  route('POST', '/api/me/avatar', { rate: ['money', 20, 10000] }, (req, body) => eco.setAvatarPreset(db, userOf(req).id, body.preset));
  route('POST', '/api/me/avatar/upload', { rate: ['money', 10, 60000] }, (req, body) => {
    const u = userOf(req);
    const img = parseJpegDataUrl(body.image);
    if (!img) throw bad('bad_image', 'عکس نامعتبر است؛ فقط تصویر JPEG تا ۶۰ کیلوبایت پذیرفته می‌شود.');
    return eco.setAvatarUpload(db, u.id, img.bytes);
  });
  route('GET', '/api/leaderboard', (req, _b, q) => eco.leaderboard(db, userOf(req).id, q.get('by') === 'stages' ? 'stages' : 'coins', 20));

  route('POST', '/api/me/delete', { rate: ['money', 5, 10000] }, (req, body) => {
    const u = userOf(req);
    if (body.confirm !== true) throw bad('confirm_required', 'حذف حساب باید تأیید شود.');
    return eco.deleteAccount(db, u.id, 'user');
  });

  route('POST', '/api/me/name', (req, body) => {
    const u = userOf(req);
    const name = eco.cleanDisplayName(body.name);
    if (name.length < 2) throw bad('bad_name', 'نام باید حداقل ۲ نویسه باشد.');
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, u.id);
    return { name };
  });

  route('GET', '/api/wallet', (req, _b, q) => {
    const u = userOf(req);
    return { coins: u.coins, ...eco.getLedger(db, u.id, { before: q.get('before'), limit: q.get('limit') }) };
  });

  // ═════════════ جوایز ═════════════
  route('GET', '/api/rewards', (req) => {
    const u = userOf(req);
    return { daily: eco.dailyStatus(db, u.id), missions: eco.listMissions(db, u.id), channels: eco.channelList(db, u.id), balance: u.coins };
  });
  route('POST', '/api/rewards/daily', { rate: ['money', 10, 10000] }, (req) => eco.claimDaily(db, userOf(req).id));
  route('POST', '/api/rewards/mission/:id', { rate: ['money', 10, 10000] }, (req, _b, _q, p) => eco.claimMission(db, userOf(req).id, p.id));
  route('POST', '/api/rewards/channel/:id/open', { rate: ['money', 20, 10000] }, (req, _b, _q, p) => eco.openChannel(db, userOf(req).id, p.id));
  route('POST', '/api/rewards/channel/:id/claim', { rate: ['money', 10, 10000] }, (req, _b, _q, p) => eco.claimChannel(db, userOf(req).id, p.id));

  // ═════════════ فروشگاه ═════════════
  route('GET', '/api/shop', (req) => {
    const u = userOf(req);
    const prices = getSettings(db).prices;
    return { balance: u.coins, inventory: eco.getInventory(db, u.id), items: Object.entries(HINT_KINDS).map(([kind, v]) => ({ kind, ...v, price: prices[kind] })) };
  });
  route('POST', '/api/shop/buy', { rate: ['money', 10, 10000] }, (req, body) => {
    const u = userOf(req);
    return eco.buyHint(db, u.id, { kind: body.kind, purchaseId: body.purchaseId, qty: body.qty ?? 1, confirm: body.confirm });
  });

  // ═════════════ مراحل ═════════════
  route('GET', '/api/lands', (req) => {
    const u = userOf(req);
    return { lands: st.landsForUser(db, store, u.id), continueStage: st.continueStageId(db, store, u.id) };
  });
  route('GET', '/api/lands/:id/stages', (req, _b, _q, p) => {
    const u = userOf(req);
    return { stages: st.listStagesForUser(db, store, u.id, Number(p.id)) };
  });
  route('POST', '/api/lands/:id/claim', { rate: ['money', 10, 10000] }, (req, _b, _q, p) => st.claimLand(db, store, userOf(req).id, Number(p.id)));
  route('GET', '/api/stages/:id', (req, _b, _q, p) => st.openStage(db, store, userOf(req).id, idParam(p.id)));
  route('POST', '/api/stages/:id/start', (req, _b, _q, p) => st.startStage(db, store, userOf(req).id, idParam(p.id)));
  route('POST', '/api/stages/:id/restart', (req, _b, _q, p) => st.restartStage(db, store, userOf(req).id, idParam(p.id)));
  route('POST', '/api/stages/:id/answer', { rate: ['answer', cfg.answerRatePerMin, 60000] }, (req, body, _q, p) => st.checkAnswer(db, store, userOf(req).id, idParam(p.id), body));
  route('POST', '/api/stages/:id/hint', { rate: ['money', 20, 10000] }, (req, body, _q, p) => st.useHint(db, store, userOf(req).id, idParam(p.id), body));

  // گزارش خطای سمت کاربر
  route('POST', '/api/client-error', { rate: ['err', 10, 60000] }, (req, body) => {
    let uid = null;
    try { uid = userOf(req).id; } catch { /* ناشناس */ }
    eco.logError(db, uid, 'client', body.message || 'خطا', body.detail);
    return { ok: true };
  });

  // ═════════════ مدیر ═════════════
  route('POST', '/api/admin/login', { rate: ['adminlogin', 5, 60000] }, (req, body) => {
    // ورود با رمز (صفحه‌ی مستقل مدیر) یا با نشست کاربر ایتا که شناسه‌اش در ADMIN_IDS است.
    if (body.password !== undefined) {
      if (!auth.checkAdminPassword(cfg, body.password)) {
        eco.logSuspicious(db, null, 'admin_login_failed', req.ip);
        throw unauthorized('رمز نادرست است.');
      }
      db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run('password-admin', 'login', null, now());
      return { token: auth.signAdminToken(cfg, 'password-admin') };
    }
    const u = userOf(req);
    if (!auth.isAdminUser(cfg, u.id)) { eco.logSuspicious(db, u.id, 'admin_access_denied', req.ip); throw forbidden(); }
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(`user:${u.id}`, 'login', null, now());
    return { token: auth.signAdminToken(cfg, `user:${u.id}`) };
  });

  const A = (method, path, handler, opts = {}) => route(method, `/api/admin${path}`, opts, (req, body, q, p) => handler(adminOf(req), body, q, p, req));

  A('GET', '/stats', () => {
    const c = (sql, ...a) => db.prepare(sql).get(...a).n;
    const t = now();
    return {
      users: c('SELECT COUNT(*) AS n FROM users'),
      active24h: c('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', t - 86400000),
      active7d: c('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', t - 7 * 86400000),
      totalCoins: c('SELECT COALESCE(SUM(coins),0) AS n FROM users'),
      completedStages: c('SELECT COUNT(*) AS n FROM progress WHERE completed_at IS NOT NULL'),
      channelPayouts: c("SELECT COUNT(*) AS n FROM channel_claims WHERE status = 'claimed'"),
      errors24h: c('SELECT COUNT(*) AS n FROM error_log WHERE created_at > ?', t - 86400000),
      suspicious24h: c('SELECT COUNT(*) AS n FROM suspicious WHERE created_at > ?', t - 86400000),
      stages: store.ids().length, today: tehranDay(),
    };
  });

  A('GET', '/users', (_a, _b, q) => {
    const term = String(q.get('q') || '').trim();
    const lim = Math.min(Number(q.get('limit')) || 30, 100);
    const rows = term
      ? db.prepare("SELECT id, name, username, coins, xp, banned, last_seen FROM users WHERE id LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' ORDER BY last_seen DESC LIMIT ?")
        .all(...Array(3).fill(`%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`), lim)
      : db.prepare('SELECT id, name, username, coins, xp, banned, last_seen FROM users ORDER BY last_seen DESC LIMIT ?').all(lim);
    return { users: rows.map((r) => ({ ...r, level: eco.levelInfo(r.xp).level, done: db.prepare('SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND completed_at IS NOT NULL').get(r.id).n })) };
  });

  A('GET', '/users/:id', (_a, _b, _q, p) => {
    const u = eco.getUser(db, p.id);
    if (!u) throw notFound('کاربر پیدا نشد.');
    return {
      user: { ...u, ...eco.levelInfo(u.xp) }, stats: eco.userStats(db, u.id),
      lastStage: db.prepare('SELECT MAX(stage_id) AS n FROM progress WHERE user_id = ?').get(u.id).n,
      ledger: eco.getLedger(db, u.id, { limit: 50 }),
      channels: db.prepare('SELECT channel_id, status, claimed_at FROM channel_claims WHERE user_id = ?').all(u.id),
    };
  });

  A('POST', '/users/:id/coins', (who, body, _q, p) => eco.adminAdjustCoins(db, who, p.id, body.delta, body.reason, body.requestId), { rate: ['money', 20, 10000] });
  A('DELETE', '/users/:id', (who, _b, _q, p) => eco.deleteAccount(db, p.id, who));
  A('POST', '/users/:id/ban', (who, body, _q, p) => {
    if (!eco.getUser(db, p.id)) throw notFound('کاربر پیدا نشد.');
    db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(body.banned ? 1 : 0, p.id);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'ban', JSON.stringify({ id: p.id, banned: !!body.banned }), now());
    return { ok: true };
  });

  // مأموریت‌های کانال: ویرایش نام/لینک/پاداش/فعال‌بودن، شمار دریافت‌کنندگان و تاریخچه‌ی پرداخت
  A('GET', '/channels', () => ({
    channels: db.prepare(`SELECT c.id, c.name, c.url, c.description, c.reward, c.active, c.sort,
        (SELECT COUNT(*) FROM channel_claims k WHERE k.channel_id = c.id AND k.status = 'claimed') AS recipients,
        (SELECT COALESCE(SUM(l.delta), 0) FROM ledger l WHERE l.kind = 'channel' AND l.ref = c.id) AS paid
      FROM channels c ORDER BY c.sort, c.rowid`).all(),
  }));
  A('PUT', '/channels/:id', (who, body, _q, p) => {
    if (!/^[a-z0-9_]{2,30}$/.test(p.id)) throw bad('bad_id', 'شناسه‌ی کانال باید ۲ تا ۳۰ نویسه‌ی انگلیسی کوچک/عدد/زیرخط باشد.');
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 60) throw bad('bad_name', 'نام کانال باید ۲ تا ۶۰ نویسه باشد.');
    if (typeof body.url !== 'string' || !/^https:\/\/(www\.)?eitaa\.com\/[A-Za-z0-9_\/.-]{2,100}$/.test(body.url.trim())) throw bad('bad_url', 'لینک باید به شکل https://eitaa.com/... باشد.');
    if (!Number.isInteger(body.reward) || body.reward < 0 || body.reward > 100000) throw bad('bad_reward', 'پاداش باید عدد صحیح ۰ تا ۱۰۰٬۰۰۰ باشد.');
    const description = String(body.description ?? '').trim().slice(0, 140);
    const exists = db.prepare('SELECT 1 FROM channels WHERE id = ?').get(p.id);
    db.prepare(`INSERT INTO channels(id, name, url, description, reward, active, sort) VALUES (?,?,?,?,?,?, COALESCE((SELECT MAX(sort) + 1 FROM channels), 0))
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, url = excluded.url, description = excluded.description, reward = excluded.reward, active = excluded.active`)
      .run(p.id, name, body.url.trim(), description, body.reward, body.active === false ? 0 : 1);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, exists ? 'edit_channel' : 'add_channel', JSON.stringify({ id: p.id, name, url: body.url, reward: body.reward, active: body.active !== false }), now());
    return { ok: true };
  });
  A('GET', '/channels/:id/payouts', (_a, _b, _q, p) => ({
    payouts: db.prepare(`SELECT l.created_at, l.delta, l.user_id, u.name FROM ledger l JOIN users u ON u.id = l.user_id
      WHERE l.kind = 'channel' AND l.ref = ? ORDER BY l.id DESC LIMIT 300`).all(p.id),
  }));

  // مراحل
  A('GET', '/stages', () => ({ stages: store.list() }));
  A('GET', '/stages/:id', (_a, _b, _q, p) => {
    const s = store.get(idParam(p.id));
    if (!s) throw notFound('مرحله پیدا نشد.');
    return { stage: s };
  });
  A('PUT', '/stages/:id', (who, body, _q, p) => {
    const id = idParam(p.id);
    const stage = { ...body.stage, id };
    store.put(stage);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'put_stage', String(id), now());
    return { ok: true };
  });
  A('DELETE', '/stages/:id', (who, _b, _q, p) => {
    const id = idParam(p.id);
    if (!store.remove(id)) throw notFound('مرحله پیدا نشد.');
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'delete_stage', String(id), now());
    return { ok: true };
  });
  A('POST', '/stages/validate', (_a, body) => {
    const { validateStage } = st._schema;
    return { errors: validateStage(body.stage) };
  });

  // چیستان: افزودن سریع یک مرحله‌ی چیستان با پاسخ‌های جایگزین
  A('POST', '/riddle', (who, body) => {
    const id = idParam(body.id);
    const stage = {
      id, land: LANDS.find((l) => id >= l.from && id <= l.to).id, kind: 'riddle', difficulty: body.difficulty || 'normal',
      title: String(body.title || 'چیستان'), parts: [{ type: 'riddle', question: body.question, answers: body.answers, ...(body.hint ? { hint: body.hint } : {}) }],
    };
    store.put(stage);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'put_riddle', String(id), now());
    return { ok: true, stage };
  });

  A('GET', '/settings', () => ({ settings: getSettings(db), missionKinds: MISSION_KINDS }));
  A('PUT', '/settings', (who, body) => {
    const s = saveSettings(db, body);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'settings', JSON.stringify(body), now());
    return { settings: s };
  });

  A('GET', '/missions', () => ({ missions: db.prepare('SELECT * FROM daily_mission_defs ORDER BY rowid').all() }));
  A('PUT', '/missions/:id', (who, body, _q, p) => {
    if (!/^[a-z0-9_]{2,30}$/.test(p.id)) throw bad('bad_id', 'شناسه‌ی مأموریت نامعتبر است.');
    if (!MISSION_KINDS.includes(body.kind)) throw bad('bad_kind', 'نوع مأموریت نامعتبر است.');
    for (const k of ['target', 'reward']) if (!Number.isInteger(body[k]) || body[k] < 1 || body[k] > 100000) throw bad('bad_number', `«${k}» نامعتبر است.`);
    if (typeof body.title !== 'string' || body.title.trim().length < 3) throw bad('bad_title', 'عنوان نامعتبر است.');
    db.prepare(`INSERT INTO daily_mission_defs(id, title, kind, target, reward, active) VALUES (?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, kind = excluded.kind, target = excluded.target, reward = excluded.reward, active = excluded.active`)
      .run(p.id, body.title.trim().slice(0, 80), body.kind, body.target, body.reward, body.active === false ? 0 : 1);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'put_mission', p.id, now());
    return { ok: true };
  });
  A('DELETE', '/missions/:id', (who, _b, _q, p) => {
    db.prepare('UPDATE daily_mission_defs SET active = 0 WHERE id = ?').run(p.id);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(who, 'disable_mission', p.id, now());
    return { ok: true };
  });

  A('GET', '/errors', () => ({ errors: db.prepare('SELECT * FROM error_log ORDER BY id DESC LIMIT 100').all() }));
  A('GET', '/suspicious', () => ({ items: db.prepare('SELECT * FROM suspicious ORDER BY id DESC LIMIT 100').all() }));
  A('GET', '/audit', () => ({ items: db.prepare('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 100').all() }));

  A('GET', '/backup', () => {
    const dump = {};
    for (const t of ['users', 'ledger', 'xp_log', 'stages', 'progress', 'inventory', 'purchases', 'channels', 'channel_opens', 'channel_claims', 'daily_mission_defs', 'achievements', 'land_claims', 'settings']) {
      dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    }
    return { version: 1, createdAt: new Date().toISOString(), tables: dump };
  });

  // ═════════════ ایستا ═════════════
  // عکس پروفایل: نشانی شامل کلید تصادفی غیرقابل‌حدس است و فقط در پروفایل/جدول برترین‌ها دیده می‌شود.
  async function serveAvatar(res, pathname) {
    const m = /^\/avatar\/([0-9a-f]{24})\.jpg$/.exec(pathname);
    const row = m ? db.prepare('SELECT data FROM avatars WHERE key = ?').get(m[1]) : null;
    if (!row) throw notFound();
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
    res.end(Buffer.from(row.data));
  }

  async function serveStatic(req, res, pathname) {
    if (pathname.startsWith('/avatar/')) return serveAvatar(res, pathname);
    let p = pathname;
    if (p === '/') p = '/index.html';
    if (p === '/admin' || p === '/admin/') p = '/admin/index.html';
    let root = cfg.publicDir;
    if (p.startsWith('/shared/')) { root = cfg.sharedDir; p = p.slice('/shared'.length); }
    const file = normalize(join(root, decodeURIComponent(p)));
    if (!file.startsWith(root)) throw notFound();
    try {
      const s = await stat(file);
      if (!s.isFile()) throw new Error('nf');
      const buf = await readFile(file);
      const ext = extname(file);
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' || p.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300',
      });
      res.end(buf);
    } catch {
      if (!extname(p)) { // مسیرهای SPA
        const buf = await readFile(join(cfg.publicDir, 'index.html'));
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
        return res.end(buf);
      }
      throw notFound('فایل پیدا نشد.');
    }
  }

  function headers(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    // CSP: فقط اسکریپت‌های هم‌مبدأ (و SDK ایتا در صورت تنظیم). ایتا باید بتواند صفحه را در iframe بگذارد.
    let sdkOrigin = '';
    try { sdkOrigin = cfg.eitaaSdkUrl ? new URL(cfg.eitaaSdkUrl).origin : ''; } catch { /* آدرس نامعتبر نادیده گرفته می‌شود */ }
    const scripts = ["'self'", sdkOrigin, cfg.cspScriptSrcExtra].filter(Boolean).join(' ');
    res.setHeader('Content-Security-Policy', `default-src 'self'; script-src ${scripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'`);
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 200_000) throw new HttpError(413, 'too_large', 'درخواست بیش از حد بزرگ است.');
      chunks.push(c);
    }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw bad('bad_json', 'بدنه‌ی درخواست JSON معتبر نیست.'); }
  }

  const server = createServer(async (req, res) => {
    headers(res);
    const url = new URL(req.url, 'http://x');
    req.ip = (cfg.trustProxy && req.headers['x-forwarded-for']?.split(',')[0].trim()) || req.socket.remoteAddress;
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method', 'روش نامجاز.');
        return await serveStatic(req, res, url.pathname);
      }
      if (!limiter.check(`all:${req.ip}`, cfg.globalRatePerMin, 60000)) throw tooMany();
      let matched = null;
      let pathMatch = false;
      for (const r of routes) {
        const m = r.re.exec(url.pathname);
        if (!m) continue;
        pathMatch = true;
        if (r.method !== req.method) continue;
        matched = { r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
        break;
      }
      if (!matched) throw pathMatch ? new HttpError(405, 'method', 'روش نامجاز.') : notFound('مسیر پیدا نشد.');
      if (matched.r.opts.rate) {
        const [name, limit, win] = matched.r.opts.rate;
        const who = req.headers.authorization?.slice(-24) || req.ip;
        if (!limiter.check(`${name}:${who}`, limit, win)) throw tooMany();
      }
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req);
      if (req.method !== 'GET' && (typeof body !== 'object' || body === null || Array.isArray(body))) throw bad('bad_json', 'بدنه باید یک شیء JSON باشد.');
      const out = await matched.r.handler(req, body, url.searchParams, matched.params);
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(out));
    } catch (err) {
      const e = err instanceof HttpError ? err : null;
      if (!e) {
        console.error('[server error]', err);
        eco.logError(db, null, 'server', err?.message || 'خطا', err?.stack);
      }
      if (res.headersSent) return res.end();
      res.writeHead(e ? e.status : 500, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: e ? e.code : 'server_error', message: e ? e.message : 'خطای داخلی سرور؛ دوباره تلاش کنید.', ...(e && e.need !== undefined ? { need: e.need, have: e.have } : {}) }));
    }
  });

  return { server, db, store, seeded, close: () => new Promise((r) => { server.close(() => { try { db.close(); } catch { /* ignore */ } r(); }); server.closeAllConnections?.(); }) };
}
