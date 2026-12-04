// واژه‌چی — برنامه‌ی اصلی: ورود، مسیریابی و شش بخش اصلی.
import { get, post, api, newId, setToken, loadToken, setUnauthorizedHandler, ApiError, reportError } from './api.js';
import * as eitaa from './eitaa.js';
import { esc, fa, toast, sheet, confirmSheet, $, $$, ICONS, fmtDateTime, fmtCountdown, avatarHTML, fileToAvatarDataUrl, AVATAR_EMOJI, confetti } from './ui.js';
import { mountStage } from './game.js';

const app = document.getElementById('app');
let cfg = null;
let me = null; // پاسخ /api/me
let stopScreen = null; // تابع پاک‌سازی صفحه‌ی فعلی
let renderSeq = 0;

const LAND_EMOJI = { village: '🏘️', forest: '🌲', city: '🏙️', cave: '🕳️', castle: '🏰', wisdom: '🦉', secrets: '📖' };
const KIND_LABEL = {
  daily: 'جایزه‌ی روزانه', mission: 'مأموریت روزانه', channel: 'مأموریت کانال', shop: 'خرید راهنما', hint: 'استفاده از راهنما',
  stage_normal: 'پاداش مرحله', stage_combo: 'پاداش مرحله‌ی ترکیبی', stage_hard: 'پاداش مرحله‌ی دشوار', stage_boss: 'پاداش مرحله‌ی رئیس',
  stage_nohint: 'حل بدون راهنما', bonus_word: 'کلمه‌ی اضافه', land: 'جایزه‌ی پایان سرزمین', admin: 'اصلاح توسط مدیر',
};

// ───────────── بوت ─────────────
function boot() {
  setUnauthorizedHandler(() => { if (me) { me = null; toast('نشست شما پایان یافت؛ دوباره وارد شوید.', 'err'); startLogin(); } });
  window.addEventListener('error', (e) => reportError(e.message, e.error?.stack));
  window.addEventListener('unhandledrejection', (e) => reportError('unhandledrejection', e.reason?.stack || e.reason));
  window.addEventListener('hashchange', route);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  init();
}

async function init() {
  try {
    cfg = await get('/api/config');
  } catch (e) {
    return fatal(e, init);
  }
  if (cfg.eitaaSdkUrl) await eitaa.loadSdk(cfg.eitaaSdkUrl);
  eitaa.readyAndExpand();
  await startLogin();
}

function fatal(e, retry) {
  app.innerHTML = `<div class="center-box"><div style="font-size:56px">📡</div><h2>${esc(e.message || 'خطا')}</h2>
    <button class="btn btn-gold" id="retry">تلاش دوباره</button></div>`;
  $('#retry').onclick = () => { app.innerHTML = '<div class="boot"><div class="spinner"></div></div>'; retry(); };
}

async function startLogin() {
  // ۱) نشست ذخیره‌شده
  if (loadToken()) {
    try { await refreshMe(); return enter(); } catch (e) { if (e.status === 0) return fatal(e, startLogin); setToken(null); }
  }
  // ۲) ثبت‌نام یا ورود با نام و رمز عبور (اولین چیزی که کاربر می‌بیند)
  loginScreen();
}

