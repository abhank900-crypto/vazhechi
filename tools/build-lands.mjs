// مولد مراحل ۱۰۱ تا ۱۰۰۰ (سرزمین‌های ۲ تا ۷).
// اجرا: node tools/build-lands.mjs
// خروجی: data/stages/stages-101-250.json … stages-851-1000.json
// همه‌ی مراحل پیش از نوشتن با همان اعتبارسنج بازی (shared/stage-schema.js) بررسی می‌شوند.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerKey, letterList, canBuild } from '../shared/persian.js';
import { buildGrid, validateStage } from '../shared/stage-schema.js';
import { landOf, LANDS } from '../shared/lands.js';
import { RIDDLES3 } from './riddles3.mjs';
import { TITLE_NOUNS, BOSS_NAMES } from './titles.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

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
const R = rng(20261203);
const shuf = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const pick = (arr) => arr[Math.floor(R() * arr.length)];

import { BANK, VOCAB, LEX_KEYS } from './vocab.mjs';

// ─── مراحل موجود (۱ تا ۱۰۰) برای جلوگیری از تکرار ───
const existing = [];
for (const f of readdirSync(join(ROOT, 'data/stages')).filter((x) => /stages-00|stages-05/.test(x))) {
  existing.push(...JSON.parse(readFileSync(join(ROOT, 'data/stages', f), 'utf8')));
}
const usedRiddleAnswers = new Set();
const poolSigs = new Set();
const sigOf = (tiles) => [...letterList(tiles.join(''))].sort().join('');
for (const s of existing) for (const p of s.parts) {
  if (p.type === 'riddle') usedRiddleAnswers.add(answerKey(p.answers[0]));
  if (p.type === 'letters') poolSigs.add(sigOf(p.letters));
}

// ─── برنامه‌ی مراحل ───
function planFor(id) {
  if (id % 50 === 0) return { kind: 'boss', parts: ['L', 'C', 'R', 'R'] };
  if (id % 25 === 0) return { kind: 'special', parts: ['L', 'C'] };
  if (id % 10 === 0) return { kind: 'combo', parts: Math.floor(id / 10) % 2 ? ['L', 'R'] : ['L', 'C', 'R'] };
  if (id % 2 === 1) return { kind: 'letters', parts: ['L'] };
  return id % 4 === 2 ? { kind: 'riddle', parts: ['R'] } : { kind: 'crossword', parts: ['C'] };
}
const ids = Array.from({ length: 900 }, (_, i) => i + 101);
const needR = ids.reduce((n, id) => n + planFor(id).parts.filter((x) => x === 'R').length, 0);

