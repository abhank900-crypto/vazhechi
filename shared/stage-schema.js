// اعتبارسنجی ساختار و محتوای مراحل + ساخت جدول کلمات متقاطع.
// در سرور (پنل مدیریت)، ابزارهای ساخت و آزمایش‌ها استفاده می‌شود.

import { answerKey, letterList, canBuild } from './persian.js';
import { landOf } from './lands.js';

export const KINDS = ['letters', 'crossword', 'riddle', 'combo', 'special', 'boss'];
export const DIFFICULTIES = ['normal', 'combo', 'hard', 'boss'];
export const PART_TYPES = ['letters', 'crossword', 'riddle'];

const MAX_GRID = 12;

/** جدول متقاطع را از روی ورودی‌ها می‌سازد و خطاها را برمی‌گرداند. */
export function buildGrid(entries) {
  const errors = [];
  const cells = new Map(); // "r,c" -> letter
  const owners = new Map(); // "r,c" -> [entryIdx]
  let rows = 0;
  let cols = 0;
  const info = entries.map((en, idx) => {
    const letters = letterList(en.answer);
    const dr = en.dir === 'down' ? 1 : 0;
    const dc = en.dir === 'across' ? 1 : 0;
    const pos = letters.map((_, i) => [en.row + dr * i, en.col + dc * i]);
    pos.forEach(([r, c], i) => {
      const k = `${r},${c}`;
      if (cells.has(k) && cells.get(k) !== letters[i]) {
        errors.push(`تضاد حرف در خانه‌ی (${r + 1}،${c + 1}) میان دو کلمه`);
      }
      cells.set(k, letters[i]);
      owners.set(k, [...(owners.get(k) || []), idx]);
      rows = Math.max(rows, r + 1);
      cols = Math.max(cols, c + 1);
    });
    return { idx, letters, pos, len: letters.length };
  });

  // هر رشته‌ی ≥۲ حرفی پیوسته باید دقیقاً یک کلمه‌ی تعریف‌شده باشد (بدون کلمه‌ی ناخواسته)
  const sig = (dir, r, c, len) => `${dir}:${r}:${c}:${len}`;
  const declared = new Set(entries.map((en, i) => sig(en.dir, en.row, en.col, info[i].len)));
  const found = new Set();
  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      if (!cells.has(`${r},${c}`)) { c++; continue; }
      let e = c;
      while (cells.has(`${r},${e + 1}`)) e++;
      if (e - c + 1 >= 2) found.add(sig('across', r, c, e - c + 1));
      c = e + 1;
    }
  }
  for (let c = 0; c < cols; c++) {
    let r = 0;
    while (r < rows) {
      if (!cells.has(`${r},${c}`)) { r++; continue; }
      let e = r;
      while (cells.has(`${e + 1},${c}`)) e++;
      if (e - r + 1 >= 2) found.add(sig('down', r, c, e - r + 1));
      r = e + 1;
    }
  }
  for (const s of found) if (!declared.has(s)) errors.push('کلمه‌ی ناخواسته در جدول ساخته شده یا دو کلمه پشت هم چسبیده‌اند');
  for (const s of declared) if (!found.has(s)) errors.push('یکی از کلمه‌ها با کلمه‌ی هم‌جهت خود چسبیده است');

  // اتصال: همه‌ی کلمه‌ها باید از راه خانه‌های مشترک به هم وصل باشند
  const parent = entries.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const list of owners.values()) for (let i = 1; i < list.length; i++) parent[find(list[i])] = find(list[0]);
  if (new Set(entries.map((_, i) => find(i))).size > 1) errors.push('همه‌ی کلمه‌های جدول باید به هم متصل باشند');

  // شماره‌گذاری خانه‌های شروع (به ترتیب سطر و ستون)
  const starts = [...new Set(entries.map((en) => `${en.row},${en.col}`))]
    .map((k) => k.split(',').map(Number))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const numOf = new Map(starts.map(([r, c], i) => [`${r},${c}`, i + 1]));
  const numbered = entries.map((en) => numOf.get(`${en.row},${en.col}`));
  return { rows, cols, cells, info, errors: [...new Set(errors)], numbers: numbered };
}

function isNonEmptyStr(x, min = 1) {
  return typeof x === 'string' && x.trim().length >= min;
}

function validateLetters(part, e, p) {
  if (!Array.isArray(part.letters) || part.letters.length < 4 || part.letters.length > 9)
    return e(`${p}: تعداد حروف باید ۴ تا ۹ باشد`);
  const tiles = part.letters.map((t) => letterList(t));
  if (tiles.some((t) => t.length !== 1)) return e(`${p}: هر خانه‌ی حروف باید دقیقاً یک حرف باشد`);
  const pool = part.letters;
  if (!Array.isArray(part.targets) || part.targets.length < 2 || part.targets.length > 8)
    return e(`${p}: تعداد کلمه‌های هدف باید ۲ تا ۸ باشد`);
  const seen = new Set();
  const decoySet = new Set(part.decoyIdx || []);
  const core = pool.filter((_, i) => !decoySet.has(i));
  for (const w of part.targets) {
    const k = answerKey(w);
    if (k.length < 3) e(`${p}: کلمه‌ی «${w}» کوتاه‌تر از ۳ حرف است`);
    if (seen.has(k)) e(`${p}: کلمه‌ی هدف تکراری «${w}»`);
    seen.add(k);
    if (!canBuild(w, pool)) e(`${p}: «${w}» با حروف داده‌شده ساخته نمی‌شود`);
    else if (!canBuild(w, core)) e(`${p}: «${w}» به حرف اضافه (decoy) نیاز دارد`);
  }
  const bonusSeen = new Set();
  for (const w of part.bonus || []) {
    const k = answerKey(w);
    if (seen.has(k)) e(`${p}: کلمه‌ی اضافه «${w}» با هدف یکی است`);
    if (bonusSeen.has(k)) e(`${p}: کلمه‌ی اضافه‌ی تکراری «${w}»`);
    bonusSeen.add(k);
    if (k.length < 3) e(`${p}: کلمه‌ی اضافه‌ی «${w}» کوتاه‌تر از ۳ حرف است`);
    if (!canBuild(w, pool)) e(`${p}: کلمه‌ی اضافه‌ی «${w}» با حروف داده‌شده ساخته نمی‌شود`);
  }
  for (const i of part.decoyIdx || []) {
    if (!Number.isInteger(i) || i < 0 || i >= pool.length) e(`${p}: شاخص decoy نامعتبر است`);
  }
}