function loginScreen(error = '', mode = 'register') {
  const reg = mode === 'register';
  app.innerHTML = `<div class="screen no-nav"><div class="center-box" style="min-height:90vh">
    <div style="font-size:64px">📖</div>
    <h1 class="boot-logo" style="font-size:38px">واژه‌چی</h1>
    <p class="muted">هر کلمه، یک راز؛ هر مرحله، یک ماجراجویی!</p>
    <div class="card stack" style="text-align:start;width:100%;max-width:360px">
      <div class="row" role="tablist" style="gap:8px">
        <button class="btn btn-sm ${reg ? 'btn-gold' : 'btn-ghost'}" id="tab-reg" role="tab" aria-selected="${reg}">ثبت‌نام</button>
        <button class="btn btn-sm ${reg ? 'btn-ghost' : 'btn-gold'}" id="tab-in" role="tab" aria-selected="${!reg}">ورود</button>
      </div>
      <b>${reg ? 'نام و رمز عبور خود را انتخاب کن' : 'با نام و رمز عبورت وارد شو'}</b>
      ${error ? `<div class="notice warn" role="alert">${esc(error)}</div>` : ''}
      <label class="small muted" for="acc-name">نام</label>
      <input class="field" id="acc-name" placeholder="مثلاً علی" maxlength="32" autocomplete="username" autocapitalize="none">
      <label class="small muted" for="acc-pass">رمز عبور${reg ? ' (حداقل ۶ نویسه)' : ''}</label>
      <input class="field" id="acc-pass" type="password" dir="ltr" maxlength="72" autocomplete="${reg ? 'new-password' : 'current-password'}">
      ${reg ? `<label class="small muted" for="acc-pass2">تکرار رمز عبور</label>
      <input class="field" id="acc-pass2" type="password" dir="ltr" maxlength="72" autocomplete="new-password">` : ''}
      <button class="btn btn-gold btn-block" id="acc-go">${reg ? 'ثبت‌نام و شروع بازی' : 'ورود'}</button>
      ${reg ? '<p class="small muted">رمز عبور را فراموش نکن؛ امکان بازیابی خودکار وجود ندارد.</p>' : ''}
    </div>
  </div></div>`;
  $('#tab-reg').onclick = () => loginScreen('', 'register');
  $('#tab-in').onclick = () => loginScreen('', 'login');
  const submit = async () => {
    const name = $('#acc-name').value.trim(); const password = $('#acc-pass').value;
    if (name.length < 2) return toast('نام را وارد کن (حداقل ۲ نویسه).', 'err');
    if (reg && password.length < 6) return toast('رمز عبور باید حداقل ۶ نویسه باشد.', 'err');
    if (reg && password !== $('#acc-pass2').value) return toast('تکرار رمز عبور یکسان نیست.', 'err');
    const btn = $('#acc-go'); btn.disabled = true;
    try {
      const r = await post(reg ? '/api/auth/register' : '/api/auth/login', { name, password }, { auth: false });
      setToken(r.token); await refreshMe(); enter();
    } catch (e) { btn.disabled = false; toast(e.message, 'err'); }
  };
  $('#acc-go').onclick = submit;
  app.querySelectorAll('.field').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); }));
}

async function refreshMe() {
  me = await get('/api/me');
  const el = $('.coin.live');
  if (el) el.innerHTML = `<i></i>${fa(me.user.coins)}`;
  return me;
}

function enter() {
  if (!location.hash || location.hash === '#/') location.hash = '#/home';
  route();
}

// ───────────── مسیریابی ─────────────
const TABS = [
  ['home', 'خانه', ICONS.home], ['map', 'مراحل', ICONS.map], ['rewards', 'جوایز', ICONS.gift],
  ['top', 'برترین‌ها', ICONS.trophy], ['shop', 'فروشگاه', ICONS.shop], ['wallet', 'کیف پول', ICONS.wallet], ['profile', 'پروفایل', ICONS.user],
];

const go = (path) => { location.hash = `#/${path}`; };
const back = () => { if (history.length > 1) history.back(); else go('map'); };

function navBar(active) {
  const dot = (id) => (id === 'rewards' && me && (!me.daily.claimed) ? '<span class="dot"></span>' : '');
  return `<nav class="nav" aria-label="ناوبری اصلی"><div class="nav-inner">${TABS.map(([id, label, icon]) =>
    `<button data-tab="${id}" ${id === active ? 'aria-current="page"' : ''}>${icon}<span>${label}</span>${dot(id)}</button>`).join('')}</div></nav>`;
}

function shell(active, inner) {
  app.innerHTML = inner + navBar(active);
  $$('.nav [data-tab]').forEach((b) => (b.onclick = () => go(b.dataset.tab)));
}

async function route() {
  if (!me) return;
  const seq = ++renderSeq;
  if (stopScreen) { try { stopScreen(); } catch { /* ignore */ } stopScreen = null; }
  const [, name = 'home', arg] = location.hash.replace('#', '').split('/');
  window.scrollTo(0, 0);
  try {
    switch (name) {
      case 'home': await homeScreen(); break;
      case 'map': await mapScreen(); break;
      case 'land': await landScreen(Number(arg)); break;
      case 'stage': {
        app.innerHTML = '<div class="boot"><div class="spinner"></div></div>';
        await refreshMe(); // موجودی سکه/انبار ممکن است در دستگاه دیگر تغییر کرده باشد
        if (seq !== renderSeq) return;
        const cleanup = await mountStage(app, Number(arg), stageNav());
        if (seq !== renderSeq) cleanup && cleanup(); else stopScreen = cleanup;
        break;
      }
      case 'rewards': await rewardsScreen(); break;
      case 'top': await topScreen(); break;
      case 'shop': await shopScreen(); break;
      case 'wallet': await walletScreen(); break;
      case 'profile': await profileScreen(); break;
      default: go('home');
    }
  } catch (e) {
    if (seq !== renderSeq) return;
    if (e instanceof ApiError && e.status === 401) return;
    reportError(e.message, e.stack);
    app.innerHTML = `<div class="center-box"><div style="font-size:56px">⚠️</div><h2>${esc(e.message || 'خطا')}</h2>
      <div class="row"><button class="btn btn-gold" id="retry">تلاش دوباره</button><button class="btn btn-ghost" id="home">خانه</button></div></div>`;
    $('#retry').onclick = route; $('#home').onclick = () => go('home');
  }
}

