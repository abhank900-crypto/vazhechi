// ذخیره‌ی مراحل + موتور بازی سمت سرور.
// پاسخ‌های درست هرگز به مرورگر ارسال نمی‌شوند مگر پس از حل (یا پس از خرید راهنمای مربوطه).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { answerKey, letterList, canBuild } from '../shared/persian.js';
import { buildGrid, validateStage } from '../shared/stage-schema.js';
import { LANDS, landOf } from '../shared/lands.js';
import { tx, now } from './db.js';
import { bad, conflict, forbidden, notFound } from './errors.js';
import * as eco from './economy.js';

// ───────────── ذخیره‌ی مراحل ─────────────
export const _schema = { validateStage };

export class StageStore {
  constructor(db, dir) {
    this.db = db;
    this.dir = dir;
    this.cache = new Map();
    this.gridCache = new WeakMap();
  }

  /** مراحل فایل‌های JSON را وارد پایگاه داده می‌کند (فقط شناسه‌هایی که قبلاً وجود ندارند). */
  seed() {
    if (!existsSync(this.dir)) return { added: 0, skipped: 0 };
    let added = 0;
    let skipped = 0;
    const ins = this.db.prepare("INSERT OR IGNORE INTO stages(id, data, deleted, source, updated_at) VALUES (?,?,0,'file',?)");
    for (const f of readdirSync(this.dir).filter((x) => x.endsWith('.json')).sort()) {
      const list = JSON.parse(readFileSync(join(this.dir, f), 'utf8'));
      for (const s of Array.isArray(list) ? list : [list]) {
        const errs = validateStage(s);
        if (errs.length) { console.error(`[stages] ${f} مرحله ${s?.id} نامعتبر است و وارد نشد: ${errs[0]}`); skipped++; continue; }
        const r = ins.run(s.id, JSON.stringify(s), now());
        added += Number(r.changes);
      }
    }
    this.cache.clear();
    return { added, skipped };
  }

  get(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const row = this.db.prepare('SELECT data FROM stages WHERE id = ? AND deleted = 0').get(id);
    const s = row ? JSON.parse(row.data) : null;
    this.cache.set(id, s);
    return s;
  }

  ids() {
    return this.db.prepare('SELECT id FROM stages WHERE deleted = 0 ORDER BY id').all().map((r) => r.id);
  }

  list() {
    return this.ids().map((id) => {
      const s = this.get(id);
      return { id, land: s.land, kind: s.kind, difficulty: s.difficulty, title: s.title, timeLimit: s.timeLimit || null, parts: s.parts.map((p) => p.type) };
    });
  }

  put(stage, source = 'admin') {
    const errs = validateStage(stage);
    if (errs.length) throw bad('invalid_stage', `مرحله نامعتبر است: ${errs.join(' | ')}`);
    this.db.prepare(`INSERT INTO stages(id, data, deleted, source, updated_at) VALUES (?,?,0,?,?)
      ON CONFLICT(id) DO UPDATE SET data = excluded.data, deleted = 0, source = excluded.source, updated_at = excluded.updated_at`)
      .run(stage.id, JSON.stringify(stage), source, now());
    this.cache.delete(stage.id);
    return stage;
  }

  remove(id) {
    const r = this.db.prepare('UPDATE stages SET deleted = 1, updated_at = ? WHERE id = ? AND deleted = 0').run(now(), id);
    this.cache.delete(id);
    return Number(r.changes) > 0;
  }

  grid(part) {
    let g = this.gridCache.get(part);
    if (!g) { g = buildGrid(part.entries); this.gridCache.set(part, g); }
    return g;
  }

  /** شناسه‌ی مرحله‌ی قبلیِ موجود (برای قفل مراحل). */
  prevId(id) {
    const ids = this.ids();
    const i = ids.indexOf(id);
    return i > 0 ? ids[i - 1] : null;
  }
}

// ───────────── وضعیت بازی ─────────────
const stageSig = (stage) => createHash('sha1').update(JSON.stringify(stage.parts)).digest('hex').slice(0, 12);

function freshPartState(part) {
  if (part.type === 'letters') return { found: [], bonusFound: [], revealed: {}, removed: [] };
  if (part.type === 'crossword') return { solved: [], cells: {} };
  return { solved: false, hint: false, prefixLen: 0 };
}

