// اقتصاد بازی: سکه، XP، جوایز، مأموریت‌ها، دستاوردها، فروشگاه.
// قاعده: هر تغییر مالی فقط در همین فایل و داخل تراکنش انجام می‌شود و با «کلید یکتا» ثبت می‌شود؛
// اگر همان کلید دوباره بیاید (کلیک مکرر، درخواست تکراری) اثر دوباره نمی‌گذارد.
import { tx, now, tehranDay, msUntilTehranMidnight } from './db.js';
import { InsufficientFunds, bad, conflict, notFound } from './errors.js';
import { AVATAR_PRESETS } from '../shared/avatar.js';
import { getSettings, DAILY_LOGIN_COINS, HINT_KINDS } from './settings.js';

// ───────────── سطح و XP ─────────────
export const MAX_LEVEL = 50;
export const LEVEL_TITLES = [
  [1, 'تازه‌کار'], [5, 'واژه‌شناس'], [10, 'واژه‌جو'], [20, 'استاد واژه'], [35, 'نابغه واژه'], [50, 'افسانه دانایی'],
];
const threshold = (level) => 10 * (level - 1) * level; // XP لازم برای رسیدن به سطح

export function levelInfo(xp) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= threshold(level + 1)) level++;
  const title = [...LEVEL_TITLES].reverse().find(([min]) => level >= min)[1];
  const floor = threshold(level);
  const next = level < MAX_LEVEL ? threshold(level + 1) : null;
  return { level, title, xp, floor, next, intoLevel: xp - floor, span: next ? next - floor : 0 };
}

// ───────────── کاربر ─────────────
/** نام نمایشی: بدون نویسه‌های کنترلی/جهت‌دهی، حداکثر ۴۰ نویسه. (خروجی در رابط همیشه escape می‌شود.) */
export function cleanDisplayName(v) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

export function getUser(db, id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(String(id));
}

export function upsertUser(db, { id, name, username = null, source = 'eitaa' }) {
  const t = now();
  const uid = String(id);
  const cleanName = cleanDisplayName(name) || 'بازیکن';
  tx(db, () => {
    const existing = db.prepare('SELECT id, deleted_at FROM users WHERE id = ?').get(uid);
    if (!existing) {
      db.prepare('INSERT INTO users(id, name, username, source, created_at, last_seen) VALUES (?,?,?,?,?,?)')
        .run(uid, cleanName, username, source, t, t);
    } else if (existing.deleted_at) { // حساب حذف‌شده با ورود دوباره از نو ساخته می‌شود (پاداش‌های یک‌بارمصرف دوباره داده نمی‌شوند)
      db.prepare('UPDATE users SET deleted_at = NULL, name = ?, username = ?, last_seen = ? WHERE id = ?').run(cleanName, username, t, uid);
    } else {
      db.prepare('UPDATE users SET last_seen = ?, username = COALESCE(?, username) WHERE id = ?').run(t, username, uid);
    }
  });
  return getUser(db, uid);
}