function stageNav() {
  return {
    back: () => { const id = location.hash.split('/')[2]; const land = cfg.lands.find((l) => Number(id) >= l.from && Number(id) <= l.to); go(land ? `land/${land.id}` : 'map'); },
    go, openStage: (id) => go(`stage/${id}`),
    coins: () => me.user.coins, inventory: () => me.inventory, prices: () => cfg.prices, rewards: () => cfg.rewards,
    refreshMe: () => refreshMe().catch(() => {}),
  };
}

const coinChip = () => `<div class="coin live num" aria-label="موجودی سکه"><i></i>${fa(me.user.coins)}</div>`;
const lvlBar = (u) => u.next ? `<div class="progress" role="progressbar" aria-valuenow="${u.intoLevel}" aria-valuemax="${u.span}"><i style="width:${Math.round((u.intoLevel / u.span) * 100)}%"></i></div>` : '<div class="progress"><i style="width:100%"></i></div>';

// ───────────── خانه ─────────────
async function homeScreen() {
  const [lands, rw] = await Promise.all([get('/api/lands'), get('/api/rewards')]);
  await refreshMe();
  const u = me.user;
  const done = me.stats.completed;
  const pct = Math.round((done / cfg.totalStages) * 1000) / 10;
  const cont = me.continueStage;
  const nextLand = cont ? cfg.lands.find((l) => cont >= l.from && cont <= l.to) : null;
  const daily = rw.daily;
  const mis = rw.missions.filter((m) => !m.claimed);
  shell('home', `<div class="screen">
    <div class="topbar"><div class="pill violet">${esc(u.title)} · سطح ${fa(u.level)}</div>${coinChip()}</div>
    <div class="hero">
      <div class="row" style="gap:12px">${avatarHTML(u, 56)}<div><div class="hello">خوش آمدی،</div><div class="name">${esc(u.name)}</div></div></div>
      <p class="sub" style="margin:6px 0 14px">کتاب جادویی واژه‌ها شکسته؛ هر مرحله یک برگ از آن را پیدا می‌کند.</p>
      ${cont ? `<button class="btn btn-gold btn-block" id="cont">ادامه‌ی بازی — مرحله‌ی ${fa(cont)}</button>` : '<div class="pill green">همه‌ی مراحل موجود را کامل کرده‌ای 🎉</div>'}
    </div>
    <div class="stats" style="margin-top:12px">
      <div class="stat"><b class="num">${fa(done)}</b><span>مرحله‌ی کامل</span></div>
      <div class="stat"><b class="num">${fa(me.stats.noHint)}</b><span>بدون راهنما</span></div>
      <div class="stat"><b class="num">${fa(me.stats.bonusWords)}</b><span>کلمه‌ی اضافه</span></div>
    </div>
    <div class="card" style="margin-top:12px">
      <div class="row between"><b>سطح ${fa(u.level)} — ${esc(u.title)}</b><span class="small muted num">${u.next ? `${fa(u.intoLevel)} / ${fa(u.span)} XP` : 'بالاترین سطح'}</span></div>
      <div style="margin-top:8px">${lvlBar(u)}</div>
    </div>
    <div class="card">
      <div class="row between"><b>پیشرفت کلی</b><span class="num small muted">${fa(done)} از ${fa(cfg.totalStages)} مرحله (${fa(pct)}٪)</span></div>
      <div class="progress" style="margin-top:8px"><i style="width:${Math.max(pct, done ? 2 : 0)}%"></i></div>
      <p class="small muted" style="margin-top:6px">در حال حاضر ${fa(cfg.builtStages)} مرحله ساخته شده و مراحل بعدی به‌زودی اضافه می‌شوند.</p>
    </div>
    <div class="card"><div class="row"><div class="ic" style="font-size:30px">🎁</div>
      <div class="grow"><b>جایزه‌ی روزانه</b><div class="small muted">${daily.claimed ? `جایزه‌ی امروز گرفته شد؛ ${fmtCountdown(daily.nextInMs)} دیگر` : `${fa(daily.amount)} سکه منتظر توست`}</div></div>
      <button class="btn btn-gold btn-sm" id="daily" ${daily.claimed ? 'disabled' : ''}>${daily.claimed ? 'دریافت شد' : 'دریافت'}</button></div></div>
    <div class="card"><div class="row between"><b>مأموریت‌های روزانه</b><button class="btn btn-ghost btn-sm" id="allm">همه</button></div>
      <div class="list" style="margin-top:10px">${(mis.length ? mis : rw.missions).slice(0, 3).map(missionRow).join('') || '<div class="empty">مأموریتی نیست.</div>'}</div></div>
    ${nextLand ? `<button class="land" style="--a:${nextLand.theme.a};--b:${nextLand.theme.b};margin-top:12px" id="land-go"><span class="emoji">${LAND_EMOJI[nextLand.key]}</span>
      <h3>${esc(nextLand.name)}</h3><div class="blurb">${esc(nextLand.blurb)}</div><div class="meta">مرحله‌های ${fa(nextLand.from)} تا ${fa(nextLand.to)}</div></button>` : ''}
  </div>`);
  const c = $('#cont'); if (c) c.onclick = () => go(`stage/${cont}`);
  const l = $('#land-go'); if (l) l.onclick = () => go(`land/${nextLand.id}`);
  $('#allm').onclick = () => go('rewards');
  $('#daily').onclick = () => claimDaily();
  bindMissionButtons();
}

