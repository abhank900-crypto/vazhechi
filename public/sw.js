// سرویس‌ورکر: فقط پوسته‌ی ایستا کش می‌شود؛ هیچ درخواست API (سکه، جایزه، مرحله) هرگز کش نمی‌شود.
const VERSION = 'vazhechi-v2';
const SHELL = ['/', '/css/app.css', '/js/app.js', '/js/api.js', '/js/game.js', '/js/ui.js', '/js/eitaa.js', '/shared/persian.js', '/icons/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin')) return;
  // شبکه اول؛ در صورت قطع اینترنت از کش
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    if (res.ok) caches.open(VERSION).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/'))));
});
