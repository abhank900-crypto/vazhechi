// بانک واژه‌ها و فهرست واژگان کلمه‌سازی (مشترک میان مولد و اعتبارسنج)
import { answerKey, letterList } from '../shared/persian.js';
import { COMMON, LEXICON } from './lexicon.mjs';
import { BANK1 } from './bank1.mjs';
import { BANK2 } from './bank2.mjs';
import { BANK3 } from './bank3.mjs';
import { BANK4 } from './bank4.mjs';
import { BANK5 } from './bank5.mjs';

// ─── بانک واژه‌ها ───
export const BAD = /[ؤئءأإ]/;
export const BANK = [];
{
  const seen = new Set();
  for (const raw of [BANK1, BANK2, BANK3, BANK4, BANK5]) {
    for (const line of raw.split('\n')) {
      const [w, clue] = line.split('|').map((x) => x?.trim());
      if (!w || !clue) continue;
      const key = answerKey(w);
      const n = letterList(w).length;
      if (BAD.test(w) || n < 3 || n > 9 || seen.has(key)) continue;
      seen.add(key);
      BANK.push({ word: w, key, n, clue });
    }
  }
}
// واژگان کلمه‌سازی: واژه‌های رایج قبلی + واژه‌های بانک (۳ تا ۸ حرف، بدون نشانه‌ی ویژه)
export const VOCAB = [];
{
  const seen = new Set();
  for (const w of [...COMMON, ...BANK.map((b) => b.word)]) {
    const key = answerKey(w);
    const n = letterList(w).length;
    if (BAD.test(w) || /\u200c/.test(w) || n < 3 || n > 8 || seen.has(key)) continue;
    seen.add(key);
    VOCAB.push({ word: w, key, letters: letterList(w) });
  }
}
export const VOCAB_KEYS = new Set(VOCAB.map((v) => v.key));
export const LEX_KEYS = new Set([...LEXICON.map(answerKey), ...VOCAB_KEYS]);

