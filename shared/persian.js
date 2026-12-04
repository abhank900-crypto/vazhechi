// نرمال‌سازی متن فارسی — این فایل هم در سرور و هم در مرورگر استفاده می‌شود.
// هیچ وابستگی بیرونی ندارد.

const INVISIBLES = /[​-‏‪-‮⁦-⁩﻿]/g; // نیم‌فاصله (200c) هم حذف می‌شود
const DIACRITICS = /[ً-ٰٟـۖ-ۭ]/g; // اعراب، کشیده، علائم قرآنی

/**
 * یکسان‌سازی حروف عربی/فارسی، حذف اعراب و نویسه‌های نامرئی (نیم‌فاصله و ...).
 * فاصله‌ها و علائم نگارشی دست‌نخورده می‌مانند.
 */
export function normalizeText(input) {
  let s = String(input ?? '').normalize('NFKC'); // آ را هم به‌صورت یک نویسه ترکیب می‌کند
  s = s
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[أإٱ]/g, 'ا');
  s = s.replace(DIACRITICS, '').replace(INVISIBLES, '');
  return s;
}

/**
 * کلید مقایسه‌ی پاسخ: فقط حروف، بدون فاصله، نیم‌فاصله و علائم نگارشی.
 * «تخم مرغ»، «تخم‌مرغ» و «تخممرغ!» همگی یک کلید دارند.
 */
export function answerKey(input) {
  return Array.from(normalizeText(input))
    .filter((ch) => /\p{L}/u.test(ch))
    .join('');
}

/** فهرست حروف یک کلمه (هر نویسه یک حرف؛ «آ» یک حرف جداست). */
export function letterList(input) {
  return Array.from(answerKey(input));
}

export function countLetters(list) {
  const m = new Map();
  for (const c of list) m.set(c, (m.get(c) || 0) + 1);
  return m;
}

/** آیا کلمه را می‌توان دقیقاً با شمارش حروف از «مجموعه‌ی حروف» ساخت؟ */
export function canBuild(word, pool) {
  const need = countLetters(letterList(word));
  const have = countLetters(pool.flatMap((t) => letterList(t)));
  for (const [c, n] of need) if ((have.get(c) || 0) < n) return false;
  return need.size > 0;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function toFa(n) {
  return String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}