export function freshState(stage, t = now()) {
  return {
    sig: stageSig(stage),
    parts: stage.parts.map(freshPartState),
    startedAt: stage.timeLimit ? null : t,
    hints: 0,
    wrong: 0,
    done: false,
  };
}

export function partDone(part, st) {
  if (part.type === 'letters') return st.found.length === part.targets.length;
  if (part.type === 'crossword') return st.solved.length === part.entries.length;
  return !!st.solved;
}
export const stageDone = (stage, state) => stage.parts.every((p, i) => partDone(p, state.parts[i]));

export function isExpired(stage, state, t = now()) {
  return !!stage.timeLimit && !state.done && state.startedAt != null && t - state.startedAt > stage.timeLimit * 1000 + 3000;
}

// ───────────── نمای عمومی (بدون پاسخ‌ها) ─────────────
function viewPart(store, part, st, index) {
  const done = partDone(part, st);
  if (part.type === 'letters') {
    return {
      type: 'letters', index, done,
      letters: part.letters,
      removed: st.removed,
      canRemoveExtras: !!part.decoyIdx?.length && st.removed.length === 0,
      targets: part.targets.map((w, i) => {
        const l = letterList(w);
        const found = st.found.includes(i);
        const rev = st.revealed[i] || [];
        return { len: l.length, word: found ? w : null, revealed: found ? {} : Object.fromEntries(rev.map((pos) => [pos, l[pos]])) };
      }),
      bonusFound: st.bonusFound,
      bonusTotal: part.bonus?.length || 0,
    };
  }
  if (part.type === 'crossword') {
    const g = store.grid(part);
    return {
      type: 'crossword', index, done, rows: g.rows, cols: g.cols,
      entries: part.entries.map((en, i) => ({
        idx: i, dir: en.dir, row: en.row, col: en.col, len: g.info[i].len, clue: en.clue, num: g.numbers[i],
        answer: st.solved.includes(i) ? en.answer : null,
      })),
      cells: st.cells,
    };
  }
  const first = letterList(part.answers[0]);
  return {
    type: 'riddle', index, done,
    question: part.question,
    solved: st.solved ? part.answers[0] : null,
    hint: st.hint ? part.hint || null : null,
    hasHint: !!part.hint,
    prefix: st.prefixLen ? first.slice(0, st.prefixLen).join('') : '',
  };
}

export function publicView(store, stage, state, t = now()) {
  const timed = !!stage.timeLimit;
  const expired = isExpired(stage, state, t);
  return {
    id: stage.id, land: stage.land, kind: stage.kind, difficulty: stage.difficulty, title: stage.title,
    done: state.done,
    hints: state.hints,
    timed,
    timeLimit: stage.timeLimit || null,
    needsStart: timed && state.startedAt == null && !state.done,
    expired,
    remainingMs: timed && state.startedAt != null && !state.done ? Math.max(0, stage.timeLimit * 1000 - (t - state.startedAt)) : null,
    parts: stage.parts.map((p, i) => viewPart(store, p, state.parts[i], i)),
  };
}

// ───────────── بررسی پاسخ ─────────────
function checkLetters(part, st, word) {
  const k = answerKey(word);
  if (k.length < 2) return { result: 'short' };
  const pool = part.letters.filter((_, i) => !st.removed.includes(i));
  if (!canBuild(k, pool)) return { result: 'invalid' };
  const ti = part.targets.findIndex((t) => answerKey(t) === k);
  if (ti >= 0) {
    if (st.found.includes(ti)) return { result: 'dup' };
    st.found.push(ti);
    return { result: 'target', index: ti, word: part.targets[ti] };
  }
  const b = (part.bonus || []).find((x) => answerKey(x) === k);
  if (b) {
    if (st.bonusFound.some((x) => answerKey(x) === k)) return { result: 'dup' };
    st.bonusFound.push(b);
    return { result: 'bonus', word: b, key: k };
  }
  return { result: 'unknown' };
}