function missionRow(m) {
  const pct = Math.round((m.progress / m.target) * 100);
  return `<div class="item"><div class="grow"><div>${esc(m.title)}</div>
    <div class="progress" style="margin-top:6px"><i style="width:${pct}%"></i></div>
    <div class="small muted num">${fa(m.progress)} / ${fa(m.target)} · جایزه ${fa(m.reward)} سکه</div></div>
    <button class="btn btn-sm ${m.claimed ? 'btn-ghost' : 'btn-gold'}" data-mission="${esc(m.id)}" ${m.done && !m.claimed ? '' : 'disabled'}>${m.claimed ? 'دریافت شد' : 'دریافت'}</button></div>`;
}
function bindMissionButtons() {
  $$('[data-mission]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    try {
      const r = await post(`/api/rewards/mission/${b.dataset.mission}`);
      toast(r.already ? 'قبلاً دریافت شده.' : `+${fa(r.amount)} سکه 🎉`, 'gold');
      await refreshMe(); route();
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
}

async function claimDaily() {
  try {
    const r = await post('/api/rewards/daily');
    toast(r.already ? 'جایزه‌ی امروز را قبلاً گرفته‌ای.' : `+${fa(r.amount)} سکه‌ی روزانه 🎁`, 'gold');
    await refreshMe(); route();
  } catch (e) { toast(e.message, 'err'); }
}

// ───────────── نقشه ─────────────
async function mapScreen() {
  const { lands, continueStage } = await get('/api/lands');
  await refreshMe();
  shell('map', `<div class="screen">
    <div class="topbar"><h1 class="title">هفت سرزمین</h1>${coinChip()}</div>
    <p class="sub" style="margin-bottom:12px">کتاب اسرار را با گذر از هفت سرزمین کامل کن.</p>
    <div class="stack">${lands.map((l) => {
      const locked = l.built === 0;
      return `<button class="land ${locked ? 'locked' : ''}" style="--a:${l.theme.a};--b:${l.theme.b}" data-land="${l.id}">
        <span class="emoji">${LAND_EMOJI[l.key]}</span><h3>${fa(l.id)}. ${esc(l.name)}</h3>
        <div class="blurb">${esc(l.blurb)}</div>
        <div class="meta num">مرحله‌های ${fa(l.from)} تا ${fa(l.to)} · ${locked ? 'به‌زودی' : `${fa(l.completed)} از ${fa(l.total)} کامل${l.comingSoon ? ` (${fa(l.built)} مرحله ساخته شده)` : ''}`}</div>
        <div class="progress" style="margin-top:8px"><i style="width:${Math.max(l.percent, l.completed ? 3 : 0)}%"></i></div>
        ${l.rewardClaimed ? '<span class="pill gold" style="margin-top:8px">🏆 جایزه‌ی سرزمین دریافت شد</span>' : ''}</button>`;
    }).join('')}</div></div>`);
  $$('[data-land]').forEach((b) => (b.onclick = () => go(`land/${b.dataset.land}`)));
}

async function landScreen(id) {
  const land = cfg.lands.find((l) => l.id === id);
  if (!land) return go('map');
  const [{ stages }, { lands }] = await Promise.all([get(`/api/lands/${id}/stages`), get('/api/lands')]);
  const st = lands.find((l) => l.id === id);
  await refreshMe();
  const nodes = stages.map((s) => {
    const tag = s.kind === 'boss' ? '👑' : s.timed ? '⏱️' : s.story ? '📜' : s.difficulty === 'hard' ? '🔥' : '';
    return `<button class="node ${s.status}" data-stage="${s.id}" ${s.status === 'locked' ? 'aria-disabled="true"' : ''} aria-label="مرحله ${fa(s.id)} ${s.status === 'done' ? 'کامل' : s.status === 'locked' ? 'قفل' : 'باز'}">
      ${fa(s.id)}${tag ? `<span class="tag">${tag}</span>` : ''}${s.status === 'locked' ? '<span class="lock">🔒</span>' : ''}</button>`;
  }).join('');
  shell('map', `<div class="screen" style="--land-a:${land.theme.a};--land-b:${land.theme.b}">
    <div class="topbar"><button class="back" id="x-back" aria-label="بازگشت">→</button><h1 class="title">${esc(land.name)}</h1>${coinChip()}</div>
    <div class="card"><p>${esc(land.blurb)}</p><div class="small muted" style="margin:6px 0">${esc(land.special)}</div>
      <div class="row between"><span class="num small">${fa(st.completed)} از ${fa(st.total)} مرحله · ${fa(st.percent)}٪</span><span class="pill gold">جایزه‌ی پایان: ${fa(land.rewardCoins)} سکه</span></div>
      <div class="progress" style="margin-top:8px"><i style="width:${st.percent}%"></i></div>
      ${st.rewardReady && !st.rewardClaimed ? '<button class="btn btn-gold btn-block" id="land-claim" style="margin-top:10px">دریافت جایزه‌ی سرزمین</button>' : ''}</div>
    ${stages.length ? `<div class="stage-grid" style="margin:14px 0">${nodes}</div>
      <div class="legend"><span>🔵 باز</span><span>🟢 کامل</span><span>🔒 قفل</span><span>📜 داستان</span><span>⏱️ زمان‌دار</span><span>🔥 دشوار</span><span>👑 رئیس</span></div>
      ${st.comingSoon ? `<div class="notice" style="margin-top:12px">مراحل بیشتر این سرزمین به‌زودی اضافه می‌شود. تا اینجا ${fa(st.built)} مرحله آماده است.</div>` : ''}`
      : '<div class="empty card" style="margin-top:12px"><div style="font-size:48px">🚧</div><p>این سرزمین هنوز آماده نیست؛ به‌زودی باز می‌شود.</p></div>'}
  </div>`);
  $('#x-back').onclick = () => go('map');
  $$('[data-stage]').forEach((b) => (b.onclick = () => {
    if (b.classList.contains('locked')) return toast('ابتدا مرحله‌ی قبل را کامل کن 🔒');
    go(`stage/${b.dataset.stage}`);
  }));
  const lc = $('#land-claim');
  if (lc) lc.onclick = async () => { try { const r = await post(`/api/lands/${id}/claim`); toast(`+${fa(r.amount)} سکه‌ی جایزه‌ی سرزمین 🏆`, 'gold'); await refreshMe(); route(); } catch (e) { toast(e.message, 'err'); } };
}

// ───────────── جوایز ─────────────
async function rewardsScreen() {
  const rw = await get('/api/rewards');
  await refreshMe();
  const d = rw.daily;
  const ICONS = ['📣', '🛡️', '⭐', '🎯'];
  const ch = rw.channels.map((c, i) => `<div class="card chcard" data-ch="${esc(c.id)}">
      <div class="row"><div class="ic" style="font-size:34px">${ICONS[i % ICONS.length]}</div>
        <div class="grow"><b>${esc(c.name)}</b><div class="small muted">${esc(c.description)}</div></div>
        <span class="pill gold">🪙 ${fa(c.reward)}</span></div>
      <div class="row" style="margin-top:12px;flex-wrap:wrap">
        <button class="btn btn-violet btn-sm" data-open="${esc(c.id)}">${c.opened && !c.claimed ? 'باز کردن دوباره‌ی کانال' : 'عضویت در کانال'}</button>
        <button class="btn btn-gold btn-sm" data-claim="${esc(c.id)}" ${c.claimed || !c.opened ? 'disabled' : ''}>${c.claimed ? `${fa(c.reward)} سکه دریافت شد ✓` : `دریافت ${fa(c.reward)} سکه`}</button></div>
      ${!c.claimed && !c.opened ? '<div class="small muted" style="margin-top:8px">اول وارد کانال شو، بعد برگرد و سکه را دریافت کن.</div>' : ''}</div>`).join('');
  shell('rewards', `<div class="screen">
    <div class="topbar"><h1 class="title">جوایز</h1>${coinChip()}</div>
    <div class="card"><div class="row"><div class="ic" style="font-size:34px">🎁</div>
      <div class="grow"><b>جایزه‌ی روزانه</b><div class="small muted">${d.claimed ? `بعدی: ${fmtCountdown(d.nextInMs)} دیگر (نیمه‌شب به وقت تهران)` : `${fa(d.amount)} سکه — هر روز یک‌بار`}</div></div>
      <button class="btn btn-gold btn-sm" id="daily" ${d.claimed ? 'disabled' : ''}>${d.claimed ? 'دریافت شد' : 'دریافت'}</button></div></div>
    <h2 style="margin:18px 0 8px;font-size:18px">مأموریت‌های روزانه</h2>
    <div class="card"><div class="list">${rw.missions.map(missionRow).join('') || '<div class="empty">مأموریتی نیست.</div>'}</div></div>
    <h2 style="margin:18px 0 8px;font-size:18px">سکه‌ی رایگان</h2>
    ${ch}
  </div>`);
  $('#daily').onclick = claimDaily;
  bindMissionButtons();
  $$('[data-open]').forEach((b) => (b.onclick = async () => {
    const c = rw.channels.find((x) => x.id === b.dataset.open);
    try { await post(`/api/rewards/channel/${c.id}/open`); } catch (e) { return toast(e.message, 'err'); }
    eitaa.openLink(c.url);
    if (!c.opened) { c.opened = true; const card = b.closest('.chcard'); const cl = card.querySelector('[data-claim]'); if (cl && !c.claimed) cl.disabled = false; const hint = card.querySelector('.muted.small, .small.muted'); if (hint && /اول وارد/.test(hint.textContent)) hint.remove(); }
  }));
  $$('[data-claim]').forEach((b) => (b.onclick = async () => {
    b.disabled = true; // کلیک چندباره: سرور هم یک‌بار می‌پردازد
    try {
      const r = await post(`/api/rewards/channel/${b.dataset.claim}/claim`);
      if (!r.already) confetti(60);
      toast(r.already ? 'قبلاً دریافت شده.' : `${fa(r.amount)} سکه دریافت شد 🎉`, 'gold');
      await refreshMe(); route();
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
}

// ───────────── فروشگاه ─────────────
async function shopScreen() {
  const shop = await get('/api/shop');
  await refreshMe();
  const ICON = { letter: '🔤', remove_extras: '🧹', riddle_hint: '💡', reveal_word: '🧩', solve: '✨' };
  shell('shop', `<div class="screen">
    <div class="topbar"><h1 class="title">فروشگاه</h1>${coinChip()}</div>
    <p class="sub" style="margin-bottom:12px">راهنماها را بخر و در هر مرحله به‌کار ببر. هنگام بازی هم می‌توانی مستقیم با سکه پرداخت کنی.</p>
    <div class="list">${shop.items.map((it) => `<div class="card"><div class="item"><div class="ic">${ICON[it.kind]}</div>
      <div class="grow"><b>${esc(it.title)}</b><div class="small muted">${esc(it.desc)}</div><div class="small num" style="margin-top:2px">در انبار: <b>${fa(shop.inventory[it.kind] || 0)}</b></div></div>
      <button class="btn btn-gold btn-sm" data-buy="${it.kind}" data-price="${it.price}" data-title="${esc(it.title)}"><span class="num">${fa(it.price)}</span> سکه</button></div></div>`).join('')}</div>
  </div>`);
  $$('[data-buy]').forEach((b) => (b.onclick = async () => {
    const price = Number(b.dataset.price);
    if (me.user.coins < price) return toast(`سکه‌ی کافی نداری (نیاز: ${fa(price)}، موجودی: ${fa(me.user.coins)}).`, 'err');
    const ok = await confirmSheet({ title: `خرید «${b.dataset.title}»`, body: `<b class="num">${fa(price)}</b> سکه از موجودی <span class="num">${fa(me.user.coins)}</span> کم می‌شود.`, ok: `پرداخت ${fa(price)} سکه` });
    if (!ok) return;
    b.disabled = true;
    const purchaseId = newId();
    try {
      let r;
      for (let i = 0; ; i++) { try { r = await post('/api/shop/buy', { kind: b.dataset.buy, purchaseId, confirm: true }, { retries: 0 }); break; } catch (e) { if (e.status === 0 && i < 2) continue; throw e; } }
      toast('خرید انجام شد ✓', 'ok'); await refreshMe(); route();
    } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
}

// ───────────── کیف پول ─────────────
async function walletScreen() {
  const w = await get('/api/wallet');
  await refreshMe();
  let rows = w.rows; let next = w.nextBefore;
  const tx = (r) => `<div class="tx"><div class="grow"><b>${esc(KIND_LABEL[r.kind] || 'تراکنش')}</b>${r.reason ? `<div class="small muted">${esc(r.reason)}</div>` : ''}<div class="small muted">${fmtDateTime(r.created_at)}</div></div>
    <div style="text-align:end"><div class="amt num ${r.delta > 0 ? 'pos' : 'neg'}" dir="ltr">${r.delta > 0 ? '+' : '−'}${fa(Math.abs(r.delta))}</div><div class="small muted num">مانده: ${fa(r.balance_after)}</div></div></div>`;
  shell('wallet', `<div class="screen">
    <div class="topbar"><h1 class="title">کیف پول</h1><span></span></div>
    <div class="hero"><div class="hello">موجودی سکه</div><div class="name num" style="font-size:38px;color:var(--gold)">${fa(w.coins)}</div>
      <div class="row" style="margin-top:10px"><span class="pill green">دریافتی: ${fa(w.totals.earned)}</span><span class="pill red">هزینه: ${fa(w.totals.spent)}</span></div></div>
    <h2 style="margin:18px 0 8px;font-size:18px">تاریخچه‌ی تراکنش‌ها</h2>
    <div class="card" id="txs">${rows.length ? rows.map(tx).join('') : '<div class="empty">هنوز تراکنشی نداری. جایزه‌ی روزانه‌ات را بگیر!</div>'}</div>
    ${next ? '<button class="btn btn-ghost btn-block" id="more" style="margin-top:10px">نمایش بیشتر</button>' : ''}</div>`);
  const more = $('#more');
  if (more) more.onclick = async () => {
    const r = await get(`/api/wallet?before=${next}`);
    $('#txs').insertAdjacentHTML('beforeend', r.rows.map(tx).join(''));
    next = r.nextBefore; if (!next) more.remove();
  };
}

// ───────────── پروفایل ─────────────
async function profileScreen() {
  await refreshMe();
  const u = me.user;
  shell('profile', `<div class="screen">
    <div class="topbar"><h1 class="title">پروفایل</h1>${coinChip()}</div>
    <div class="hero"><div class="row" style="gap:14px"><button class="av-btn" id="change-av" aria-label="تغییر عکس پروفایل">${avatarHTML(u, 84)}<span class="av-edit">✎</span></button>
      <div class="grow"><div class="name">${esc(u.name)}</div><button class="btn btn-ghost btn-sm" id="change-av2" style="margin-top:6px">تغییر عکس</button></div></div>
      <div class="row" style="margin-top:10px"><span class="pill violet">${esc(u.title)}</span><span class="pill gold num">سطح ${fa(u.level)}</span></div>
      <div style="margin-top:12px">${lvlBar(u)}</div>
      <div class="small muted num" style="margin-top:4px">${u.next ? `${fa(u.xp)} XP — ${fa(u.next - u.xp)} امتیاز تا سطح بعدی` : `${fa(u.xp)} XP — بالاترین سطح`}</div></div>
    <div class="stats" style="margin-top:12px">
      <div class="stat"><b class="num">${fa(me.stats.completed)}</b><span>مرحله‌ی کامل</span></div>
      <div class="stat"><b class="num">${fa(me.stats.bosses)}</b><span>رئیس شکست‌خورده</span></div>
      <div class="stat"><b class="num">${fa(me.achievements.filter((a) => a.unlockedAt).length)}/${fa(me.achievements.length)}</b><span>دستاورد</span></div>
    </div>
    <h2 style="margin:18px 0 8px;font-size:18px">دستاوردها</h2>
    <div class="list">${me.achievements.map((a) => `<div class="card ach ${a.unlockedAt ? 'on' : ''}"><div class="item"><div class="ic">${a.unlockedAt ? '🏅' : '🔒'}</div><div class="grow"><b>${esc(a.title)}</b><div class="small muted">${esc(a.desc)}</div></div></div></div>`).join('')}</div>
    <h2 style="margin:18px 0 8px;font-size:18px">راهنمای انبار</h2>
    <div class="card small num">${Object.entries(me.inventory).map(([k, v]) => `${esc(cfg.hints.find((h) => h.kind === k)?.title || k)}: <b>${fa(v)}</b>`).join('<br>')}</div>
    <h2 style="margin:18px 0 8px;font-size:18px">تنظیمات</h2>
    <div class="card stack">
      <label class="small muted" for="nm">نام نمایشی</label>
      <div class="row"><input class="field grow" id="nm" value="${esc(u.name)}" maxlength="40"><button class="btn btn-violet btn-sm" id="save-nm">ذخیره</button></div>
      <button class="btn btn-ghost btn-block" id="review">مرور مراحل قبلی</button>
      ${me.isAdmin ? '<a class="btn btn-ghost btn-block" href="/admin" style="text-decoration:none">پنل مدیریت</a>' : ''}
      <button class="btn btn-danger btn-block" id="logout">خروج از حساب</button>
    </div></div>`);
  $('#change-av').onclick = $('#change-av2').onclick = avatarSheet;
  $('#save-nm').onclick = async () => { try { await post('/api/me/name', { name: $('#nm').value }); toast('ذخیره شد ✓', 'ok'); refreshMe(); } catch (e) { toast(e.message, 'err'); } };
  $('#review').onclick = () => go('map');
  $('#logout').onclick = async () => { if (await confirmSheet({ title: 'خروج از حساب؟', body: 'پیشرفت تو روی سرور ذخیره است و با ورود دوباره برمی‌گردد.', ok: 'خروج', danger: true })) { setToken(null); me = null; location.hash = ''; startLogin(); } };
}

// ───────────── انتخاب عکس پروفایل ─────────────
async function avatarSheet() {
  const cur = me.user.avatar;
  const grid = AVATAR_EMOJI.map((_, i) => `<button class="av-pick ${cur === `preset:${i + 1}` ? 'sel' : ''}" data-preset="${i + 1}" aria-label="عکس ${fa(i + 1)}">${avatarHTML({ avatar: `preset:${i + 1}` }, 56)}</button>`).join('');
  const p = sheet(`<h2>عکس پروفایل</h2><div class="av-grid">${grid}</div>
    <div class="actions"><label class="btn btn-violet" for="av-file" style="cursor:pointer">📷 انتخاب از گالری</label>
    <input id="av-file" type="file" accept="image/*" hidden><button class="btn btn-ghost" data-act="no">بستن</button></div>
    <p class="small muted" style="margin-top:10px">عکس و نام تو در جدول «برترین‌ها» برای بقیه‌ی بازیکنان دیده می‌شود. عکس به‌صورت مربع کوچک می‌شود.</p>`);
  const ov = document.querySelector('.overlay:last-child');
  const close = () => ov?.querySelector('[data-act="no"]')?.click();
  const done = async (fn) => { try { await fn(); await refreshMe(); close(); toast('عکس پروفایل ذخیره شد ✓', 'ok'); route(); } catch (e) { toast(e.message, 'err'); } };
  ov?.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => done(() => post('/api/me/avatar', { preset: Number(b.dataset.preset) }))));
  const f = ov?.querySelector('#av-file');
  if (f) f.onchange = () => done(async () => { const image = await fileToAvatarDataUrl(f.files[0]); await post('/api/me/avatar/upload', { image }); });
  await p;
}

// ───────────── برترین‌ها ─────────────
let topBy = 'coins';
async function topScreen() {
  await refreshMe();
  const r = await get(`/api/leaderboard?by=${topBy}`);
  const medal = (n) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : `<span class="num">${fa(n)}</span>`);
  const row = (x) => `<div class="card lb ${x.me ? 'me' : ''} ${x.rank <= 3 ? `top${x.rank}` : ''}"><div class="item">
      <div class="rank">${medal(x.rank)}</div>${avatarHTML(x, 46)}
      <div class="grow"><b>${esc(x.name)}${x.me ? ' (تو)' : ''}</b><div class="small muted num">سطح ${fa(x.level)}</div></div>
      <div class="lbv"><b class="num">${fa(topBy === 'coins' ? x.coins : x.stages)}</b><span class="small muted">${topBy === 'coins' ? 'سکه' : 'مرحله'}</span></div></div></div>`;
  shell('top', `<div class="screen">
    <div class="topbar"><h1 class="title">🏆 برترین‌ها</h1>${coinChip()}</div>
    <div class="seg" role="tablist"><button role="tab" data-by="coins" aria-selected="${topBy === 'coins'}">بیشترین سکه</button><button role="tab" data-by="stages" aria-selected="${topBy === 'stages'}">بیشترین مرحله</button></div>
    <div class="list">${r.top.map(row).join('') || '<div class="empty">هنوز کسی در جدول نیست.</div>'}</div>
    ${r.me && r.me.rank > r.top.length ? `<div class="small muted" style="text-align:center;margin:12px 0 6px">رتبه‌ی تو</div>${row(r.me)}` : ''}
    <p class="small muted" style="text-align:center;margin-top:14px">از ${fa(r.total)} بازیکن · جدول با هر بار ورود به‌روز می‌شود</p></div>`);
  $$('[data-by]').forEach((b) => (b.onclick = () => { topBy = b.dataset.by; route(); }));
}

boot();