// ───────────── سکه ─────────────
/** باید داخل تراکنش صدا زده شود. با کلید تکراری هیچ تغییری نمی‌دهد. */
export function addCoins(db, { userId, delta, kind, key, ref = null, reason = null }) {
  if (!Number.isInteger(delta)) throw bad('bad_amount', 'مقدار سکه باید عدد صحیح باشد.');
  if (!key) throw new Error('کلید یکتای تراکنش الزامی است');
  const u = db.prepare('SELECT coins FROM users WHERE id = ?').get(userId);
  if (!u) throw notFound('کاربر پیدا نشد.');
  const dup = db.prepare('SELECT id FROM ledger WHERE key = ?').get(key);
  if (dup) return { applied: false, balance: u.coins };
  const balance = u.coins + delta;
  if (balance < 0) throw new InsufficientFunds(-delta, u.coins);
  db.prepare('UPDATE users SET coins = ? WHERE id = ?').run(balance, userId);
  db.prepare('INSERT INTO ledger(user_id, delta, balance_after, kind, ref, reason, key, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(userId, delta, balance, kind, ref, reason, key, now());
  return { applied: true, balance };
}

export function addXp(db, { userId, amount, kind, key }) {
  if (!Number.isInteger(amount) || amount < 0) throw bad('bad_amount', 'مقدار XP نامعتبر است.');
  const u = db.prepare('SELECT xp FROM users WHERE id = ?').get(userId);
  if (!u) throw notFound('کاربر پیدا نشد.');
  if (db.prepare('SELECT id FROM xp_log WHERE key = ?').get(key)) return { applied: false, xp: u.xp, levelUp: false };
  const before = levelInfo(u.xp).level;
  const xp = u.xp + amount;
  db.prepare('UPDATE users SET xp = ? WHERE id = ?').run(xp, userId);
  db.prepare('INSERT INTO xp_log(user_id, amount, kind, key, created_at) VALUES (?,?,?,?,?)').run(userId, amount, kind, key, now());
  const after = levelInfo(xp).level;
  return { applied: true, xp, levelUp: after > before, level: after };
}

export function getLedger(db, userId, { before = null, limit = 40 } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 40, 1), 100);
  const rows = before
    ? db.prepare('SELECT id, delta, balance_after, kind, ref, reason, created_at FROM ledger WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT ?').all(userId, Number(before), lim)
    : db.prepare('SELECT id, delta, balance_after, kind, ref, reason, created_at FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, lim);
  const totals = db.prepare(`SELECT
      COALESCE(SUM(CASE WHEN delta > 0 THEN delta END), 0) AS earned,
      COALESCE(SUM(CASE WHEN delta < 0 THEN -delta END), 0) AS spent
    FROM ledger WHERE user_id = ?`).get(userId);
  return { rows, totals, nextBefore: rows.length === lim ? rows[rows.length - 1].id : null };
}

// ───────────── جایزه‌ی روزانه ─────────────
export function dailyStatus(db, userId) {
  const day = tehranDay();
  const claimed = !!db.prepare('SELECT id FROM ledger WHERE key = ?').get(`daily:${userId}:${day}`);
  return { day, claimed, amount: DAILY_LOGIN_COINS, nextInMs: claimed ? msUntilTehranMidnight() : 0 };
}

export function claimDaily(db, userId) {
  const day = tehranDay();
  return tx(db, () => {
    const r = addCoins(db, { userId, delta: DAILY_LOGIN_COINS, kind: 'daily', key: `daily:${userId}:${day}`, ref: day });
    if (!r.applied) return { already: true, balance: r.balance, amount: 0 };
    addXp(db, { userId, amount: getSettings(db).xp.daily, kind: 'daily', key: `xp:daily:${userId}:${day}` });
    return { already: false, balance: r.balance, amount: DAILY_LOGIN_COINS };
  });
}

// ───────────── مأموریت‌های روزانه ─────────────
export function listMissions(db, userId) {
  const day = tehranDay();
  const defs = db.prepare('SELECT * FROM daily_mission_defs WHERE active = 1 ORDER BY rowid').all();
  const prog = db.prepare('SELECT mission_id, progress, claimed FROM daily_mission_progress WHERE user_id = ? AND day = ?').all(userId, day);
  const byId = new Map(prog.map((p) => [p.mission_id, p]));
  return defs.map((d) => {
    const p = byId.get(d.id);
    const progress = Math.min(p?.progress || 0, d.target);
    return { id: d.id, title: d.title, kind: d.kind, target: d.target, reward: d.reward, progress, done: progress >= d.target, claimed: !!p?.claimed };
  });
}

/** باید داخل تراکنش صدا زده شود. */
export function bumpMissions(db, userId, kind, amount = 1) {
  const day = tehranDay();
  const defs = db.prepare('SELECT id, target FROM daily_mission_defs WHERE active = 1 AND kind = ?').all(kind);
  for (const d of defs) {
    db.prepare(`INSERT INTO daily_mission_progress(user_id, day, mission_id, progress, claimed) VALUES (?,?,?,?,0)
      ON CONFLICT(user_id, day, mission_id) DO UPDATE SET progress = MIN(?, progress + ?) WHERE claimed = 0`)
      .run(userId, day, d.id, Math.min(amount, d.target), d.target, amount);
  }
}

