import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { validateStage, buildGrid } from '../shared/stage-schema.js';
import { answerKey } from '../shared/persian.js';
import { LEX_KEYS as LEXICON_KEYS } from '../tools/vocab.mjs';

const dir = new URL('../data/stages/', import.meta.url).pathname;
const stages = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

test('۱۰۰۰ مرحله‌ی کامل هفت سرزمین با شناسه‌های پیوسته و سرزمین درست', async () => {
  const { LANDS } = await import('../shared/lands.js');
  assert.equal(stages.length, 1000);
  const ids = stages.map((s) => s.id).sort((a, b) => a - b);
  for (let i = 0; i < 1000; i++) assert.equal(ids[i], i + 1);
  for (const l of LANDS) {
    const inLand = stages.filter((s) => s.land === l.id);
    assert.equal(inLand.length, l.to - l.from + 1, `سرزمین ${l.id}`);
    assert.ok(inLand.every((s) => s.id >= l.from && s.id <= l.to));
  }
});

test('همه‌ی مراحل از اعتبارسنج می‌گذرند', () => {
  for (const s of stages) assert.deepEqual(validateStage(s), [], `مرحله ${s.id}`);
});

test('هر واژه‌ی کلمه‌سازی (هدف و اضافه) در فهرست گزینش‌شده است', () => {
  for (const s of stages) for (const p of s.parts) if (p.type === 'letters') {
    for (const w of [...p.targets, ...(p.bonus || [])]) assert.ok(LEXICON_KEYS.has(answerKey(w)), `مرحله ${s.id}: ${w}`);
  }
});

test('جدول‌ها: بدون کلمه‌ی ناخواسته و کاملاً متصل', () => {
  for (const s of stages) for (const p of s.parts) if (p.type === 'crossword') {
    assert.deepEqual(buildGrid(p.entries).errors, [], `مرحله ${s.id}`);
  }
});

test('چیستان‌ها: پاسخ تکراری میان مراحل نیست', () => {
  const seen = new Set();
  for (const s of stages) for (const p of s.parts) if (p.type === 'riddle') {
    const k = answerKey(p.answers[0]);
    assert.ok(!seen.has(k), `پاسخ تکراری ${p.answers[0]}`);
    seen.add(k);
  }
});

test('رئیس هر ۵۰ مرحله، مرحله‌ی زمان‌دار در دیگر مضرب‌های ۲۵، داستان هر ۲۵ مرحله', async () => {
  const { CHAPTERS } = await import('../shared/lands.js');
  for (let id = 50; id <= 1000; id += 50) assert.equal(stages.find((s) => s.id === id).kind, 'boss', `رئیس ${id}`);
  for (let id = 25; id <= 975; id += 50) assert.ok(stages.find((s) => s.id === id).timeLimit > 0, `زمان‌دار ${id}`);
  assert.ok(CHAPTERS[1]);
  for (let id = 25; id <= 1000; id += 25) assert.ok(CHAPTERS[id]?.title && CHAPTERS[id]?.text, `بخش داستانی ${id}`);
  assert.equal(stages.filter((s) => s.kind === 'combo').length >= 8, true);
});

test('جدول‌ها و چیستان‌ها: در ۱۰۰ مرحله‌ی اول بدون تکرار؛ پس از آن هر واژه‌ی جدول حداکثر دو بار و هرگز هم‌زمان با چیستان همان مرحله؛ حروف هیچ دو مرحله‌ی کلمه‌سازی یکی نیست', () => {
  const seen = new Set();
  const pools = new Set();
  const cwCount = new Map();
  const riddleKeys = new Set();
  for (const s of stages) for (const p of s.parts) {
    if (p.type === 'riddle') {
      const k = answerKey(p.answers[0]);
      assert.ok(!riddleKeys.has(k), `تکرار ${k}`);
      riddleKeys.add(k);
      if (s.id <= 100) seen.add(k);
    }
  }
  for (const s of stages) for (const p of s.parts) {
    if (p.type === 'crossword') for (const e of p.entries) {
      const k = answerKey(e.answer);
      if (s.id <= 100) assert.ok(!seen.has(k), `تکرار جدول ${e.answer}`);
      if (s.id > 100) {
        cwCount.set(k, (cwCount.get(k) || 0) + 1);
        assert.ok(cwCount.get(k) <= 2, `واژه‌ی جدول بیش از حد تکرار شده: ${e.answer}`);
      }
      if (s.id <= 100) seen.add(k);
    }
    if (p.type === 'riddle' && s.parts.some((q) => q.type === 'crossword' && q.entries.some((e) => answerKey(e.answer) === answerKey(p.answers[0])))) assert.fail(`چیستان و جدول هم‌پاسخ در مرحله‌ی ${s.id}`);
    if (p.type === 'letters') { const k = [...answerKey(p.letters.join(''))].sort().join(''); assert.ok(!pools.has(k), `حروف تکراری مرحله ${s.id}`); pools.add(k); }
  }
});

test('دشواری به‌تدریج بالا می‌رود و رئیس در مرحله‌ی ۵۰ است', () => {
  const rank = { normal: 0, combo: 1, hard: 2, boss: 3 };
  const firstHard = stages.find((s) => s.difficulty === 'hard').id;
  assert.ok(firstHard > 20);
  assert.equal(stages.find((s) => s.id === 50).kind, 'boss');
  assert.ok(stages.filter((s) => s.id <= 20).every((s) => rank[s.difficulty] <= 1));
});

test('اعتبارسنج مرحله‌ی خراب را رد می‌کند', () => {
  const bad1 = structuredClone(stages[0]);
  bad1.parts[0].targets.push('کتاب'); // با حروف «دریا» ساخته نمی‌شود
  assert.ok(validateStage(bad1).length > 0);
  const bad2 = structuredClone(stages.find((s) => s.kind === 'crossword'));
  bad2.parts[0].entries[0].answer = 'آب'; // کوتاه‌تر از ۳ حرف
  assert.ok(validateStage(bad2).length > 0);
  // تضاد حرف در خانه‌ی مشترک
  const conflict = buildGrid([
    { answer: 'کتاب', dir: 'across', row: 0, col: 0, clue: 'x' },
    { answer: 'مداد', dir: 'down', row: 0, col: 1, clue: 'y' },
  ]);
  assert.ok(conflict.errors.length > 0);
  // دو کلمه‌ی چسبیده → کلمه‌ی ناخواسته
  const glued = buildGrid([
    { answer: 'کتاب', dir: 'across', row: 0, col: 0, clue: 'x' },
    { answer: 'مرد', dir: 'across', row: 1, col: 0, clue: 'y' },
  ]);
  assert.ok(glued.errors.length > 0);
  assert.ok(validateStage({}).length > 0);
});
