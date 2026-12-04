// فقط برای امضای نسخه‌ی مرحله (نه امنیت)
export function createHash() {
  let data = '';
  return { update(s) { data += s; return this; }, digest() { let h1 = 0x811c9dc5, h2 = 0x1b873593; for (let i = 0; i < data.length; i++) { const c = data.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 + c, 2246822519); } return (h1 >>> 0).toString(16).padStart(8, '0').repeat(5) + (h2 >>> 0).toString(16); } };
}
