// تنظیمات قابل‌ویرایش توسط مدیر: پاداش مراحل، قیمت راهنماها، مأموریت‌های روزانه.
import { now } from './db.js';
import { bad } from './errors.js';

export const DEFAULT_SETTINGS = {
  rewards: { normal: 20, combo: 30, hard: 45, boss: 100, bonusWord: 2, noHint: 10, dailyMission: 50 },
  xp: { normal: 10, combo: 15, hard: 25, boss: 60, bonusWord: 1, daily: 5, mission: 10, achievement: 20 },
  prices: { letter: 30, remove_extras: 40, riddle_hint: 25, reveal_word: 50, solve: 100 },
};

// «جایزه‌ی روزانه» و «پاداش کانال» طبق مشخصات ثابت‌اند و از پنل قابل تغییر نیستند.
export const DAILY_LOGIN_COINS = 20;

// کانال‌های مأموریت (مقدار اولیه؛ پس از راه‌اندازی از جدول channels خوانده می‌شود و مدیر ویرایش می‌کند)
export const DEFAULT_CHANNELS = [
  { id: 'mehdilands', name: 'مهدی لند', url: 'https://eitaa.com/Mehdilands', description: 'کانال مهدی لند در ایتا؛ عضو شو و سکه‌ی هدیه بگیر.', reward: 1000 },
  { id: 'mithaqdigital', name: 'میثاق دیجیتال', url: 'https://eitaa.com/MITHAQDigital', description: 'کانال میثاق دیجیتال در ایتا؛ عضو شو و سکه‌ی هدیه بگیر.', reward: 1000 },
  { id: 'vazhechi', name: 'واژه‌چی', url: 'https://eitaa.com/vazhechi', description: 'کانال رسمی واژه‌چی؛ اخبار و مرحله‌های تازه.', reward: 1000 },
];

/** کانال‌های پیش‌فرض را می‌سازد. مهاجرت یک‌باره (نسخه‌ی ۲): افزودن کانال «واژه‌چی» و پاداش ۱۰۰۰ برای هر سه کانال در پایگاه‌های داده‌ی قدیمی. */
export function ensureChannels(db) {
  const ids = new Set(db.prepare('SELECT id FROM channels').all().map((r) => r.id));
  const ins = db.prepare('INSERT INTO channels(id, name, url, description, reward, active, sort) VALUES (?,?,?,?,?,1,?)');
  if (ids.size === 0) { DEFAULT_CHANNELS.forEach((c, i) => ins.run(c.id, c.name, c.url, c.description, c.reward, i)); return; }
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'migr_channels_v2'").get()) return;
  DEFAULT_CHANNELS.forEach((c, i) => {
    if (!ids.has(c.id)) ins.run(c.id, c.name, c.url, c.description, c.reward, i);
    else db.prepare('UPDATE channels SET reward = ?, description = ? WHERE id = ?').run(c.reward, c.description, c.id);
  });
  db.prepare("INSERT INTO settings(key, value) VALUES ('migr_channels_v2', '1')").run();
}

export const HINT_KINDS = {
  letter: { title: 'نمایش یک حرف صحیح', desc: 'یک حرف درست از یک پاسخ را آشکار می‌کند.' },
  remove_extras: { title: 'حذف حروف اضافه', desc: 'حروفی را که در هیچ پاسخی نیاز نیست کنار می‌گذارد (فقط کلمه‌سازی).' },
  riddle_hint: { title: 'راهنمایی چیستان', desc: 'یک سرنخ دوم برای چیستان نشان می‌دهد.' },
  reveal_word: { title: 'آشکار کردن یک کلمه‌ی جدول', desc: 'یکی از کلمه‌های جدول را کامل پر می‌کند.' },
  solve: { title: 'حل کامل یک سؤال', desc: 'یک سؤال (کلمه/چیستان) را کامل حل می‌کند.' },
};

export const DEFAULT_DAILY_MISSIONS = [
  { id: 'stages3', title: 'سه مرحله را کامل کن', kind: 'complete_stages', target: 3, reward: 50 },
  { id: 'bonus5', title: 'پنج کلمه‌ی اضافه پیدا کن', kind: 'bonus_words', target: 5, reward: 50 },
  { id: 'nohint1', title: 'یک مرحله را بدون راهنما حل کن', kind: 'no_hint_stage', target: 1, reward: 50 },
];
export const MISSION_KINDS = ['complete_stages', 'bonus_words', 'no_hint_stage'];

function deepMerge(base, over) {
  const out = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = deepMerge(out[k], v);
    else out[k] = v;
  }
  return out;
}

export function getSettings(db) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'game'").get();
  let over = {};
  try { over = row ? JSON.parse(row.value) : {}; } catch { over = {}; }
  return deepMerge(DEFAULT_SETTINGS, over);
}

const SETTING_LIMITS = { min: 0, max: 100000 };

/** اعتبارسنجی و ذخیره‌ی تنظیمات (فقط کلیدهای شناخته‌شده و عددهای صحیح معقول). */
export function saveSettings(db, input) {
  const clean = {};
  for (const group of Object.keys(DEFAULT_SETTINGS)) {
    if (!input?.[group]) continue;
    clean[group] = {};
    for (const key of Object.keys(DEFAULT_SETTINGS[group])) {
      if (!(key in input[group])) continue;
      const n = input[group][key];
      if (!Number.isInteger(n) || n < SETTING_LIMITS.min || n > SETTING_LIMITS.max) {
        throw bad('bad_setting', `مقدار «${group}.${key}» باید عدد صحیح ${SETTING_LIMITS.min} تا ${SETTING_LIMITS.max} باشد.`);
      }
      clean[group][key] = n;
    }
  }
  const merged = deepMerge(getSettings(db), clean);
  db.prepare("INSERT INTO settings(key, value) VALUES ('game', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(merged));
  return merged;
}

export function ensureDailyMissions(db) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM daily_mission_defs').get().n;
  if (n > 0) return;
  const ins = db.prepare('INSERT INTO daily_mission_defs(id, title, kind, target, reward, active) VALUES (?,?,?,?,?,1)');
  for (const m of DEFAULT_DAILY_MISSIONS) ins.run(m.id, m.title, m.kind, m.target, m.reward);
}

export { now };