function checkCrossword(part, st, entryIdx, word) {
  if (!Number.isInteger(entryIdx) || entryIdx < 0 || entryIdx >= part.entries.length) throw bad('bad_entry', 'کلمه‌ی جدول نامعتبر است.');
  if (st.solved.includes(entryIdx)) return { result: 'dup' };
  if (answerKey(word) === answerKey(part.entries[entryIdx].answer)) {
    st.solved.push(entryIdx);
    return { result: 'correct', index: entryIdx, word: part.entries[entryIdx].answer };
  }
  return { result: 'wrong' };
}

function checkRiddle(part, st, word) {
  if (st.solved) return { result: 'dup' };
  const k = answerKey(word);
  if (k.length < 1) return { result: 'short' };
  if (part.answers.some((a) => answerKey(a) === k)) { st.solved = true; return { result: 'correct', word: part.answers[0] }; }
  return { result: 'wrong' };
}

// ───────────── راهنماها ─────────────
function crosswordUnknownCells(store, part, st, entryIdx) {
  const g = store.grid(part);
  const covered = new Set();
  st.solved.forEach((i) => g.info[i].pos.forEach(([r, c]) => covered.add(`${r},${c}`)));
  return g.info[entryIdx].pos
    .map(([r, c], i) => ({ key: `${r},${c}`, letter: g.info[entryIdx].letters[i] }))
    .filter((c) => !covered.has(c.key) && !(c.key in st.cells));
}

const APPLICABLE = {
  letters: ['letter', 'remove_extras', 'solve'],
  crossword: ['letter', 'reveal_word', 'solve'],
  riddle: ['letter', 'riddle_hint', 'solve'],
};

function noop(code, message) { return { ok: false, code, message }; }

/** راهنما را روی st (نسخه‌ی کپی‌شده) اعمال می‌کند؛ اگر قابل‌اعمال نباشد، ok:false و بدون هزینه. */
function applyHint(store, part, st, kind, payload) {
  if (!APPLICABLE[part.type].includes(kind)) return noop('not_applicable', 'این راهنما برای این بخش کاربرد ندارد.');
  const pick = (candidates) => {
    const want = Number.isInteger(payload?.index) ? payload.index : null;
    return want !== null && candidates.includes(want) ? want : candidates[0];
  };

  if (part.type === 'letters') {
    const unfound = part.targets.map((_, i) => i).filter((i) => !st.found.includes(i));
    if (kind === 'remove_extras') {
      if (!part.decoyIdx?.length || st.removed.length) return noop('not_applicable', 'حرف اضافه‌ای برای حذف وجود ندارد.');
      st.removed = [...part.decoyIdx];
      return { ok: true, info: { removed: st.removed } };
    }
    if (kind === 'solve') {
      const i = pick(unfound);
      st.found.push(i);
      return { ok: true, info: { index: i, word: part.targets[i] } };
    }
    // letter
    const cand = unfound.filter((i) => (st.revealed[i] || []).length < letterList(part.targets[i]).length - 1);
    if (!cand.length) return noop('nothing_to_reveal', 'حرف دیگری برای نمایش وجود ندارد؛ از «حل کامل» استفاده کنید.');
    const i = pick(cand);
    const l = letterList(part.targets[i]);
    const have = st.revealed[i] || [];
    const pos = l.map((_, p) => p).find((p) => !have.includes(p));
    st.revealed[i] = [...have, pos];
    return { ok: true, info: { index: i, pos, letter: l[pos] } };
  }

  if (part.type === 'crossword') {
    const unsolved = part.entries.map((_, i) => i).filter((i) => !st.solved.includes(i));
    if (kind === 'reveal_word' || kind === 'solve') {
      const i = pick(unsolved);
      st.solved.push(i);
      return { ok: true, info: { index: i, word: part.entries[i].answer } };
    }
    const cand = unsolved.filter((i) => crosswordUnknownCells(store, part, st, i).length > 1);
    if (!cand.length) return noop('nothing_to_reveal', 'حرف دیگری برای نمایش وجود ندارد؛ از «آشکار کردن کلمه» استفاده کنید.');
    const i = pick(cand);
    const cell = crosswordUnknownCells(store, part, st, i)[0];
    st.cells[cell.key] = cell.letter;
    return { ok: true, info: { index: i, cell: cell.key, letter: cell.letter } };
  }

  // riddle
  const l = letterList(part.answers[0]);
  if (kind === 'solve') { st.solved = true; return { ok: true, info: { word: part.answers[0] } }; }
  if (kind === 'riddle_hint') {
    if (part.hint) {
      if (st.hint) return noop('already_used', 'سرنخ دوم قبلاً نمایش داده شده است.');
      st.hint = true;
      return { ok: true, info: { hint: part.hint } };
    }
    if (st.prefixLen >= l.length - 1) return noop('nothing_to_reveal', 'راهنمای بیشتری وجود ندارد.');
    st.prefixLen += 1;
    return { ok: true, info: { prefix: l.slice(0, st.prefixLen).join('') } };
  }
  if (st.prefixLen >= l.length - 1) return noop('nothing_to_reveal', 'حرف دیگری برای نمایش وجود ندارد؛ از «حل کامل» استفاده کنید.');
  st.prefixLen += 1;
  return { ok: true, info: { prefix: l.slice(0, st.prefixLen).join('') } };
}

