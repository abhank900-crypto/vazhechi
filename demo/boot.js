// پیش از اجرای رابط: fetch مربوط به /api/* را به «سرور» داخل مرورگر وصل می‌کند.
import { createDemoApi } from './api.js';

const api = createDemoApi();
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!/^\/api\//.test(url)) return realFetch(input, init);
  const r = api.handle((init.method || 'GET').toUpperCase(), url, init.body, init.headers || {});
  return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'Content-Type': 'application/json' } });
};
window.__VZ_DEMO = api;