export function claimMission(db, userId, missionId) {
  const day = tehranDay();
  return tx(db, () => {
    const def = db.prepare('SELECT * FROM daily_mission_defs WHERE id = ? AND active = 1').get(missionId);
    if (!def) throw notFound('مأموریت پیدا نشد.');
    const p = db.prepare('SELECT progress, claimed FROM daily_mission_progress WHERE user_id = ? AND day = ? AND mission_id = ?').get(userId, day, missionId);
    if (!p || p.progress < def.target) throw conflict('not_done', 'این مأموریت هنوز کامل نشده است.');
    if (p.claimed) return { already: true, amount: 0, balance: getUser(db, userId).coins };
    db.prepare('UPDATE daily_mission_progress SET claimed = 1 WHERE user_id = ? AND day = ? AND mission_id = ?').run(userId, day, missionId);
    const r = addCoins(db, { userId, delta: def.reward, kind: 'mission', key: `dm:${userId}:${day}:${missionId}`, ref: missionId });
    addXp(db, { userId, amount: getSettings(db).xp.mission, kind: 'mission', key: `xp:dm:${userId}:${day}:${missionId}` });
    return { already: false, amount: r.applied ? def.reward : 0, balance: r.balance };
  });
}

// ───────────── مأموریت‌های کانال ─────────────
// طبق مشخصات: خوداظهاری. باز کردن کانال و زدن «دریافت» کافی است؛ هیچ بررسی/تأیید/انتظاری وجود ندارد.
// تنها قید: هر کاربر از هر کانال فقط یک‌بار (کلید یکتای channel:userId:channelId + کلید اصلی جدول).
export function channelList(db, userId) {
  const done = new Set(db.prepare('SELECT channel_id FROM channel_claims WHERE user_id = ?').all(userId).map((r) => r.channel_id));
  const opened = new Set(db.prepare('SELECT channel_id FROM channel_opens WHERE user_id = ?').all(userId).map((r) => r.channel_id));
  return db.prepare('SELECT id, name, url, description, reward FROM channels WHERE active = 1 ORDER BY sort, rowid').all()
    .map((c) => ({ ...c, opened: opened.has(c.id) || done.has(c.id), claimed: done.has(c.id) }));
}

/** ثبت اینکه کاربر دکمه‌ی «عضویت در کانال» را زده و لینک کانال را باز کرده؛ شرط لازم برای دریافت سکه است. (عضویت واقعی بررسی نمی‌شود.) */
export function openChannel(db, userId, channelId) {
  const ch = db.prepare('SELECT id FROM channels WHERE id = ? AND active = 1').get(channelId);
  if (!ch) throw notFound('این مأموریت پیدا نشد یا غیرفعال است.');
  db.prepare('INSERT OR IGNORE INTO channel_opens(user_id, channel_id, opened_at) VALUES (?,?,?)').run(userId, channelId, now());
  return { ok: true };
}

export function claimChannel(db, userId, channelId) {
  return tx(db, () => {
    const ch = db.prepare('SELECT id, reward FROM channels WHERE id = ? AND active = 1').get(channelId);
    if (!ch) throw notFound('این مأموریت پیدا نشد یا غیرفعال است.');
    if (db.prepare('SELECT 1 FROM channel_claims WHERE user_id = ? AND channel_id = ?').get(userId, channelId)) return { already: true, amount: 0, balance: getUser(db, userId).coins };
    if (!db.prepare('SELECT 1 FROM channel_opens WHERE user_id = ? AND channel_id = ?').get(userId, channelId)) throw conflict('open_first', 'ابتدا روی «عضویت در کانال» بزن و وارد کانال شو؛ بعد سکه را دریافت کن.');
    const ins = db.prepare("INSERT OR IGNORE INTO channel_claims(user_id, channel_id, status, claimed_at) VALUES (?,?, 'claimed', ?)").run(userId, channelId, now());
    if (Number(ins.changes) === 0) return { already: true, amount: 0, balance: getUser(db, userId).coins };
    const res = addCoins(db, { userId, delta: ch.reward, kind: 'channel', key: `channel:${userId}:${channelId}`, ref: channelId, reason: 'مأموریت کانال' });
    return { already: !res.applied, amount: res.applied ? ch.reward : 0, balance: res.balance };
  });
}

