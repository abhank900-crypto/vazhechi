// پل ایتا. فقط قابلیت‌هایی که در زمان اجرا واقعاً وجود دارند استفاده می‌شوند (feature detection)؛
// هیچ تابع یا API فرضی‌ای صدا زده نمی‌شود. وضعیت تطبیق با مستندات رسمی: docs/ETAA-INTEGRATION.md

export function sdk() {
  return (typeof window !== 'undefined' && window.Eitaa && window.Eitaa.WebApp) || null;
}

/** بارگذاری اسکریپت SDK از آدرسی که مدیر سرور در EITAA_SDK_URL تنظیم کرده؛ بدون آدرس هیچ کاری نمی‌کند. */
export function loadSdk(url) {
  if (!url || sdk()) return Promise.resolve(!!sdk());
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = url;
    s.async = true;
    const done = (ok) => { clearTimeout(t); resolve(ok && !!sdk()); };
    const t = setTimeout(() => done(false), 5000);
    s.onload = () => done(true);
    s.onerror = () => done(false);
    document.head.appendChild(s);
  });
}

export function initDataString() {
  const w = sdk();
  return w && typeof w.initData === 'string' ? w.initData : '';
}

export function readyAndExpand() {
  const w = sdk();
  if (!w) return;
  try { if (typeof w.ready === 'function') w.ready(); } catch { /* ignore */ }
  try { if (typeof w.expand === 'function') w.expand(); } catch { /* ignore */ }
}

/** باز کردن لینک کانال. اگر SDK متد openLink داشته باشد از آن، وگرنه پنجره‌ی جدید مرورگر. */
export function openLink(url) {
  const w = sdk();
  if (w && typeof w.openLink === 'function') {
    try { w.openLink(url); return 'sdk'; } catch { /* به حالت عادی برمی‌گردیم */ }
  }
  window.open(url, '_blank', 'noopener');
  return 'browser';
}

export const insideEitaa = () => !!initDataString();
