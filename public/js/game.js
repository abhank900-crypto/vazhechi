// موتور رابط بازی: کلمه‌سازی، جدول، چیستان، راهنماها، تایمر و پایان مرحله.
// قانون: پاسخ‌های درست فقط روی سرور است؛ این فایل فقط ورودی کاربر را می‌فرستد و نتیجه را نمایش می‌دهد.
import { get, post, newId, ApiError } from './api.js';
import { esc, fa, toast, sheet, confirmSheet, $, $$, confetti } from './ui.js';
import { letterList } from '/shared/persian.js';

const KB = [
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج', 'چ'],
  ['ش', 'س', 'ی', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ک', 'گ'],
  ['ظ', 'ط', 'ژ', 'ز', 'ر', 'ذ', 'د', 'پ', 'و', 'آ', 'ئ'],
];
const DIFF = { normal: 'ساده', combo: 'ترکیبی', hard: 'دشوار', boss: 'رئیس' };
const KIND = { letters: 'کلمه‌سازی', crossword: 'جدول', riddle: 'چیستان', combo: 'ترکیبی', special: 'ویژه', boss: 'مرحله‌ی رئیس' };
const PART_NAME = { letters: 'کلمه‌سازی', crossword: 'جدول', riddle: 'چیستان' };
const HINT_ICON = { letter: '🔤', remove_extras: '🧹', riddle_hint: '💡', reveal_word: '🧩', solve: '✨' };
const HINT_SHORT = { letter: 'نمایش حرف', remove_extras: 'حذف اضافه‌ها', riddle_hint: 'راهنمای چیستان', reveal_word: 'آشکار کردن کلمه', solve: 'حل کامل' };
const HINTS_FOR = { letters: ['letter', 'remove_extras', 'solve'], crossword: ['letter', 'reveal_word', 'solve'], riddle: ['letter', 'riddle_hint', 'solve'] };

export async function mountStage(root, stageId, nav) {
  const cleanups = [];
  const alive = () => root.isConnected;
  const onCleanup = (fn) => cleanups.push(fn);

  let view; let story;
  try {
    ({ stage: view, story } = await get(`/api/stages/${stageId}`));
  } catch (e) {
    root.innerHTML = `<div class="screen no-nav"><div class="center-box"><div style="font-size:48px">${e.status === 403 ? '🔒' : '⚠️'}</div><p>${esc(e.message)}</p>
      <button class="btn btn-gold" id="x-back">بازگشت</button></div></div>`;
    $('#x-back', root).onclick = () => nav.back();
    return () => {};
  }

  // وضعیت رابط (در بازرسم‌ها حفظ می‌شود)
  let partIdx = Math.max(0, view.parts.findIndex((p) => !p.done));
  let sel = [];
  let draft = {};
  let selEntry = null;
  let balance = nav.coins();
  let inventory = nav.inventory();
  let busy = false;
  let deadline = view.remainingMs != null ? Date.now() + view.remainingMs : null;
  let timerId = null;
  let finished = view.done;

  const storyKey = `vazhechi.story.${story?.id}`;
  const seenStory = () => { try { return !!localStorage.getItem(storyKey); } catch { return false; } };
  const markStory = () => { try { localStorage.setItem(storyKey, '1'); } catch { /* ignore */ } };

  function stopTimer() { clearInterval(timerId); timerId = null; }
  cleanups.push(stopTimer);

  function startTimerLoop() {
    stopTimer();
    if (!view.timed || deadline == null || view.done) return;
    const tick = () => {
      if (!alive()) return stopTimer();
      const left = Math.max(0, deadline - Date.now());
      const el = $('#timer', root);
      if (el) { el.textContent = `${fa(Math.floor(left / 60000))}:${fa(String(Math.floor((left % 60000) / 1000)).padStart(2, '0'))}`; el.classList.toggle('low', left < 30000); }
      if (left <= 0) { stopTimer(); onExpired(); }
    };
    tick();
    timerId = setInterval(tick, 500);
  }

  async function onExpired() {
    if (finished) return;
    const v = await sheet(`<div class="burst">⏳</div><h2 style="text-align:center">زمان تمام شد</h2>
      <p class="muted" style="text-align:center">می‌توانی مرحله را از اول دوباره امتحان کنی.</p>
      <div class="actions"><button class="btn btn-gold" data-act="retry" data-autofocus>تلاش دوباره</button><button class="btn btn-ghost" data-act="back">بازگشت</button></div>`, { dismissible: false });
    if (v === 'retry') {
      try { ({ stage: view } = await post(`/api/stages/${stageId}/restart`)); } catch (e) { toast(e.message, 'err'); return nav.back(); }
      deadline = Date.now() + view.remainingMs; partIdx = 0; sel = []; draft = {}; selEntry = null; render();
    } else nav.back();
  }

  // ───────────── رندر ─────────────
  function head() {
    return `<div class="stage-head">
      <button class="back" id="x-back" aria-label="بازگشت">→</button>
      <div class="stage-title"><b>${fa(view.id)}. ${esc(view.title)}</b><span>${esc(KIND[view.kind] || '')} · ${esc(DIFF[view.difficulty] || '')}</span></div>
      ${view.timed && !view.done ? '<div class="timer num" id="timer">—</div>' : `<div class="coin num"><i></i>${fa(balance)}</div>`}
    </div>`;
  }

  function partTabs() {
    if (view.parts.length < 2) return '';
    return `<div class="partbar" role="tablist">${view.parts.map((p, i) =>
      `<button role="tab" data-part="${i}" aria-selected="${i === partIdx}" class="${p.done ? 'done' : ''}">${p.done ? '✓ ' : ''}${esc(PART_NAME[p.type])} ${fa(i + 1)}</button>`).join('')}</div>`;
  }

  function hintBar(part) {
    if (view.done) return '';
    const kinds = HINTS_FOR[part.type].filter((k) => {
      if (k === 'remove_extras') return part.canRemoveExtras;
      if (k === 'riddle_hint') return part.hasHint && !part.hint;
      return true;
    });
    const prices = nav.prices();
    return `<div class="hints" aria-label="راهنماها">${kinds.map((k) => {
      const own = inventory[k] || 0;
      return `<button class="hint ${own ? 'own' : ''}" data-hint="${k}">${HINT_ICON[k]} ${HINT_SHORT[k]}<b class="num">${own ? `${fa(own)} عدد در انبار` : `${fa(prices[k])} سکه`}</b></button>`;
    }).join('')}</div>`;
  }

  function render() {
    if (!alive()) return;
    if (view.needsStart) {
      root.innerHTML = `<div class="screen no-nav">${head()}<div class="card center-box">
        <div style="font-size:54px">⏱️</div><h2>مرحله‌ی زمان‌دار</h2>
        <p class="muted">برای حل این مرحله <b class="num">${fa(Math.round(view.timeLimit / 60 * 10) / 10)}</b> دقیقه وقت داری. با زدن «شروع»، زمان شروع می‌شود و متوقف نمی‌شود.</p>
        <button class="btn btn-gold" id="x-start">شروع</button></div></div>`;
      $('#x-back', root).onclick = () => nav.back();
      $('#x-start', root).onclick = async () => {
        try { ({ stage: view } = await post(`/api/stages/${stageId}/start`)); deadline = Date.now() + view.remainingMs; render(); } catch (e) { toast(e.message, 'err'); }
      };
      return;
    }
    const part = view.parts[partIdx];
    let body = '';
    if (part.type === 'letters') body = lettersHtml(part);
    else if (part.type === 'crossword') body = crosswordHtml(part);
    else body = riddleHtml(part);
    root.innerHTML = `<div class="screen no-nav">${head()}${partTabs()}${body}${hintBar(part)}</div>`;
    $('#x-back', root).onclick = () => nav.back();
    $$('[data-part]', root).forEach((b) => (b.onclick = () => { partIdx = Number(b.dataset.part); sel = []; selEntry = null; render(); }));
    $$('[data-hint]', root).forEach((b) => (b.onclick = () => buyAndUseHint(b.dataset.hint, part)));
    if (part.type === 'letters') bindLetters(part);
    else if (part.type === 'crossword') bindCrossword(part);
    else bindRiddle(part);
    startTimerLoop();
  }

  // ───────────── کلمه‌سازی ─────────────
  function lettersHtml(part) {
    const n = part.letters.length;
    const tiles = part.letters.map((ch, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = 50 + 36 * Math.cos(ang);
      const y = 50 + 36 * Math.sin(ang);
      return `<button class="tile ${part.removed.includes(i) ? 'gone' : ''}" data-i="${i}" style="left:${x}%;top:${y}%" aria-label="حرف ${esc(ch)}">${esc(ch)}</button>`;
    }).join('');
    const targets = part.targets.map((t) => {
      const cells = Array.from({ length: t.len }, (_, k) => {
        if (t.word) return `<div class="slot fill">${esc(letterList(t.word)[k])}</div>`;
        if (t.revealed[k]) return `<div class="slot hint">${esc(t.revealed[k])}</div>`;
        return '<div class="slot"></div>';
      }).join('');
      return `<div class="word" aria-label="${t.word ? esc(t.word) : `کلمه‌ی ${fa(t.len)} حرفی`}">${cells}</div>`;
    }).join('');
    return `<div class="targets ${part.targets.length > 4 ? 'dense' : ''}">${targets}</div>
      <div class="bonus-line">کلمه‌ی اضافه: <b class="num">${fa(part.bonusFound.length)}</b>${part.bonusTotal ? ` از ${fa(part.bonusTotal)}` : ''} · هر کدام ${fa(nav.rewards().bonusWord)} سکه</div>
      <div class="current" id="cur" aria-live="polite"></div>
      <div class="wheel" id="wheel"><svg viewBox="0 0 100 100"><polyline id="trail" points=""/></svg>${tiles}</div>
      <div class="tools">
        <button class="tool" id="t-del" aria-label="حذف آخرین حرف">⌫</button>
        <button class="tool" id="t-ok" aria-label="ثبت کلمه">✓</button>
        <button class="tool" id="t-shuf" aria-label="چیدمان تصادفی">🔀</button>
        <button class="tool" id="t-clear" aria-label="پاک کردن انتخاب">✕</button>
      </div>`;
  }

  function bindLetters(part) {
    const wheel = $('#wheel', root);
    const tiles = $$('.tile', wheel);
    const n = part.letters.length;
    const pos = (i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [50 + 36 * Math.cos(a), 50 + 36 * Math.sin(a)]; };
    const paint = () => {
      tiles.forEach((t, i) => t.classList.toggle('sel', sel.includes(i)));
      const cur = $('#cur', root);
      cur.innerHTML = sel.length ? sel.map((i) => `<span class="chip">${esc(part.letters[i])}</span>`).join('') : '<span class="ph">حروف را لمس کن یا بکش</span>';
      $('#trail', root).setAttribute('points', sel.map((i) => pos(i).join(',')).join(' '));
    };
    paint();
    const tileAt = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const t = el && el.closest && el.closest('.tile');
      return t && wheel.contains(t) && !t.classList.contains('gone') ? Number(t.dataset.i) : null;
    };
    let dragging = false;
    let moved = false;
    wheel.addEventListener('pointerdown', (e) => {
      const i = tileAt(e);
      if (i === null || busy) return;
      try { wheel.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      dragging = true; moved = false;
      if (sel.at(-1) === i) sel.pop(); else if (!sel.includes(i)) sel.push(i);
      paint();
    });
    wheel.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const i = tileAt(e);
      if (i === null || sel.at(-1) === i) return;
      if (sel.length > 1 && sel.at(-2) === i) { sel.pop(); moved = true; } else if (!sel.includes(i)) { sel.push(i); moved = true; }
      paint();
    });
    const up = () => { if (dragging && moved && sel.length >= 2) submitLetters(part); dragging = false; };
    wheel.addEventListener('pointerup', up);
    wheel.addEventListener('pointercancel', () => { dragging = false; });
    $('#t-del', root).onclick = () => { sel.pop(); paint(); };
    $('#t-clear', root).onclick = () => { sel = []; paint(); };
    $('#t-ok', root).onclick = () => submitLetters(part);
    $('#t-shuf', root).onclick = () => {
      const free = tiles.map((_, i) => i).filter((i) => !part.removed.includes(i));
      const order = [...free].sort(() => Math.random() - .5);
      const snap = tiles.map((t) => t.textContent);
      const map = {}; // مکان i حرف مکان order[j] را می‌گیرد (فقط نمایشی؛ انتخاب‌ها بر اساس متن حرف ثبت می‌شوند)
      free.forEach((i, j) => { map[i] = snap[order[j]]; });
      free.forEach((i) => { tiles[i].textContent = map[i]; part.letters[i] = map[i]; });
      sel = []; paint();
    };
  }

  async function submitLetters(part) {
    if (busy || sel.length < 2) { if (sel.length === 1) toast('حداقل دو حرف انتخاب کن.', ''); return; }
    const word = sel.map((i) => part.letters[i]).join('');
    const cur = $('#cur', root);
    busy = true;
    try {
      const r = await post(`/api/stages/${stageId}/answer`, { part: partIdx, word });
      await handleAnswer(r, { word, shakeEl: cur });
    } catch (e) { toast(e.message, 'err'); } finally { busy = false; }
  }

  // ───────────── جدول ─────────────
  function xwModel(part) {
    const cells = new Map(); // "r,c" -> {r,c,owners:[], ok:letter?}
    const solvedLetters = new Map();
    part.entries.forEach((en) => {
      const L = en.answer ? letterList(en.answer) : null;
      for (let i = 0; i < en.len; i++) {
        const r = en.row + (en.dir === 'down' ? i : 0);
        const c = en.col + (en.dir === 'across' ? i : 0);
        const k = `${r},${c}`;
        if (!cells.has(k)) cells.set(k, { r, c, owners: [], num: null });
        const cell = cells.get(k);
        cell.owners.push(en.idx);
        if (i === 0) cell.num = en.num;
        if (L) solvedLetters.set(k, L[i]);
      }
    });
    return { cells, solvedLetters };
  }

  function entryKeys(en) {
    return Array.from({ length: en.len }, (_, i) => `${en.row + (en.dir === 'down' ? i : 0)},${en.col + (en.dir === 'across' ? i : 0)}`);
  }

  function crosswordHtml(part) {
    const { cells, solvedLetters } = xwModel(part);
    if (selEntry === null || part.entries[selEntry]?.answer) selEntry = part.entries.find((e) => !e.answer)?.idx ?? 0;
    const cur = part.entries[selEntry];
    const curKeys = new Set(entryKeys(cur));
    const rows = [];
    for (let r = 0; r < part.rows; r++) {
      for (let c = 0; c < part.cols; c++) {
        const k = `${r},${c}`;
        const cell = cells.get(k);
        if (!cell) { rows.push('<div class="xc"></div>'); continue; }
        const letter = solvedLetters.get(k) || part.cells[k] || draft[k] || '';
        const cls = ['xc', 'on', solvedLetters.has(k) ? 'ok' : part.cells[k] ? 'rev' : '', curKeys.has(k) ? 'sel' : ''].join(' ');
        rows.push(`<div class="${cls}" data-k="${k}">${cell.num ? `<span class="n">${fa(cell.num)}</span>` : ''}${esc(letter)}</div>`);
      }
    }
    const list = part.entries.map((en) => `<button data-e="${en.idx}" class="${en.idx === selEntry ? 'act' : ''} ${en.answer ? 'done' : ''}">
      <b class="num">${fa(en.num)} ${en.dir === 'across' ? 'افقی' : 'عمودی'}</b> (${fa(en.len)} حرف) — ${esc(en.clue)}</button>`).join('');
    return `<div class="clue-card"><span class="dir">${cur.dir === 'across' ? '⬅️' : '⬇️'}</span>
      <div><b class="num">${fa(cur.num)} ${cur.dir === 'across' ? 'افقی' : 'عمودی'}</b> <span class="muted small">(${fa(cur.len)} حرف)</span><div>${esc(cur.clue)}</div></div></div>
      <div class="xw-wrap"><div class="xw" id="xw" style="--cols:${part.cols};grid-template-columns:repeat(${part.cols},var(--cell))">${rows.join('')}</div></div>
      <div class="kbd" id="kbd">${KB.map((row, ri) => `<div class="kr">${row.map((k) => `<button data-k="${k}">${k}</button>`).join('')}${ri === 2 ? '<button class="wide" data-k="⌫" aria-label="حذف">⌫</button>' : ''}</div>`).join('')}</div>
      <div class="clue-list" id="clues">${list}</div>`;
  }

  function bindCrossword(part) {
    const { cells, solvedLetters } = xwModel(part);
    const entryOf = (idx) => part.entries[idx];
    const selectCell = (k) => {
      const cell = cells.get(k);
      if (!cell) return;
      const open = cell.owners.filter((i) => !entryOf(i).answer);
      const pool = open.length ? open : cell.owners;
      if (pool.includes(selEntry) && pool.length > 1) selEntry = pool.find((i) => i !== selEntry); else selEntry = pool[0];
      render();
    };
    $$('#xw [data-k]', root).forEach((el) => (el.onclick = () => selectCell(el.dataset.k)));
    $$('#clues [data-e]', root).forEach((el) => (el.onclick = () => { selEntry = Number(el.dataset.e); render(); }));
    $$('#kbd [data-k]', root).forEach((el) => (el.onclick = () => typeKey(part, el.dataset.k, solvedLetters)));
  }

  async function typeKey(part, key, solvedLetters) {
    if (busy) return;
    const en = part.entries[selEntry];
    if (!en || en.answer) return;
    const keys = entryKeys(en);
    const known = (k) => solvedLetters.get(k) || part.cells[k] || draft[k];
    if (key === '⌫') {
      const last = [...keys].reverse().find((k) => draft[k] && !solvedLetters.has(k) && !part.cells[k]);
      if (last) { delete draft[last]; render(); }
      return;
    }
    const empty = keys.find((k) => !known(k));
    if (!empty) return;
    draft[empty] = key;
    if (keys.every(known)) {
      render();
      const word = keys.map(known).join('');
      busy = true;
      try {
        const r = await post(`/api/stages/${stageId}/answer`, { part: partIdx, entry: en.idx, word });
        const wasSel = selEntry;
        if (r.result === 'wrong') keys.forEach((k) => { if (!solvedLetters.has(k) && !part.cells[k]) delete draft[k]; });
        else keys.forEach((k) => delete draft[k]);
        await handleAnswer(r, { word, shakeEl: $('#xw', root) });
        if (r.result === 'correct') selEntry = view.parts[partIdx].entries.find((e) => !e.answer && e.idx !== wasSel)?.idx ?? wasSel;
        render();
      } catch (e) { toast(e.message, 'err'); } finally { busy = false; }
    } else render();
  }

  // ───────────── چیستان ─────────────
  function riddleHtml(part) {
    return `<div class="card"><div class="riddle-q">${esc(part.question)}</div>
      ${part.hint ? `<div class="hintbox">💡 ${esc(part.hint)}</div>` : ''}
      ${part.prefix ? `<div class="hintbox">با حرف‌های: <b>${esc(part.prefix)}</b>…</div>` : ''}
      ${part.done ? `<div class="hintbox" style="color:var(--green)">✓ پاسخ: <b>${esc(part.solved)}</b></div>` : `
      <input class="riddle-box" id="ans" type="text" inputmode="text" lang="fa" dir="rtl" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="پاسخ را بنویس" maxlength="40" aria-label="پاسخ چیستان">
      <div class="row" style="margin-top:12px"><button class="btn btn-gold grow" id="send">ثبت پاسخ</button></div>`}
    </div>`;
  }

  function bindRiddle(part) {
    if (part.done) return;
    const inp = $('#ans', root);
    const send = async () => {
      if (busy || !inp.value.trim()) return;
      busy = true;
      try {
        const word = inp.value;
        const r = await post(`/api/stages/${stageId}/answer`, { part: partIdx, word });
        await handleAnswer(r, { word, shakeEl: inp });
        if (r.result === 'wrong') { const i2 = $('#ans', root); if (i2) { i2.value = ''; i2.focus(); } }
      } catch (e) { toast(e.message, 'err'); } finally { busy = false; }
    };
    $('#send', root).onclick = send;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }

  // ───────────── پاسخ سرور ─────────────
  const shake = (el) => { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };

  async function handleAnswer(r, { shakeEl }) {
    view = r.stage || view;
    sel = [];
    switch (r.result) {
      case 'target': case 'correct': toast('آفرین! پاسخ درست بود ✓', 'ok', 1400); break;
      case 'bonus': toast(`کلمه‌ی اضافه! ${r.gained?.coins ? `+${fa(r.gained.coins)} سکه` : ''}`, 'gold'); break;
      case 'dup': toast('این را قبلاً پیدا کرده‌ای.'); break;
      case 'short': toast('پاسخ خیلی کوتاه است.'); break;
      case 'invalid': shake(shakeEl); toast('این کلمه با حروف داده‌شده ساخته نمی‌شود.', 'err', 1800); break;
      case 'unknown': shake(shakeEl); toast('این کلمه در فهرست بازی نیست.', 'err', 1800); break;
      case 'wrong': shake(shakeEl); toast('پاسخ درست نیست؛ دوباره فکر کن.', 'err', 1800); break;
      case 'expired': return onExpired();
      default: break;
    }
    if (view.parts[partIdx]?.done && !view.done) {
      const nxt = view.parts.findIndex((p) => !p.done);
      if (nxt >= 0) { partIdx = nxt; toast(`بخش بعدی: ${PART_NAME[view.parts[nxt].type]}`, 'gold'); }
    }
    nav.refreshMe();
    if (r.gained?.coins) balance += r.gained.coins;
    if (r.result === 'wrong' || r.result === 'invalid' || r.result === 'unknown') { render(); return; }
    render();
    if (view.done && !finished) { finished = true; stopTimer(); await finishSheet(r.reward); }
  }

  // ───────────── راهنما ─────────────
  async function buyAndUseHint(kind, part) {
    if (busy) return;
    const own = inventory[kind] || 0;
    const price = nav.prices()[kind];
    const title = HINT_SHORT[kind];
    if (!own && balance < price) {
      const go = await sheet(`<div class="burst">🪙</div><h2 style="text-align:center">سکه‌ی کافی نداری</h2>
        <p class="muted" style="text-align:center">«${esc(title)}» ${fa(price)} سکه است و موجودی تو ${fa(balance)} سکه است.</p>
        <div class="actions"><button class="btn btn-gold" data-act="rewards" data-autofocus>گرفتن جایزه</button><button class="btn btn-ghost" data-act="no">بستن</button></div>`);
      if (go === 'rewards') nav.go('rewards');
      return;
    }
    const ok = await confirmSheet({
      title: `${title}؟`,
      body: own ? `یکی از ${fa(own)} راهنمای انبارت مصرف می‌شود.` : `<b class="num">${fa(price)}</b> سکه از موجودی‌ات کم می‌شود (موجودی: <span class="num">${fa(balance)}</span>). با استفاده از راهنما، پاداش «بدون راهنما» را از دست می‌دهی.`,
      ok: own ? 'استفاده' : `پرداخت ${fa(price)} سکه`,
    });
    if (!ok) return;
    const purchaseId = newId(); // برای تکرار امن در صورت قطعی شبکه
    busy = true;
    try {
      let r;
      for (let attempt = 0; ; attempt++) {
        try { r = await post(`/api/stages/${stageId}/hint`, { kind, purchaseId, confirm: true, part: partIdx, ...(part.type === 'crossword' && selEntry !== null && ['letter', 'reveal_word', 'solve'].includes(kind) ? { index: selEntry } : {}) }, { retries: 0 }); break; }
        catch (e) { if (e.status === 0 && attempt < 2) continue; throw e; }
      }
      view = r.stage;
      balance = r.balance;
      inventory = r.inventory;
      nav.refreshMe();
      if (r.info?.letter) toast(`حرف «${r.info.letter}» نمایش داده شد.`, 'gold');
      else if (r.info?.removed) toast('حروف اضافه کنار رفتند.', 'gold');
      else toast(`${title} انجام شد.`, 'gold');
      draft = {};
      const nxt = view.parts.findIndex((p) => !p.done);
      if (view.parts[partIdx]?.done && nxt >= 0) partIdx = nxt;
      render();
      if (view.done && !finished) { finished = true; stopTimer(); await finishSheet(r.reward); }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'insufficient_coins') toast(e.message, 'err');
      else toast(e.message, e.status === 409 ? '' : 'err');
    } finally { busy = false; }
  }

  // ───────────── پایان مرحله ─────────────
  async function finishSheet(reward) {
    const lines = [];
    if (reward?.firstTime) {
      lines.push(`<div class="reward-line"><span>🪙 پاداش مرحله</span><b class="num">+${fa(reward.coins - (reward.noHintBonus || 0))}</b></div>`);
      if (reward.noHintBonus) lines.push(`<div class="reward-line"><span>🧠 حل بدون راهنما</span><b class="num">+${fa(reward.noHintBonus)}</b></div>`);
      if (reward.xp) lines.push(`<div class="reward-line"><span>⭐ امتیاز تجربه</span><b class="num">+${fa(reward.xp)} XP</b></div>`);
    } else lines.push('<p class="muted" style="text-align:center">این مرحله را قبلاً کامل کرده بودی؛ پاداش اصلی فقط یک‌بار داده می‌شود.</p>');
    if (reward?.levelUp) lines.push('<div class="reward-line" style="background:#ffd36b22"><span>🎉 سطح تو بالا رفت!</span></div>');
    (reward?.achievements || []).forEach((a) => lines.push(`<div class="reward-line" style="background:#9b8cff22"><span>🏅 دستاورد تازه: ${esc(a.title)}</span></div>`));
    const hasNext = true;
    confetti(90);
    const v = await sheet(`<div class="burst">🎉</div><h2 style="text-align:center">مرحله کامل شد!</h2>${lines.join('')}
      <div class="actions">${hasNext ? '<button class="btn btn-gold" data-act="next" data-autofocus>مرحله‌ی بعد</button>' : ''}<button class="btn btn-ghost" data-act="again">مرور دوباره</button><button class="btn btn-ghost" data-act="back">بازگشت به نقشه</button></div>`, { dismissible: false });
    nav.refreshMe();
    if (v === 'next') nav.openStage(stageId + 1);
    else if (v === 'again') { try { ({ stage: view } = await post(`/api/stages/${stageId}/restart`)); finished = false; partIdx = 0; sel = []; draft = {}; selEntry = null; deadline = view.remainingMs != null ? Date.now() + view.remainingMs : null; render(); } catch (e) { toast(e.message, 'err'); } }
    else nav.back();
  }

  // ───────────── شروع ─────────────
  render();
  if (story && !seenStory() && !view.done) {
    markStory();
    stopTimer();
    await sheet(`<div class="chapter card"><div class="burst">📜</div><h2 style="text-align:center">${esc(story.title)}</h2><p style="line-height:2">${esc(story.text)}</p></div>
      <div class="actions"><button class="btn btn-gold" data-act="go" data-autofocus>ادامه‌ی ماجرا</button></div>`, { dismissible: false });
    if (alive()) startTimerLoop();
  }
  return () => cleanups.forEach((f) => { try { f(); } catch { /* ignore */ } });
}