// ───────────── فروشگاه و موجودی راهنما ─────────────
export function getInventory(db, userId) {
  const rows = db.prepare('SELECT kind, qty FROM inventory WHERE user_id = ? AND qty > 0').all(userId);
  const inv = Object.fromEntries(Object.keys(HINT_KINDS).map((k) => [k, 0]));
  for (const r of rows) inv[r.kind] = r.qty;
  return inv;
}

function validPurchaseId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw bad('bad_purchase_id', 'شناسه‌ی خرید نامعتبر است.');
}

/** خرید راهنما به انبار. نیازمند تأیید صریح کاربر (confirm: true) و شناسه‌ی یکتای خرید. */
export function buyHint(db, userId, { kind, purchaseId, qty = 1, confirm }) {
  if (!HINT_KINDS[kind]) throw bad('bad_kind', 'نوع راهنما نامعتبر است.');
  validPurchaseId(purchaseId);
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) throw bad('bad_qty', 'تعداد باید ۱ تا ۱۰ باشد.');
  if (confirm !== true) throw bad('confirm_required', 'خرید باید تأیید شود.');
  return tx(db, () => {
    const prev = db.prepare('SELECT result FROM purchases WHERE purchase_id = ? AND user_id = ?').get(purchaseId, userId);
    if (prev) return { ...JSON.parse(prev.result), replay: true };
    if (db.prepare('SELECT 1 FROM purchases WHERE purchase_id = ?').get(purchaseId)) throw conflict('purchase_id_used', 'این شناسه‌ی خرید قبلاً استفاده شده است.');
    const price = getSettings(db).prices[kind] * qty;
    const r = addCoins(db, { userId, delta: -price, kind: 'shop', key: `buy:${purchaseId}`, ref: kind, reason: `خرید ${qty} × ${HINT_KINDS[kind].title}` });
    db.prepare(`INSERT INTO inventory(user_id, kind, qty) VALUES (?,?,?)
      ON CONFLICT(user_id, kind) DO UPDATE SET qty = qty + excluded.qty`).run(userId, kind, qty);
    const result = { kind, qty, price, balance: r.balance, inventory: getInventory(db, userId) };
    db.prepare('INSERT INTO purchases(purchase_id, user_id, kind, result, created_at) VALUES (?,?,?,?,?)').run(purchaseId, userId, kind, JSON.stringify(result), now());
    return result;
  });
}

/**
 * مصرف یک راهنما داخل تراکنش مرحله: اول از انبار، وگرنه با سکه (نیازمند confirm).
 * فقط با purchaseId معتبر صدا زده می‌شود؛ تکرار همان purchaseId در لایه‌ی بالاتر شناسایی می‌شود.
 */
export function spendHint(db, userId, { kind, purchaseId, confirm }) {
  if (!HINT_KINDS[kind]) throw bad('bad_kind', 'نوع راهنما نامعتبر است.');
  validPurchaseId(purchaseId);
  const inv = db.prepare('SELECT qty FROM inventory WHERE user_id = ? AND kind = ?').get(userId, kind);
  if (inv && inv.qty > 0) {
    db.prepare('UPDATE inventory SET qty = qty - 1 WHERE user_id = ? AND kind = ?').run(userId, kind);
    return { source: 'inventory', price: 0 };
  }
  if (confirm !== true) throw bad('confirm_required', 'خرید راهنما باید تأیید شود.');
  const price = getSettings(db).prices[kind];
  const r = addCoins(db, { userId, delta: -price, kind: 'hint', key: `hint:${purchaseId}`, ref: kind, reason: HINT_KINDS[kind].title });
  if (!r.applied) throw conflict('purchase_id_used', 'این شناسه‌ی خرید قبلاً استفاده شده است.');
  return { source: 'coins', price };
}