// ───────────── سرویس مرحله (دسترسی، ذخیره، پاداش) ─────────────
function loadProgress(db, userId, stageId) {
  return db.prepare('SELECT * FROM progress WHERE user_id = ? AND stage_id = ?').get(userId, stageId);
}

export function isUnlocked(db, store, userId, stageId) {
  const prev = store.prevId(stageId);
  if (prev === null) return true;
  const p = loadProgress(db, userId, prev);
  return !!p?.completed_at;
}

function saveState(db, userId, stageId, state, completedNow = false) {
  db.prepare(`UPDATE progress SET state = ?, hints_used = ?, completed_at = CASE WHEN ? = 1 AND completed_at IS NULL THEN ? ELSE completed_at END
              WHERE user_id = ? AND stage_id = ?`).run(JSON.stringify(state), state.hints, completedNow ? 1 : 0, now(), userId, stageId);
}

/** مرحله را برای بازیکن باز می‌کند (در صورت نبودن، پیشرفت می‌سازد). باید داخل تراکنش صدا زده شود. */
function loadForPlay(db, store, userId, stageId) {
  const stage = store.get(stageId);
  if (!stage) throw notFound('این مرحله هنوز وجود ندارد.');
  if (!isUnlocked(db, store, userId, stageId)) throw forbidden('این مرحله هنوز قفل است؛ مرحله‌ی قبل را کامل کنید.');
  let row = loadProgress(db, userId, stageId);
  let state;
  if (!row) {
    state = freshState(stage);
    db.prepare('INSERT INTO progress(user_id, stage_id, state, started_at) VALUES (?,?,?,?)').run(userId, stageId, JSON.stringify(state), now());
  } else {
    try { state = JSON.parse(row.state); } catch { state = null; }
    if (!state || state.sig !== stageSig(stage)) { // محتوای مرحله توسط مدیر تغییر کرده
      state = freshState(stage);
      if (row.completed_at) state.done = true;
      saveState(db, userId, stageId, state);
    }
  }
  return { stage, state };
}

export function openStage(db, store, userId, stageId) {
  return tx(db, () => {
    const { stage, state } = loadForPlay(db, store, userId, stageId);
    return { stage: publicView(store, stage, state), story: storyFor(stageId) };
  });
}

import { CHAPTERS } from '../shared/lands.js';
function storyFor(id) { return CHAPTERS[id] ? { id, ...CHAPTERS[id] } : null; }

export function startStage(db, store, userId, stageId) {
  return tx(db, () => {
    const { stage, state } = loadForPlay(db, store, userId, stageId);
    if (stage.timeLimit && state.startedAt == null && !state.done) {
      state.startedAt = now();
      saveState(db, userId, stageId, state);
    }
    return { stage: publicView(store, stage, state) };
  });
}

/** شروع دوباره (مرور مرحله‌ی تکمیل‌شده، یا تلاش دوباره پس از پایان زمان). پاداش اصلی دوباره داده نمی‌شود. */
export function restartStage(db, store, userId, stageId) {
  return tx(db, () => {
    const { stage } = loadForPlay(db, store, userId, stageId);
    const row = loadProgress(db, userId, stageId);
    const state = freshState(stage);
    if (stage.timeLimit) state.startedAt = now();
    saveState(db, userId, stageId, state);
    return { stage: publicView(store, stage, state), replay: !!row.completed_at };
  });
}