function validateCrossword(part, e, p) {
  if (!Array.isArray(part.entries) || part.entries.length < 3 || part.entries.length > 8)
    return e(`${p}: تعداد کلمه‌های جدول باید ۳ تا ۸ باشد`);
  let local = 0;
  const le = (m) => { local++; e(m); };
  for (const [i, en] of part.entries.entries()) {
    const q = `${p} کلمه ${i + 1}`;
    if (!['across', 'down'].includes(en?.dir)) le(`${q}: جهت باید across یا down باشد`);
    if (!Number.isInteger(en?.row) || !Number.isInteger(en?.col) || en.row < 0 || en.col < 0) le(`${q}: مختصات نامعتبر`);
    if (!isNonEmptyStr(en?.clue, 3)) le(`${q}: سرنخ خالی است`);
    const len = answerKey(en?.answer).length;
    if (len < 3 || len > 9) le(`${q}: طول پاسخ باید ۳ تا ۹ حرف باشد`);
  }
  if (local === 0) {
    const g = buildGrid(part.entries);
    g.errors.forEach((m) => e(`${p}: ${m}`));
    if (g.rows > MAX_GRID || g.cols > MAX_GRID) e(`${p}: ابعاد جدول از ${MAX_GRID} بیشتر است`);
    const answers = part.entries.map((en) => answerKey(en.answer));
    if (new Set(answers).size !== answers.length) e(`${p}: پاسخ تکراری در جدول`);
  }
}

function validateRiddle(part, e, p) {
  if (!isNonEmptyStr(part.question, 8)) e(`${p}: متن چیستان بسیار کوتاه است`);
  if (!Array.isArray(part.answers) || part.answers.length < 1 || part.answers.length > 10)
    return e(`${p}: باید ۱ تا ۱۰ پاسخ معتبر وجود داشته باشد`);
  const keys = part.answers.map(answerKey);
  if (keys.some((k) => k.length < 2)) e(`${p}: پاسخ‌ها باید حداقل ۲ حرف باشند`);
  if (part.hint !== undefined && !isNonEmptyStr(part.hint, 3)) e(`${p}: راهنمای چیستان نامعتبر است`);
}

/**
 * @returns {string[]} فهرست خطاها (خالی یعنی معتبر)
 */
export function validateStage(stage) {
  const errs = [];
  const e = (m) => errs.push(m);
  if (!stage || typeof stage !== 'object') return ['ساختار مرحله نامعتبر است'];
  if (!Number.isInteger(stage.id) || stage.id < 1 || stage.id > 1000) e('شناسه‌ی مرحله باید عدد صحیح ۱ تا ۱۰۰۰ باشد');
  else if (stage.land !== landOf(stage.id).id) e(`سرزمین مرحله باید ${landOf(stage.id).id} باشد`);
  if (!KINDS.includes(stage.kind)) e('نوع مرحله نامعتبر است');
  if (!DIFFICULTIES.includes(stage.difficulty)) e('سطح دشواری نامعتبر است');
  if (!isNonEmptyStr(stage.title, 2)) e('عنوان مرحله خالی است');
  if (stage.timeLimit !== undefined && (!Number.isInteger(stage.timeLimit) || stage.timeLimit < 20 || stage.timeLimit > 1800))
    e('محدودیت زمان باید عدد صحیح ۲۰ تا ۱۸۰۰ ثانیه باشد');
  if (!Array.isArray(stage.parts) || stage.parts.length < 1 || stage.parts.length > 5) {
    e('تعداد بخش‌های مرحله باید ۱ تا ۵ باشد');
    return errs;
  }
  const single = ['letters', 'crossword', 'riddle'];
  if (single.includes(stage.kind)) {
    if (stage.parts.length !== 1 || stage.parts[0].type !== stage.kind) e('مرحله‌ی ساده باید دقیقاً یک بخش هم‌نوع داشته باشد');
  } else if (stage.parts.length < 2) e('مرحله‌ی ترکیبی/ویژه/رئیس حداقل ۲ بخش لازم دارد');
  if (stage.kind === 'boss' && stage.difficulty !== 'boss') e('مرحله‌ی رئیس باید دشواری boss داشته باشد');
  if (stage.kind === 'combo' && stage.difficulty !== 'combo' && stage.difficulty !== 'hard') e('مرحله‌ی ترکیبی باید دشواری combo یا hard داشته باشد');
  stage.parts.forEach((part, i) => {
    const p = `بخش ${i + 1}`;
    if (!PART_TYPES.includes(part?.type)) return e(`${p}: نوع بخش نامعتبر است`);
    if (part.type === 'letters') validateLetters(part, e, p);
    if (part.type === 'crossword') validateCrossword(part, e, p);
    if (part.type === 'riddle') validateRiddle(part, e, p);
  });
  return errs;
}