// ───────────── دستاوردها ─────────────
export const ACHIEVEMENTS = [
  { key: 'first_stage', title: 'نخستین برگ', desc: 'نخستین مرحله را کامل کن.', test: (s) => s.completed >= 1 },
  { key: 'stages_10', title: 'ده برگ', desc: '۱۰ مرحله را کامل کن.', test: (s) => s.completed >= 10 },
  { key: 'stages_25', title: 'یک‌چهارم راه', desc: '۲۵ مرحله را کامل کن.', test: (s) => s.completed >= 25 },
  { key: 'stages_50', title: 'نیمه‌ی راه دهکده', desc: '۵۰ مرحله را کامل کن.', test: (s) => s.completed >= 50 },
  { key: 'no_hint_5', title: 'بی‌نیاز از راهنما', desc: '۵ مرحله را بدون هیچ راهنمایی حل کن.', test: (s) => s.noHint >= 5 },
  { key: 'bonus_20', title: 'شکارچی واژه‌های پنهان', desc: '۲۰ کلمه‌ی اضافه پیدا کن.', test: (s) => s.bonusWords >= 20 },
  { key: 'first_boss', title: 'پیروزی بر رئیس', desc: 'یک مرحله‌ی رئیس را کامل کن.', test: (s) => s.bosses >= 1 },
  { key: 'level_5', title: 'واژه‌شناس', desc: 'به سطح ۵ برس.', test: (s) => s.level >= 5 },
  { key: 'collector', title: 'گنج‌دار', desc: 'موجودی سکه‌ات به ۱۰۰۰ برسد.', test: (s) => s.coins >= 1000 },
];

export function userStats(db, userId) {
  const u = getUser(db, userId);
  const c = (sql, ...p) => db.prepare(sql).get(...p).n;
  return {
    completed: c('SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND completed_at IS NOT NULL', userId),
    noHint: c("SELECT COUNT(*) AS n FROM ledger WHERE user_id = ? AND kind = 'stage_nohint'", userId),
    bonusWords: c("SELECT COUNT(*) AS n FROM ledger WHERE user_id = ? AND kind = 'bonus_word'", userId),
    bosses: c("SELECT COUNT(*) AS n FROM ledger WHERE user_id = ? AND kind = 'stage_boss'", userId),
    level: levelInfo(u.xp).level,
    coins: u.coins,
  };
}

/** باید داخل تراکنش صدا زده شود؛ دستاوردهای تازه را باز می‌کند. */
export function checkAchievements(db, userId) {
  const stats = userStats(db, userId);
  const have = new Set(db.prepare('SELECT key FROM achievements WHERE user_id = ?').all(userId).map((r) => r.key));
  const unlocked = [];
  for (const a of ACHIEVEMENTS) {
    if (have.has(a.key) || !a.test(stats)) continue;
    db.prepare('INSERT OR IGNORE INTO achievements(user_id, key, unlocked_at) VALUES (?,?,?)').run(userId, a.key, now());
    addXp(db, { userId, amount: getSettings(db).xp.achievement, kind: 'achievement', key: `xp:ach:${userId}:${a.key}` });
    unlocked.push({ key: a.key, title: a.title });
  }
  return unlocked;
}

export function listAchievements(db, userId) {
  const have = new Map(db.prepare('SELECT key, unlocked_at FROM achievements WHERE user_id = ?').all(userId).map((r) => [r.key, r.unlocked_at]));
  return ACHIEVEMENTS.map((a) => ({ key: a.key, title: a.title, desc: a.desc, unlockedAt: have.get(a.key) || null }));
}

// ───────────── پاداش پایان مرحله ─────────────
/** باید داخل تراکنش صدا زده شود. پاداش اصلی فقط یک‌بار برای هر (کاربر، مرحله) داده می‌شود. */
export function awardStage(db, userId, stage, hintsUsed) {
  const s = getSettings(db);
  const reward = s.rewards[stage.difficulty] ?? s.rewards.normal;
  const xpAmount = s.xp[stage.difficulty] ?? s.xp.normal;
  const main = addCoins(db, { userId, delta: reward, kind: `stage_${stage.difficulty}`, key: `stage:${userId}:${stage.id}`, ref: String(stage.id), reason: `پاداش مرحله ${stage.id}` });
  const result = { firstTime: main.applied, coins: 0, xp: 0, noHintBonus: 0, levelUp: false, achievements: [] };
  if (!main.applied) return result; // تکرار مرحله: پاداشی ندارد
  result.coins = reward;
  if (hintsUsed === 0) {
    const b = addCoins(db, { userId, delta: s.rewards.noHint, kind: 'stage_nohint', key: `stagenohint:${userId}:${stage.id}`, ref: String(stage.id), reason: 'حل بدون راهنما' });
    if (b.applied) { result.noHintBonus = s.rewards.noHint; result.coins += s.rewards.noHint; }
  }
  const x = addXp(db, { userId, amount: xpAmount, kind: 'stage', key: `xp:stage:${userId}:${stage.id}` });
  result.xp = x.applied ? xpAmount : 0;
  result.levelUp = !!x.levelUp;
  bumpMissions(db, userId, 'complete_stages', 1);
  if (hintsUsed === 0) bumpMissions(db, userId, 'no_hint_stage', 1);
  result.achievements = checkAchievements(db, userId);
  result.balance = getUser(db, userId).coins;
  return result;
}