function finishIfDone(db, store, userId, stage, state, out) {
  if (state.done || !stageDone(stage, state)) return;
  state.done = true;
  saveState(db, userId, stage.id, state, true);
  out.reward = eco.awardStage(db, userId, stage, state.hints);
  const prog = loadProgress(db, userId, stage.id);
  if (prog && Date.now() - prog.started_at < 4000 && state.hints === 0) out.suspicious = 'stage_completed_too_fast';
}

export function checkAnswer(db, store, userId, stageId, body) {
  const { part: partIdx, word, entry } = body || {};
  if (typeof word !== 'string' || word.length > 60) throw bad('bad_word', 'پاسخ نامعتبر است.');
  const out = tx(db, () => {
    const { stage, state } = loadForPlay(db, store, userId, stageId);
    const res = { gained: { coins: 0 } };
    const pi = Number.isInteger(partIdx) ? partIdx : 0;
    const part = stage.parts[pi];
    if (!part) throw bad('bad_part', 'بخش نامعتبر است.');
    if (state.done) return { result: 'dup', stage: publicView(store, stage, state), ...res };
    if (stage.timeLimit && state.startedAt == null) throw conflict('not_started', 'ابتدا مرحله را شروع کنید.');
    if (isExpired(stage, state)) return { result: 'expired', stage: publicView(store, stage, state), ...res };
    const st = state.parts[pi];
    if (partDone(part, st)) return { result: 'dup', stage: publicView(store, stage, state), ...res };

    let r;
    if (part.type === 'letters') r = checkLetters(part, st, word);
    else if (part.type === 'crossword') r = checkCrossword(part, st, entry, word);
    else r = checkRiddle(part, st, word);

    if (['wrong', 'invalid', 'unknown'].includes(r.result)) state.wrong++;
    const out2 = { ...res, ...r };
    if (r.result === 'bonus') {
      const b = eco.awardBonusWord(db, userId, stage.id, r.key);
      out2.gained.coins += b.coins;
      delete out2.key;
    }
    finishIfDone(db, store, userId, stage, state, out2);
    saveState(db, userId, stageId, state, state.done);
    out2.stage = publicView(store, stage, state);
    out2.partDone = partDone(part, st);
    return out2;
  });
  if (out.suspicious) eco.logSuspicious(db, userId, out.suspicious, `stage ${stageId}`);
  return out;
}

export function useHint(db, store, userId, stageId, body) {
  const { kind, purchaseId, confirm, part: partIdx, index } = body || {};
  return tx(db, () => {
    // تکرار همان درخواست (کلیک مکرر/شبکه‌ی ضعیف): همان نتیجه‌ی قبلی بدون هزینه‌ی دوباره
    const prev = typeof purchaseId === 'string'
      ? db.prepare('SELECT result FROM purchases WHERE purchase_id = ? AND user_id = ?').get(purchaseId, userId) : null;
    if (prev) {
      const { stage, state } = loadForPlay(db, store, userId, stageId);
      return { ...JSON.parse(prev.result), stage: publicView(store, stage, state), replay: true };
    }
    if (typeof purchaseId === 'string' && db.prepare('SELECT 1 FROM purchases WHERE purchase_id = ?').get(purchaseId)) throw conflict('purchase_id_used', 'این شناسه‌ی خرید قبلاً استفاده شده است.');
    const { stage, state } = loadForPlay(db, store, userId, stageId);
    if (state.done) throw conflict('stage_done', 'این مرحله کامل شده است.');
    if (stage.timeLimit && state.startedAt == null) throw conflict('not_started', 'ابتدا مرحله را شروع کنید.');
    if (isExpired(stage, state)) throw conflict('expired', 'زمان این مرحله تمام شده است.');
    let pi = Number.isInteger(partIdx) ? partIdx : stage.parts.findIndex((p, i) => !partDone(p, state.parts[i]));
    const part = stage.parts[pi];
    if (!part) throw bad('bad_part', 'بخش نامعتبر است.');
    if (partDone(part, state.parts[pi])) throw conflict('part_done', 'این بخش کامل شده است.');

    const working = structuredClone(state);
    const applied = applyHint(store, part, working.parts[pi], kind, { index });
    if (!applied.ok) throw conflict(applied.code, applied.message); // هزینه‌ای کسر نمی‌شود
    const spent = eco.spendHint(db, userId, { kind, purchaseId, confirm }); // ممکن است InsufficientFunds بدهد → کل تراکنش برمی‌گردد
    working.hints += 1;
    const out = { ok: true, kind, part: pi, info: applied.info, source: spent.source, price: spent.price };
    finishIfDone(db, store, userId, stage, working, out);
    saveState(db, userId, stageId, working, working.done);
    out.balance = eco.getUser(db, userId).coins;
    out.inventory = eco.getInventory(db, userId);
    db.prepare('INSERT INTO purchases(purchase_id, user_id, kind, result, created_at) VALUES (?,?,?,?,?)')
      .run(purchaseId, userId, kind, JSON.stringify({ ok: true, kind, part: pi, info: applied.info, source: spent.source, price: spent.price, balance: out.balance, inventory: out.inventory, reward: out.reward || null }), now());
    out.stage = publicView(store, stage, working);
    return out;
  });
}

