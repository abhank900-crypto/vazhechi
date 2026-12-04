// کلاینت API: نشست، مدیریت خطا و تلاش دوباره‌ی امن.
const KEY = 'vazhechi.session';

export class ApiError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra);
  }
}

let token = null;
let onUnauthorized = () => {};

export function loadToken() {
  try { token = localStorage.getItem(KEY); } catch { token = null; }
  return token;
}
export function setToken(t) {
  token = t;
  try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* حافظه در دسترس نیست؛ نشست فقط در همین صفحه می‌ماند */ }
}
export const hasToken = () => !!token;
export function setUnauthorizedHandler(fn) { onUnauthorized = fn; }

/** newId: شناسه‌ی یکتای عملیات‌های مالی (برای جلوگیری از ثبت چندباره). */
export function newId() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return 'p' + [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{retries?:number, auth?:boolean, token?:string}} opts
 * عملیات‌های مالی فقط با شناسه‌ی یکتا امن‌اند؛ پس تلاش دوباره فقط برای خطای شبکه و GET/عملیات idempotent.
 */
export async function api(method, path, body, opts = {}) {
  const retries = opts.retries ?? (method === 'GET' ? 2 : 0);
  let attempt = 0;
  for (;;) {
    let res;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 15000);
      res = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...((opts.token || token) ? { Authorization: `Bearer ${opts.token || token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
      });
      clearTimeout(timer);
    } catch {
      if (attempt++ < retries) { await sleep(500 * attempt); continue; }
      throw new ApiError(0, 'network', 'اتصال به سرور برقرار نشد. اینترنت خود را بررسی کنید.');
    }
    let json = {};
    try { json = await res.json(); } catch { /* پاسخ غیر JSON */ }
    if (res.ok) return json;
    if (res.status === 401 && opts.auth !== false) onUnauthorized();
    if (res.status >= 500 && attempt++ < retries) { await sleep(600 * attempt); continue; }
    throw new ApiError(res.status, json.error || 'error', json.message || 'خطایی رخ داد.', { need: json.need, have: json.have });
  }
}

export const get = (p, o) => api('GET', p, undefined, o);
export const post = (p, b = {}, o) => api('POST', p, b, o);

export function reportError(message, detail) {
  try { api('POST', '/api/client-error', { message: String(message).slice(0, 300), detail: String(detail || '').slice(0, 1500) }, { auth: false, retries: 0 }).catch(() => {}); } catch { /* ignore */ }
}
