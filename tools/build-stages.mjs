// مولد مراحل: data/stages/stages-001-050.json را از tools/content.mjs می‌سازد.
// اجرا: node tools/build-stages.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerKey, letterList, canBuild } from '../shared/persian.js';
import { buildGrid, validateStage } from '../shared/stage-schema.js';
import { landOf } from '../shared/lands.js';
import { LEXICON, LEXICON_KEYS, COMMON_KEYS } from './lexicon.mjs';
import { RIDDLES, CROSSWORDS, LETTERS, PLAN } from './content.mjs';
import { placeCrossword } from './crossword-placer.mjs';
import { RIDDLES2, CROSSWORDS2, makePlan2 } from './content2.mjs';

const P2 = makePlan2();
Object.assign(RIDDLES, RIDDLES2);
Object.assign(CROSSWORDS, CROSSWORDS2);
Object.assign(LETTERS, P2.letters);
const PLAN_ALL = [...PLAN, ...P2.plan];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// ─── تولید عدد شبه‌تصادفی قطعی (برای ترتیب حروف) ───
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(arr, seed, avoid) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const r = rng(seed * 101 + attempt);
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (!avoid || a.join('') !== avoid) return a;
  }
  return arr;
}

// ─── بخش کلمه‌سازی ───
function lettersPart(key, stageId) {
  const def = LETTERS[key];
  if (!def) throw new Error(`بخش کلمه‌سازی ${key} تعریف نشده`);
  const core = letterList(def.pool);
  const decoys = def.decoys || [];
  const poolTiles = shuffled([...core, ...decoys], stageId + 7, core.join(''));
  // شاخص decoyها پس از جابه‌جایی: هر decoy را به اولین خانه‌ی هم‌حرف که هنوز برچسب نخورده نسبت می‌دهیم،
  // اما فقط حرفی را decoy می‌دانیم که حتماً در هیچ هدفی لازم نیست (بررسی در اعتبارسنج).
  const decoyIdx = [];
  const used = new Set();
  for (const d of decoys) {
    // از انتها شروع می‌کنیم تا حرف مشترک با هسته به‌اشتباه علامت نخورد
    for (let i = poolTiles.length - 1; i >= 0; i--) {
      if (poolTiles[i] === d && !used.has(i)) { used.add(i); decoyIdx.push(i); break; }
    }
  }
  const targets = def.targets.slice().sort((a, b) => letterList(a).length - letterList(b).length || a.localeCompare(b, 'fa'));
  const targetKeys = new Set(targets.map(answerKey));
  const bonus = LEXICON.filter((w) => {
    const k = answerKey(w);
    return k.length >= 3 && !targetKeys.has(k) && canBuild(w, poolTiles);
  }).slice(0, 14);
  const part = { type: 'letters', letters: poolTiles, targets, bonus };
  if (decoyIdx.length) part.decoyIdx = decoyIdx.sort((a, b) => a - b);
  return part;
}

// ─── جدول ───
function crosswordPart(key) {
  const items = CROSSWORDS[key];
  if (!items) throw new Error(`جدول ${key} تعریف نشده`);
  return { type: 'crossword', entries: placeCrossword(items) };
}

function riddlePart(key) {
  const r = RIDDLES[key];
  if (!r) throw new Error(`چیستان ${key} تعریف نشده`);
  return { type: 'riddle', question: r.question, answers: r.answers, hint: r.hint };
}

// ─── ساخت ───
const stages = [];
for (const [id, title, kind, difficulty, parts, extra] of PLAN_ALL) {
  const stage = {
    id,
    land: landOf(id).id,
    kind,
    difficulty,
    title,
    ...(extra || {}),
    parts: parts.map(([t, key]) => (t === 'L' ? lettersPart(key, id) : t === 'C' ? crosswordPart(key) : riddlePart(key))),
  };
  stages.push(stage);
}

// ─── اعتبارسنجی نهایی (همان بررسی‌های اجرای واقعی + فهرست واژگان) ───
let bad = 0;
const allAnswers = new Map();
for (const s of stages) {
  const errs = validateStage(s);
  for (const [pi, p] of s.parts.entries()) {
    if (p.type === 'letters') {
      for (const w of [...p.targets, ...(p.bonus || [])]) {
        if (!LEXICON_KEYS.has(answerKey(w))) errs.push(`بخش ${pi + 1}: «${w}» در فهرست واژگان نیست`);
      }
      for (const w of p.targets) if (!COMMON_KEYS.has(answerKey(w))) errs.push(`بخش ${pi + 1}: هدف «${w}» جزو واژه‌های رایج نیست`);
    }
    if (p.type === 'riddle') {
      const k = answerKey(p.answers[0]);
      if (allAnswers.has(k)) errs.push(`پاسخ چیستان تکراری با مرحله‌ی ${allAnswers.get(k)}`);
      allAnswers.set(k, s.id);
    }
  }
  if (errs.length) {
    bad++;
    console.error(`✗ مرحله ${s.id} (${s.title}):\n  - ${errs.join('\n  - ')}`);
  }
}
const cwSeen = new Map();
for (const s of stages) for (const p of s.parts) if (p.type === 'crossword') for (const e of p.entries) {
  const k = answerKey(e.answer);
  if (cwSeen.has(k)) { bad++; console.error(`✗ پاسخ جدول «${e.answer}» در مرحله ${s.id} و ${cwSeen.get(k)} تکرار شده`); }
  cwSeen.set(k, s.id);
  if (allAnswers.has(k)) { bad++; console.error(`✗ پاسخ جدول «${e.answer}» (مرحله ${s.id}) با چیستان مرحله ${allAnswers.get(k)} یکی است`); }
}
const poolSeen = new Map();
for (const s of stages) for (const p of s.parts) if (p.type === 'letters') {
  const k = [...letterList(p.letters.join(''))].sort().join('');
  if (poolSeen.has(k)) { bad++; console.error(`✗ حروف مرحله ${s.id} با مرحله ${poolSeen.get(k)} یکی است`); }
  poolSeen.set(k, s.id);
}
if (bad) {
  console.error(`\n${bad} مرحله نامعتبر است؛ فایل نوشته نشد.`);
  process.exit(1);
}

mkdirSync(join(ROOT, 'data/stages'), { recursive: true });
const out = join(ROOT, 'data/stages/stages-001-050.json');
const out2 = join(ROOT, 'data/stages/stages-051-100.json');
writeFileSync(out, JSON.stringify(stages.filter((x) => x.id <= 50), null, 1) + '\n', 'utf8');
writeFileSync(out2, JSON.stringify(stages.filter((x) => x.id > 50), null, 1) + '\n', 'utf8');
const counts = { letters: 0, crossword: 0, riddle: 0 };
stages.forEach((s) => s.parts.forEach((p) => counts[p.type]++));
console.log(`✓ ${stages.length} مرحله معتبر نوشته شد → ${out}`);
console.log(`  بخش‌ها: کلمه‌سازی ${counts.letters} · جدول ${counts.crossword} · چیستان ${counts.riddle}`);