// ───────────── فهرست مراحل و سرزمین‌ها ─────────────
export function progressMap(db, userId) {
  const rows = db.prepare('SELECT stage_id, completed_at FROM progress WHERE user_id = ?').all(userId);
  return new Map(rows.map((r) => [r.stage_id, !!r.completed_at]));
}

export function listStagesForUser(db, store, userId, landId = null) {
  const done = progressMap(db, userId);
  const ids = store.ids();
  let prevDone = true;
  const out = [];
  for (const id of ids) {
    const meta = store.get(id);
    const isDone = !!done.get(id);
    const status = isDone ? 'done' : prevDone ? 'open' : 'locked';
    if (landId === null || meta.land === landId) {
      out.push({ id, land: meta.land, kind: meta.kind, difficulty: meta.difficulty, title: meta.title, timed: !!meta.timeLimit, status, story: !!CHAPTERS[id] });
    }
    prevDone = isDone;
  }
  return out;
}

export function landsForUser(db, store, userId) {
  const done = progressMap(db, userId);
  const claimed = new Set(db.prepare('SELECT land_id FROM land_claims WHERE user_id = ?').all(userId).map((r) => r.land_id));
  const ids = store.ids();
  return LANDS.map((l) => {
    const inLand = ids.filter((id) => id >= l.from && id <= l.to);
    const completed = inLand.filter((id) => done.get(id)).length;
    const total = l.to - l.from + 1;
    return {
      id: l.id, key: l.key, name: l.name, from: l.from, to: l.to, theme: l.theme, blurb: l.blurb, special: l.special,
      total, built: inLand.length, completed,
      percent: Math.round((completed / total) * 1000) / 10,
      rewardCoins: l.rewardCoins,
      rewardReady: completed === total,
      rewardClaimed: claimed.has(l.id),
      comingSoon: inLand.length < total,
    };
  });
}

export function claimLand(db, store, userId, landId) {
  const land = LANDS.find((l) => l.id === landId);
  if (!land) throw notFound('سرزمین پیدا نشد.');
  return tx(db, () => {
    const done = progressMap(db, userId);
    const total = land.to - land.from + 1;
    let completed = 0;
    for (let id = land.from; id <= land.to; id++) if (done.get(id)) completed++;
    if (completed < total) throw conflict('land_incomplete', 'همه‌ی مراحل این سرزمین هنوز کامل نشده است.');
    if (db.prepare('SELECT 1 FROM land_claims WHERE user_id = ? AND land_id = ?').get(userId, landId)) return { already: true, amount: 0 };
    db.prepare('INSERT INTO land_claims(user_id, land_id, claimed_at) VALUES (?,?,?)').run(userId, landId, now());
    const r = eco.addCoins(db, { userId, delta: land.rewardCoins, kind: 'land', key: `land:${userId}:${landId}`, ref: String(landId), reason: `جایزه‌ی پایان ${land.name}` });
    return { already: false, amount: r.applied ? land.rewardCoins : 0, balance: r.balance };
  });
}

export function continueStageId(db, store, userId) {
  const done = progressMap(db, userId);
  for (const id of store.ids()) if (!done.get(id)) return id;
  return null;
}