/** کلمه‌ی اضافه: ۲ سکه (قابل تنظیم) فقط یک‌بار برای هر کلمه در هر مرحله. داخل تراکنش. */
export function awardBonusWord(db, userId, stageId, wordKey) {
  const s = getSettings(db);
  const r = addCoins(db, { userId, delta: s.rewards.bonusWord, kind: 'bonus_word', key: `bonus:${userId}:${stageId}:${wordKey}`, ref: String(stageId), reason: 'کلمه‌ی اضافه' });
  if (!r.applied) return { coins: 0 };
  addXp(db, { userId, amount: s.xp.bonusWord, kind: 'bonus_word', key: `xp:bonus:${userId}:${stageId}:${wordKey}` });
  bumpMissions(db, userId, 'bonus_words', 1);
  checkAchievements(db, userId);
  return { coins: s.rewards.bonusWord };
}

// ───────────── اصلاح دستی مدیر ─────────────
export function adminAdjustCoins(db, adminName, userId, delta, reason, requestId) {
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw bad('bad_amount', 'مقدار باید عدد صحیح غیرصفر (حداکثر ۱٬۰۰۰٬۰۰۰) باشد.');
  if (typeof reason !== 'string' || reason.trim().length < 3) throw bad('reason_required', 'ثبت دلیل (حداقل ۳ نویسه) الزامی است.');
  if (typeof requestId !== 'string' || requestId.length < 8) throw bad('bad_request_id', 'شناسه‌ی درخواست نامعتبر است.');
  return tx(db, () => {
    if (!getUser(db, userId)) throw notFound('کاربر پیدا نشد.');
    const r = addCoins(db, { userId, delta, kind: 'admin', key: `admin:${requestId}`, reason: `${reason.trim().slice(0, 200)} (توسط ${adminName})` });
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)')
      .run(adminName, 'adjust_coins', JSON.stringify({ userId, delta, reason, applied: r.applied }), now());
    return r;
  });
}

export function logSuspicious(db, userId, kind, detail) {
  try {
    db.prepare('INSERT INTO suspicious(user_id, kind, detail, created_at) VALUES (?,?,?,?)').run(userId ?? null, kind, detail ? String(detail).slice(0, 500) : null, now());
  } catch { /* لاگ نباید جریان اصلی را بشکند */ }
}

