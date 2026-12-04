// احراز هویت: اعتبارسنجی initData ایتا، نشست امضاشده (HMAC)، ورود مدیر.
//
// ⚠️ وضعیت تأیید: صفحه‌های مستندات رسمی ایتا (developer.eitaa.com) در محیط ساخت باز نشدند.
// الگوریتم زیر همان الگوریتم وب‌اپ‌های تلگرام است (HMAC-SHA256 با کلید مشتق‌شده از توکن ربات)،
// چون SDK ایتا از همان ساختار پیروی می‌کند؛ اما این تطابق «تأییدنشده» است.
// پیش از انتشار، با مستندات رسمی و یک initData واقعی تطبیق دهید (docs/ETAA-INTEGRATION.md).
import { createHmac, timingSafeEqual, randomBytes, scryptSync } from 'node:crypto';
import { unauthorized, forbidden, bad } from './errors.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const eq = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * اعتبارسنجی initData با الگوریتم سازگار با تلگرام.
 * @returns {{id:string,name:string,username:string|null,authDate:number}}
 */
export function verifyInitData(initData, botToken, maxAgeSec, nowSec = Math.floor(Date.now() / 1000)) {
  if (!botToken) throw forbidden('اعتبارسنجی ایتا پیکربندی نشده است (EITAA_BOT_TOKEN).');
  if (typeof initData !== 'string' || initData.length < 10 || initData.length > 4096) throw unauthorized('اطلاعات ورود ایتا نامعتبر است.');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw unauthorized('اطلاعات ورود ایتا نامعتبر است.');
  params.delete('hash');
  const dataCheck = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(dataCheck).digest('hex');
  if (!eq(calc, hash)) throw unauthorized('امضای اطلاعات ورود ایتا معتبر نیست.');
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || nowSec - authDate > maxAgeSec || authDate - nowSec > 300) throw unauthorized('اطلاعات ورود ایتا منقضی شده است؛ برنامه را دوباره باز کنید.');
  let user;
  try { user = JSON.parse(params.get('user') || ''); } catch { user = null; }
  if (!user || user.id === undefined || user.id === null) throw unauthorized('کاربر در اطلاعات ورود نیست.');
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'بازیکن';
  return { id: String(user.id), name, username: user.username || null, authDate };
}

/** ساخت initData امضاشده (فقط برای آزمایش‌ها). */
export function signInitData(fields, botToken) {
  const params = new URLSearchParams(fields);
  const dataCheck = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', createHmac('sha256', secret).update(dataCheck).digest('hex'));
  return params.toString();
}

// ───────────── توکن نشست ─────────────
export function signSession(payload, secret, ttlSec) {
  const body = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  const sig = b64u(createHmac('sha256', secret).update(body).digest());
  return `${body}.${sig}`;
}

export function verifySession(token, secret) {
  if (typeof token !== 'string') return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = b64u(createHmac('sha256', secret).update(body).digest());
  if (!eq(sig, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch { return null; }
}

// ───────────── مدیر ─────────────
// دو راه ورود مدیر: (۱) شناسه‌ی ایتای فهرست ADMIN_IDS پس از ورود عادی، (۲) رمز ADMIN_PASSWORD در صفحه‌ی مستقل /admin.
// هر دو فقط سمت سرور کنترل می‌شوند.
export function isAdminUser(cfg, userId) {
  return cfg.adminIds.has(String(userId));
}

export function checkAdminPassword(cfg, password) {
  if (!cfg.adminPassword) return false;
  if (typeof password !== 'string') return false;
  const salt = 'vazhechi-admin';
  const a = scryptSync(password, salt, 32);
  const b = scryptSync(cfg.adminPassword, salt, 32);
  return timingSafeEqual(a, b);
}

export function signAdminToken(cfg, who) {
  return signSession({ role: 'admin', who }, cfg.sessionSecret + ':admin', 8 * 3600);
}

export function verifyAdminToken(cfg, token) {
  const p = verifySession(token, cfg.sessionSecret + ':admin');
  return p && p.role === 'admin' ? p : null;
}

export const newRequestId = () => randomBytes(12).toString('base64url');

export function requireString(v, name, max = 200) {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad('bad_input', `«${name}» نامعتبر است.`);
  return v;
}
