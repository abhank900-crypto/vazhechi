// اعتبارسنجی عکس پروفایل: فقط JPEG (کلاینت پیش از ارسال آن را کوچک و بازنویسی می‌کند)
export const AVATAR_PRESETS = 16;
export const AVATAR_MAX_BYTES = 60 * 1024;

/** @returns {{bytes: Uint8Array, b64: string} | null} */
export function parseJpegDataUrl(str) {
  if (typeof str !== 'string') return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(str);
  if (!m || m[1].length > Math.ceil(AVATAR_MAX_BYTES * 4 / 3) + 8) return null;
  let bin;
  try { bin = atob(m[1]); } catch { return null; }
  if (bin.length < 200 || bin.length > AVATAR_MAX_BYTES) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // امضای JPEG در ابتدا (FFD8FF) و انتها (FFD9)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null;
  return { bytes, b64: m[1] };
}