// ─── چیستان‌ها ───
const handRiddles = [];
{
  const seen = new Set(usedRiddleAnswers);
  for (const line of RIDDLES3.split('\n')) {
    const p = line.split('|').map((x) => x.trim());
    if (p.length < 3 || !p[0]) continue;
    const answers = p[0].split('/').map((x) => x.trim());
    const k = answerKey(answers[0]);
    if (seen.has(k)) continue;
    seen.add(k);
    handRiddles.push({ key: k, question: p[1], answers, hint: p[2] });
  }
  usedRiddleAnswers.clear();
  for (const k of seen) usedRiddleAnswers.add(k);
}
const NUM = ['', '', '', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const defRiddles = [];
{
  const handKeys = new Set(handRiddles.map((h) => h.key));
  const cand = BANK.filter((b) => !usedRiddleAnswers.has(b.key) && !handKeys.has(b.key) && b.n >= 3);
  // واژه‌های کوتاه‌تر آسان‌ترند؛ کمی نویز برای تنوع
  cand.sort((a, b) => (a.n + R() * 2.5) - (b.n + R() * 2.5));
  const TPL = [
    (b) => `${b.clue}. این چیست؟`,
    (b) => `«${b.clue}» — کدام واژه است؟`,
    (b) => `پاسخ را بیاب: ${b.clue}.`,
  ];
  cand.forEach((b, i) => {
    const first = letterList(b.word)[0];
    defRiddles.push({
      key: b.key,
      question: TPL[i % 3](b),
      answers: [b.word],
      hint: `پاسخ ${NUM[b.n]} حرف دارد و با «${first}» آغاز می‌شود.`,
    });
  });
}
// آمیختن: چیستان‌های دست‌نویس در فاصله‌های مساوی میان چیستان‌های تعریفی
const riddleQueue = [];
{
  const total = needR + 20;
  const H = handRiddles; const D = defRiddles;
  let hi = 0; let di = 0;
  for (let i = 0; i < total; i++) {
    const wantHand = hi < H.length && (di >= D.length || (hi / H.length) <= (i / total));
    riddleQueue.push(wantHand ? H[hi++] : D[di++]);
    if (!riddleQueue[riddleQueue.length - 1]) { riddleQueue.pop(); break; }
  }
}
function nextRiddle(banned) {
  for (let i = 0; i < riddleQueue.length; i++) {
    if (banned.has(riddleQueue[i].key)) continue;
    const [r] = riddleQueue.splice(i, 1);
    usedRiddleAnswers.add(r.key);
    return { type: 'riddle', question: r.question, answers: r.answers, hint: r.hint };
  }
  throw new Error('چیستان تمام شد');
}

// ─── کلمه‌سازی ───
const DECOY_LETTERS = ['ک', 'ش', 'م', 'ب', 'ل', 'ج', 'ط', 'ف', 'ز', 'ح', 'گ', 'خ'];
function lettersPart(stageId, landId, tier, hardMode, avoidKeys) {
  const k = landId; // 2..7
  const wantTargets = Math.min(8, [0, 0, 4, 4, 5, 6, 6, 7][k] + (tier === 'boss' ? 1 : hardMode && k < 7 ? 1 : 0));
  let lo = [0, 0, 5, 5, 6, 6, 7, 7][k];
  let hi = Math.min(8, lo + 1);
  if (tier === 'boss') { lo = Math.min(7, lo + 1); hi = 8; }
  const decoyCount = tier === 'boss' ? 2 : k <= 3 ? (R() < 0.25 ? 1 : 0) : k <= 5 ? (R() < 0.7 ? 1 : 0) : 1 + (R() < 0.4 ? 1 : 0);
  for (const mode of ['single', 'union']) for (let widen = 0; widen < 3; widen++) {
    const bases = shuf(VOCAB.filter((v) => v.letters.length >= lo - widen && v.letters.length <= hi + widen && !avoidKeys.has(v.key)));
    for (const base of bases) {
      const options = [];
      if (mode === 'single') options.push([base]);
      else for (const w2 of shuf(VOCAB.filter((v) => v.letters.length <= 5 && v.key !== base.key)).slice(0, 25)) options.push([base, w2]);
      for (const words of options) {
        // چند‌مجموعه‌ی حروف: بیشینه‌ی شمار هر حرف
        const need = new Map();
        for (const w of words) {
          const c = new Map();
          for (const ch of w.letters) c.set(ch, (c.get(ch) || 0) + 1);
          for (const [ch, n] of c) need.set(ch, Math.max(need.get(ch) || 0, n));
        }
        const core = [...need].flatMap(([ch, n]) => Array(n).fill(ch));
        if (core.length > 9 - decoyCount || core.length < 4 || (mode === 'union' && core.length > hi + 1 + widen)) continue;
        const sig = [...core].sort().join('');
        const decoys = shuf(DECOY_LETTERS.filter((d) => !core.includes(d))).slice(0, decoyCount);
        const fullSig = [...core, ...decoys].sort().join('');
        if (poolSigs.has(fullSig)) continue;
        const buildable = VOCAB.filter((v) => !words.includes(v) && canBuild(v.word, core));
        if (words.length + buildable.length < wantTargets) continue;
        const targetWords = words.map((w) => w.word);
        const extra = shuf(buildable).sort((a, b) => (b.letters.length + R()) - (a.letters.length + R()));
        for (const e of extra) { if (targetWords.length >= wantTargets) break; targetWords.push(e.word); }
        if (targetWords.length < 2) continue;
        poolSigs.add(fullSig);
        // چیدن مهره‌ها
        let tiles;
        for (let a = 0; a < 50; a++) {
          tiles = shuf([...core, ...decoys]);
          if (tiles.join('') !== core.join('') && tiles.join('') !== words[0].letters.join('')) break;
        }
        const decoyIdx = [];
        for (const d of decoys) for (let i = tiles.length - 1; i >= 0; i--) if (tiles[i] === d && !decoyIdx.includes(i)) { decoyIdx.push(i); break; }
        const tset = new Set(targetWords.map(answerKey));
        const bonus = VOCAB.filter((v) => !tset.has(v.key) && canBuild(v.word, tiles)).slice(0, 14).map((v) => v.word);
        const targets = targetWords.slice().sort((a, b) => letterList(a).length - letterList(b).length || a.localeCompare(b, 'fa'));
        const part = { type: 'letters', letters: tiles, targets, bonus };
        if (decoyIdx.length) part.decoyIdx = decoyIdx.sort((a, b) => a - b);
        void sig;
        return part;
      }
    }
  }
  throw new Error(`ساخت کلمه‌سازی برای مرحله ${stageId} ناموفق بود`);
}

// ─── جدول متقاطع ───
const cwUse = new Map();
function placements(word, placed) {
  const out = [];
  const wl = letterList(word.word);
  for (const pe of placed) {
    const pl = letterList(pe.answer);
    for (let i = 0; i < pl.length; i++) for (let j = 0; j < wl.length; j++) {
      if (pl[i] !== wl[j]) continue;
      const dir = pe.dir === 'across' ? 'down' : 'across';
      out.push({
        answer: word.word, clue: word.clue, dir,
        row: pe.dir === 'across' ? pe.row - j : pe.row + i,
        col: pe.dir === 'across' ? pe.col + i : pe.col - j,
      });
    }
  }
  return out;
}
function normalize(entries) {
  const minR = Math.min(...entries.map((e) => e.row));
  const minC = Math.min(...entries.map((e) => e.col));
  return entries.map((e) => ({ ...e, row: e.row - minR, col: e.col - minC }));
}
function crosswordPart(stageId, count, avoidKeys) {
  for (const cap of [2, 3, 5]) {
    const avail = BANK.filter((b) => (cwUse.get(b.key) || 0) < cap && !avoidKeys.has(b.key));
    for (let attempt = 0; attempt < 60; attempt++) {
      const pool = shuf(avail).sort((a, b) => ((cwUse.get(a.key) || 0) - (cwUse.get(b.key) || 0)) + (R() - 0.5) * 1.2);
      const seed = pool.find((b) => b.n >= 5 && b.n <= 8);
      if (!seed) break;
      let placed = [{ answer: seed.word, clue: seed.clue, dir: 'across', row: 0, col: 0 }];
      const usedKeys = new Set([seed.key]);
      const usedClues = new Set([seed.clue]);
      for (const w of pool.slice(0, 220)) {
        if (placed.length >= count) break;
        if (usedKeys.has(w.key) || usedClues.has(w.clue)) continue;
        const cands = placements(w, placed).map((c) => normalize([...placed, c]));
        const good = [];
        for (const norm of cands) {
          const g = buildGrid(norm);
          if (!g.errors.length && g.rows <= 10 && g.cols <= 10) good.push({ norm, area: g.rows * g.cols });
        }
        if (!good.length) continue;
        good.sort((a, b) => a.area - b.area);
        placed = good[Math.floor(R() * Math.min(2, good.length))].norm;
        usedKeys.add(w.key); usedClues.add(w.clue);
      }
      if (placed.length >= Math.max(3, count)) {
        for (const e of placed) cwUse.set(answerKey(e.answer), (cwUse.get(answerKey(e.answer)) || 0) + 1);
        placed.sort((a, b) => a.row - b.row || a.col - b.col || (a.dir === 'across' ? -1 : 1));
        return { type: 'crossword', entries: placed };
      }
    }
  }
  throw new Error(`ساخت جدول برای مرحله ${stageId} ناموفق بود`);
}

// ─── عنوان‌ها ───
const titleCounters = {};
function titleFor(landId, type) {
  const nouns = TITLE_NOUNS[landId];
  const key = `${landId}:${type}`;
  const c = (titleCounters[key] = (titleCounters[key] || 0) + 1) - 1;
  const prefixes = {
    L: ['حروفِ', 'واژه‌های', 'برگ‌های', 'ورق‌های'],
    R: ['چیستانِ', 'معمای', 'پرسشِ', 'رازِ'],
    C: ['جدولِ', 'تقاطعِ', 'شبکه‌ی', 'نقشه‌ی واژه‌های'],
    K: ['آزمونِ', 'دیدار در', 'گره‌گشایی در', 'گذر از'],
    S: ['شتاب در', 'مسابقه در', 'بازگشت به', 'جست‌وجوی تند در'],
  }[type];
  const noun = nouns[(c * 7 + (type.charCodeAt(0) % 5)) % nouns.length];
  return `${prefixes[Math.floor(c / nouns.length) % prefixes.length]} ${noun}`;
}

// ─── ساخت ───
const stages = [];
for (const id of ids) {
  const land = landOf(id);
  const plan = planFor(id);
  const hardMode = id > 300;
  const tier = plan.kind === 'boss' ? 'boss' : 'normal';
  const avoid = new Set();
  const parts = [];
  // ابتدا جدول، تا چیستان و کلمه‌سازی با آن برخورد نکنند
  const order = ['C', 'L', 'R'];
  const made = {};
  for (const t of order) {
    const n = plan.parts.filter((x) => x === t).length;
    for (let i = 0; i < n; i++) {
      if (t === 'C') {
        const cnt = Math.min(7, [0, 0, 4, 4, 5, 5, 6, 6][land.id] + (tier === 'boss' ? 1 : 0));
        const p = crosswordPart(id, cnt, avoid);
        p.entries.forEach((e) => avoid.add(answerKey(e.answer)));
        (made.C ||= []).push(p);
      } else if (t === 'L') {
        const p = lettersPart(id, land.id, tier, hardMode, new Set());
        p.targets.forEach((w) => avoid.add(answerKey(w)));
        (made.L ||= []).push(p);
      } else {
        (made.R ||= []).push(nextRiddle(avoid));
      }
    }
  }
  const idx = { L: 0, C: 0, R: 0 };
  for (const t of plan.parts) parts.push(made[t][idx[t]++]);

  let title;
  let difficulty;
  if (plan.kind === 'boss') { title = BOSS_NAMES[id / 50 - 3]; difficulty = 'boss'; }
  else if (plan.kind === 'special') { title = titleFor(land.id, 'S'); difficulty = 'hard'; }
  else if (plan.kind === 'combo') { title = titleFor(land.id, 'K'); difficulty = land.id >= 4 ? 'hard' : 'combo'; }
  else { title = titleFor(land.id, plan.parts[0]); difficulty = hardMode ? 'hard' : 'normal'; }
  const stage = { id, land: land.id, kind: plan.kind, difficulty, title };
  if (plan.kind === 'special') stage.timeLimit = Math.min(600, 360 + land.id * 30);
  stage.parts = parts;
  stages.push(stage);
}

// ─── اعتبارسنجی نهایی ───
let bad = 0;
const fail = (m) => { bad++; console.error(m); };
const rAns = new Set(existing.flatMap((s) => s.parts.filter((p) => p.type === 'riddle').map((p) => answerKey(p.answers[0]))));
for (const s of stages) {
  const errs = validateStage(s);
  const cwKeys = new Set();
  for (const p of s.parts) {
    if (p.type === 'letters') for (const w of [...p.targets, ...(p.bonus || [])]) if (!LEX_KEYS.has(answerKey(w))) errs.push(`«${w}» در فهرست واژگان نیست`);
    if (p.type === 'riddle') {
      const k = answerKey(p.answers[0]);
      if (rAns.has(k)) errs.push(`پاسخ چیستان تکراری: ${p.answers[0]}`);
      rAns.add(k);
    }
    if (p.type === 'crossword') for (const e of p.entries) cwKeys.add(answerKey(e.answer));
  }
  for (const p of s.parts) if (p.type === 'riddle' && cwKeys.has(answerKey(p.answers[0]))) errs.push('پاسخ چیستان با جدول همان مرحله یکی است');
  if (errs.length) fail(`✗ مرحله ${s.id}: ${errs.join(' | ')}`);
}
if (stages.length !== 900) fail(`شمار مراحل ${stages.length} است، نه ۹۰۰`);
if (bad) { console.error(`\n${bad} خطا؛ فایلی نوشته نشد.`); process.exit(1); }

for (const l of LANDS.filter((x) => x.id >= 2)) {
  const part = stages.filter((s) => s.land === l.id);
  const name = `stages-${String(l.from).padStart(3, '0')}-${String(l.to).padStart(3, '0')}.json`;
  writeFileSync(join(ROOT, 'data/stages', name), JSON.stringify(part, null, 1) + '\n', 'utf8');
}
const counts = { letters: 0, crossword: 0, riddle: 0 };
stages.forEach((s) => s.parts.forEach((p) => counts[p.type]++));
console.log(`✓ ${stages.length} مرحله نوشته شد · کلمه‌سازی ${counts.letters} · جدول ${counts.crossword} · چیستان ${counts.riddle}`);
console.log(`  بانک: ${BANK.length} واژه‌ی سرنخ‌دار، ${handRiddles.length} چیستان دست‌نویس، ${defRiddles.length} چیستان تعریفی، ${VOCAB.length} واژه‌ی کلمه‌سازی`);