/** حذف توکن‌ها، امضاها و رشته‌های بلند محرمانه از متن گزارش خطا. */
export function redact(text) {
  return String(text ?? '')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [redacted]')
    .replace(/(hash|token|secret|password|initData)=([^&\s"']+)/gi, '$1=[redacted]')
    .replace(/[A-Za-z0-9_-]{32,}(\.[A-Za-z0-9_-]{8,})?/g, '[redacted]');
}

export function logError(db, userId, source, message, detail) {
  try {
    db.prepare('INSERT INTO error_log(user_id, source, message, detail, created_at) VALUES (?,?,?,?,?)')
      .run(userId ?? null, source, redact(message).slice(0, 300), detail ? redact(detail).slice(0, 2000) : null, now());
  } catch { /* ignore */ }
}

// ───────────── حذف حساب و اطلاعات شخصی ─────────────
// داده‌ی شخصی (نام، نام‌کاربری، پیشرفت، انبار، دستاورد) پاک می‌شود. دفتر مالی «فقط‌افزودنی» می‌ماند ولی بدون هیچ نام و مشخصاتی
// (فقط شناسه‌ی عددی)، و رکوردهای یک‌بارمصرف نگه داشته می‌شوند تا حذف و ساخت دوباره‌ی حساب راهی برای گرفتن دوباره‌ی پاداش نباشد.
export function deleteAccount(db, userId, by = 'user') {
  return tx(db, () => {
    const u = getUser(db, userId);
    if (!u || u.deleted_at) throw notFound('حساب پیدا نشد.');
    if (u.coins > 0) addCoins(db, { userId, delta: -u.coins, kind: 'account_deleted', key: `del:${userId}:${now()}`, reason: 'حذف حساب' });
    for (const t of ['progress', 'inventory', 'achievements', 'daily_mission_progress', 'purchases']) db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId);
    db.prepare("UPDATE users SET name = 'حساب حذف‌شده', username = NULL, avatar = NULL, xp = 0, deleted_at = ? WHERE id = ?").run(now(), userId);
    db.prepare('DELETE FROM credentials WHERE user_id = ?').run(userId);
    db.prepare('DELETE FROM avatars WHERE user_id = ?').run(userId);
    db.prepare('INSERT INTO admin_audit(admin, action, detail, created_at) VALUES (?,?,?,?)').run(by === 'user' ? `user:${userId}` : by, 'delete_account', JSON.stringify({ userId }), now());
    return { ok: true };
  });
}

// ───────────── عکس پروفایل ─────────────
/** نشانی عکس بارگذاری‌شده. نسخه‌ی تک‌فایل مرورگر این تابع را با data URL جایگزین می‌کند. */
export const avatarHooks = { url: (row) => `/avatar/${row.key}.jpg?v=${row.updated_at}` };

export function avatarInfo(db, u) {
  const a = u.avatar || null;
  if (a === 'upload') {
    const row = db.prepare('SELECT key, updated_at FROM avatars WHERE user_id = ?').get(u.id);
    if (row) return { avatar: 'upload', avatarUrl: avatarHooks.url(row) };
    return { avatar: null, avatarUrl: null };
  }
  return { avatar: a, avatarUrl: null };
}

export function setAvatarPreset(db, userId, n) {
  if (!Number.isInteger(n) || n < 1 || n > AVATAR_PRESETS) throw bad('bad_avatar', 'عکس انتخابی نامعتبر است.');
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(`preset:${n}`, userId);
  return avatarInfo(db, getUser(db, userId));
}

export function setAvatarUpload(db, userId, bytes) {
  const rnd = crypto.getRandomValues(new Uint8Array(12));
  const key = Array.from(rnd, (b) => b.toString(16).padStart(2, '0')).join('');
  db.prepare('INSERT INTO avatars(user_id, key, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET key = excluded.key, data = excluded.data, updated_at = excluded.updated_at')
    .run(userId, key, bytes, now());
  db.prepare("UPDATE users SET avatar = 'upload' WHERE id = ?").run(userId);
  return avatarInfo(db, getUser(db, userId));
}

// ───────────── برترین‌ها ─────────────
// فقط نام نمایشی، عکس، سطح، سکه و تعداد مرحله نمایش داده می‌شود. (برای تعداد کاربر خیلی زیاد باید با کش/شاخص بهینه شود.)
export function leaderboard(db, userId, by = 'coins', limit = 20) {
  const users = db.prepare('SELECT id, name, coins, xp, avatar FROM users WHERE banned = 0 AND deleted_at IS NULL').all();
  const done = new Map(db.prepare('SELECT user_id, COUNT(*) AS n FROM progress WHERE completed_at IS NOT NULL GROUP BY user_id').all().map((r) => [r.user_id, r.n]));
  const rows = users.map((u) => ({ u, coins: u.coins, stages: done.get(u.id) || 0 }));
  const cmp = by === 'stages'
    ? (a, b) => b.stages - a.stages || b.coins - a.coins || (a.u.id < b.u.id ? -1 : 1)
    : (a, b) => b.coins - a.coins || b.stages - a.stages || (a.u.id < b.u.id ? -1 : 1);
  rows.sort(cmp);
  const shape = (r, i) => ({ rank: i + 1, name: r.u.name, level: levelInfo(r.u.xp).level, coins: r.coins, stages: r.stages, me: r.u.id === userId, ...avatarInfo(db, r.u) });
  const top = rows.slice(0, limit).map(shape);
  const idx = rows.findIndex((r) => r.u.id === userId);
  return { by, total: rows.length, top, me: idx >= 0 ? shape(rows[idx], idx) : null };
}
