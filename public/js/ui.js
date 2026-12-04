// ابزارهای رابط: فرار از HTML، اعلان، مودال.
import { toFa } from '/shared/persian.js';

export const fa = toFa;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(msg, kind = '', ms = 2600) {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .25s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }, ms);
}

let modalSeq = 0;
/** مودال پایین‌صفحه. html محتوای امن‌شده (esc شده) است. promise با مقدار data-act دکمه‌ی انتخاب‌شده پر می‌شود. */
export function sheet(html, { dismissible = true } = {}) {
  const root = document.getElementById('modal-root');
  const id = ++modalSeq;
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'overlay';
    ov.dataset.id = id;
    ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    const close = (v) => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape' && dismissible) close(null); };
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', (e) => {
      if (e.target === ov && dismissible) return close(null);
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) close(b.dataset.act);
    });
    root.appendChild(ov);
    const first = ov.querySelector('[data-autofocus]') || ov.querySelector('button');
    first && first.focus({ preventScroll: true });
  });
}

export const confirmSheet = ({ title, body, ok = 'تأیید', cancel = 'انصراف', danger = false }) =>
  sheet(`<h2>${esc(title)}</h2><div class="muted">${body}</div>
    <div class="actions"><button class="btn ${danger ? 'btn-danger' : 'btn-gold'}" data-act="ok" data-autofocus>${esc(ok)}</button>
    <button class="btn btn-ghost" data-act="no">${esc(cancel)}</button></div>`).then((v) => v === 'ok');

export function timeAgo(ms) {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return 'چند لحظه پیش';
  if (s < 3600) return `${fa(Math.floor(s / 60))} دقیقه پیش`;
  if (s < 86400) return `${fa(Math.floor(s / 3600))} ساعت پیش`;
  return `${fa(Math.floor(s / 86400))} روز پیش`;
}

export function fmtDateTime(ms) {
  return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' }).format(new Date(ms));
}

export function fmtCountdown(ms) {
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${fa(h)} ساعت و ${fa(m)} دقیقه` : `${fa(m)} دقیقه`;
}

export const ICONS = {
  home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
  map: '<svg viewBox="0 0 24 24"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/></svg>',
  gift: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v7h14v-7M12 8v12"/><path d="M12 8c-2 0-4-1-4-3s3-2 4 3zM12 8c2 0 4-1 4-3s-3-2-4 3z"/></svg>',
  shop: '<svg viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 016 0v2"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="3"/><path d="M16 13h2M3 10h18"/></svg>',
  trophy: '<svg viewBox="0 0 24 24"><path d="M8 4h8v6a4 4 0 01-8 0z"/><path d="M8 6H4v1a4 4 0 004 4M16 6h4v1a4 4 0 01-4 4"/><path d="M12 14v4M8 21h8M9 18h6"/></svg>',
  user: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
};

// ───────────── عکس پروفایل ─────────────
export const AVATAR_EMOJI = ['🦊', '🐼', '🦁', '🐯', '🐸', '🦉', '🐧', '🦄', '🐙', '🦋', '🐲', '🚀', '🌟', '🎩', '📚', '🧙'];
const AV_GRAD = [['#ff9a5a', '#ff5e7e'], ['#7be0c3', '#3ba3e8'], ['#ffd36b', '#ff9a3d'], ['#b79bff', '#6c5ce7'], ['#8be28b', '#2fb36d'], ['#7fd1ff', '#4f6bff'], ['#ff9ad5', '#b455ff'], ['#ffe27a', '#f2994a']];

/** آواتار: عکس بارگذاری‌شده، یا ایموجی آماده، یا حرف اول نام. فقط کلاس/اندازه‌ی مطمئن در HTML می‌آید. */
export function avatarHTML(u, size = 44) {
  const px = Math.max(24, Math.min(160, Number(size) || 44));
  const base = `style="--s:${px}px"`;
  if (u?.avatarUrl && /^(\/avatar\/[0-9a-f]{24}\.jpg(\?v=\d+)?|data:image\/jpeg;base64,[A-Za-z0-9+/=]+)$/.test(u.avatarUrl)) {
    return `<span class="av" ${base}><img src="${esc(u.avatarUrl)}" alt="" loading="lazy" decoding="async"></span>`;
  }
  const m = /^preset:(\d+)$/.exec(u?.avatar || '');
  const n = m ? Number(m[1]) : 0;
  const idx = n >= 1 && n <= AVATAR_EMOJI.length ? n - 1 : -1;
  const [c1, c2] = AV_GRAD[(idx >= 0 ? idx : [...(u?.name || '؟')].length) % AV_GRAD.length];
  const glyph = idx >= 0 ? AVATAR_EMOJI[idx] : esc([...String(u?.name || '؟')][0] || '؟');
  return `<span class="av ${idx >= 0 ? 'emo' : 'ltr'}" style="--s:${px}px;--c1:${c1};--c2:${c2}">${glyph}</span>`;
}

/** کوچک‌سازی عکس گالری به مربع ۲۰۰×۲۰۰ JPEG (حدود ۱۰ تا ۲۵ کیلوبایت) پیش از ارسال. */
export function fileToAvatarDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('فقط فایل عکس انتخاب کن.'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('عکس خیلی بزرگ است (حداکثر ۱۵ مگابایت).'));
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('خواندن عکس ممکن نشد.'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('این عکس قابل نمایش نیست.'));
      img.onload = () => {
        const S = 200; const c = document.createElement('canvas'); c.width = c.height = S;
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
        const side = Math.min(img.width, img.height);
        g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, S, S);
        let q = 0.85; let out = c.toDataURL('image/jpeg', q);
        while (out.length > 70000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

/** بارش کاغذرنگی کوتاه برای جشن‌ها. */
export function confetti(n = 70) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  const cols = ['#ffb300', '#ff5e7e', '#6c5ce7', '#2fb36d', '#3ba3e8', '#ff9a3d'];
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.style.cssText = `--x:${Math.random() * 100}vw;--d:${1.6 + Math.random() * 1.6}s;--w:${6 + Math.random() * 6}px;--r:${Math.random() * 720 - 360}deg;--dx:${Math.random() * 120 - 60}px;background:${cols[i % cols.length]};animation-delay:${Math.random() * .5}s`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 4200);
}
