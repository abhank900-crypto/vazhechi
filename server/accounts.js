// حساب کاربری با نام و رمز عبور (ثبت‌نام/ورود). رمز هرگز ذخیره نمی‌شود؛ فقط هش scrypt با salt تصادفی.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { now } from './db.js';
import { bad, conflict, unauthorized } from './errors.js';
import { upsertUser, getUser } from './economy.js';

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;

/** کلید یکتای نام: یکسان‌سازی ی/ک عربی، حروف کوچک، فاصله‌ی تکراری. */
export function nameKey(name) {
  return String(name ?? '').normalize('NFKC').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/\s+/g, ' ').trim().toLowerCase();
}
export const userIdFor = (name) => 'u_' + createHash('sha256').update(nameKey(name)).digest('hex').slice(0, 20);

export function checkName(name) {
  if (typeof name !== 'string') throw bad('bad_name', 'نام را وارد کنید.');
  const n = name.replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 32) throw bad('bad_name', 'نام باید ۲ تا ۳۲ نویسه باشد.');
  if (!/^[\p{L}\p{N} _.\-‌]+$/u.test(n)) throw bad('bad_name', 'نام فقط می‌تواند حرف، عدد، فاصله، «_»، «-» و «.» داشته باشد.');
  return n;
}
export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) throw bad('bad_password', `رمز عبور باید حداقل ${PASSWORD_MIN} نویسه باشد.`);
  if (pw.length > PASSWORD_MAX) throw bad('bad_password', `رمز عبور حداکثر ${PASSWORD_MAX} نویسه است.`);
  return pw;
}

const hashPw = (pw, salt) => scryptSync(pw.normalize('NFKC'), salt, 32).toString('hex');
const DUMMY_SALT = randomBytes(16).toString('hex');

export function register(db, { name, password }) {
  const display = checkName(name);
  checkPassword(password);
  const key = nameKey(display);
  const id = userIdFor(display);
  const salt = randomBytes(16).toString('hex');
  const hash = hashPw(password, salt);
  // پردازش همزمان نیست (یک رشته‌ی Node)؛ قید UNIQUE روی name_key هم پشتوانه‌ی پایگاه داده است.
  if (db.prepare('SELECT 1 FROM credentials WHERE name_key = ?').get(key)) throw conflict('name_taken', 'این نام قبلاً ثبت شده است؛ نام دیگری انتخاب کنید یا وارد شوید.');
  upsertUser(db, { id, name: display, username: null, source: 'password' });
  db.prepare('INSERT INTO credentials(user_id, name_key, salt, hash, created_at) VALUES (?,?,?,?,?)').run(id, key, salt, hash, now());
  return getUser(db, id);
}

/** ورود؛ برای نام ناموجود هم همان هزینه‌ی محاسبه را می‌پردازد و همان پیام را می‌دهد. */
export function login(db, { name, password }) {
  const key = nameKey(typeof name === 'string' ? name : '');
  const pw = typeof password === 'string' ? password.slice(0, 200) : '';
  const row = key ? db.prepare('SELECT user_id, salt, hash FROM credentials WHERE name_key = ?').get(key) : null;
  const calc = Buffer.from(hashPw(pw, row ? row.salt : DUMMY_SALT), 'hex');
  const ok = row && timingSafeEqual(calc, Buffer.from(row.hash, 'hex'));
  if (!ok) throw unauthorized('نام یا رمز عبور نادرست است.');
  upsertUser(db, { id: row.user_id, name: getUser(db, row.user_id).name, username: null, source: 'password' });
  return getUser(db, row.user_id);
}

export function removeCredentials(db, userId) {
  db.prepare('DELETE FROM credentials WHERE user_id = ?').run(userId);
}
