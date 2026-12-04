// جایگذاری خودکار کلمه‌های جدول متقاطع (جست‌وجوی عمقی با اعتبارسنجی کامل شبکه).
import { letterList } from '../shared/persian.js';
import { buildGrid } from '../shared/stage-schema.js';

function normalizeEntries(entries) {
  const minR = Math.min(...entries.map((e) => e.row));
  const minC = Math.min(...entries.map((e) => e.col));
  return entries.map((e) => ({ ...e, row: e.row - minR, col: e.col - minC }));
}

export function placeCrossword(items) {
  const withLen = items.map(([answer, clue]) => ({ answer, clue, len: letterList(answer).length }));
  withLen.sort((a, b) => b.len - a.len);
  const best = { entries: null, score: Infinity };

  function candidates(word, placed) {
    const out = [];
    const wl = letterList(word.answer);
    for (const pe of placed) {
      const pl = letterList(pe.answer);
      for (let i = 0; i < pl.length; i++) {
        for (let j = 0; j < wl.length; j++) {
          if (pl[i] !== wl[j]) continue;
          const dir = pe.dir === 'across' ? 'down' : 'across';
          const row = pe.dir === 'across' ? pe.row - j : pe.row + i;
          const col = pe.dir === 'across' ? pe.col + i : pe.col - j;
          out.push({ answer: word.answer, clue: word.clue, dir, row, col });
        }
      }
    }
    return out;
  }

  function score(entries) {
    const g = buildGrid(entries);
    return g.errors.length ? Infinity : g.rows * g.cols;
  }

  function search(placed, remaining) {
    if (remaining.length === 0) {
      const sc = score(placed);
      if (sc < best.score) { best.score = sc; best.entries = placed; }
      return;
    }
    for (const w of remaining) {
      const cands = candidates(w, placed)
        .map((c) => normalizeEntries([...placed, c]))
        .filter((norm) => buildGrid(norm).errors.length === 0)
        .sort((x, y) => score(x) - score(y))
        .slice(0, 4);
      for (const norm of cands) search(norm, remaining.filter((r) => r !== w));
    }
  }

  for (const start of withLen) {
    const first = { answer: start.answer, clue: start.clue, dir: 'across', row: 0, col: 0 };
    search([first], withLen.filter((w) => w !== start));
  }
  if (!best.entries) throw new Error(`جایگذاری جدول ناموفق: ${items.map((i) => i[0]).join('،')}`);
  // ترتیب نهایی: بر اساس شماره‌ی خانه‌ی شروع و سپس افقی قبل از عمودی
  return best.entries.sort((a, b) => a.row - b.row || a.col - b.col || (a.dir === 'across' ? -1 : 1));
}

