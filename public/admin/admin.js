// پنل مدیریت. همه‌ی کنترل دسترسی در سرور انجام می‌شود؛ این صفحه فقط یک رابط است و بدون توکن مدیر هیچ داده‌ای نمی‌گیرد.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const root = $('#root');
const KEY = 'vazhechi.admin';
let token = null;
try { token = sessionStorage.getItem(KEY); } catch { /* ignore */ }

const toast = (m, k = '') => { const e = document.createElement('div'); e.className = `toast ${k}`; e.textContent = m; $('#toasts').appendChild(e); setTimeout(() => e.remove(), 3200); };
const rid = () => 'req-' + [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('');
const dt = (ms) => (ms ? new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tehran' }).format(new Date(ms)) : '—');

async function api(method, path, body) {
  const res = await fetch(`/api/admin${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/login') { logout(); throw new Error('نشست مدیر منقضی شد.'); }
  if (!res.ok) throw new Error(j.message || 'خطا');
  return j;
}
function logout() { token = null; try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } loginView(); }

function loginView() {
  root.innerHTML = `<div class="wrap" style="max-width:420px;margin-top:12vh"><div class="card"><h1>پنل مدیریت واژه‌چی</h1>
    <label for="pw">رمز مدیر</label><input id="pw" type="password" autocomplete="current-password">
    <div class="row" style="margin-top:12px"><button class="primary grow" id="go">ورود</button></div>
    <p class="small muted">دسترسی فقط در سرور بررسی می‌شود. اگر شناسه‌ی ایتای شما در ADMIN_IDS است، می‌توانید از داخل بازی (پروفایل ← پنل مدیریت) وارد شوید.</p></div></div>`;
  const go = async () => {
    try { const r = await api('POST', '/login', { password: $('#pw').value }); token = r.token; try { sessionStorage.setItem(KEY, token); } catch { /* ignore */ } main(); } catch (e) { toast(e.message, 'err'); }
  };
  $('#go').onclick = go; $('#pw').addEventListener('keydown', (e) => e.key === 'Enter' && go());
}

const TABS = [['dash', 'داشبورد'], ['users', 'کاربران'], ['channels', 'مأموریت کانال'], ['stages', 'مراحل'], ['settings', 'پاداش و قیمت'], ['missions', 'مأموریت روزانه'], ['logs', 'خطا و فعالیت مشکوک'], ['backup', 'پشتیبان']];
let tab = 'dash';

function main() {
  root.innerHTML = `<div class="wrap"><header class="bar"><h1>پنل مدیریت واژه‌چی</h1><button id="out">خروج</button></header>
    <div class="tabs" role="tablist">${TABS.map(([id, l]) => `<button role="tab" data-t="${id}" aria-selected="${id === tab}">${l}</button>`).join('')}</div><div id="view"></div></div>`;
  $('#out').onclick = logout;
  $$('[data-t]').forEach((b) => (b.onclick = () => { tab = b.dataset.t; main(); }));
  const v = $('#view');
  ({ dash, users, channels, stages, settings, missions, logs, backup })[tab](v).catch((e) => { v.innerHTML = `<p class="err">${esc(e.message)}</p>`; });
}

async function dash(v) {
  const s = await api('GET', '/stats');
  const items = [['کاربران', s.users], ['فعال ۲۴ ساعت', s.active24h], ['فعال ۷ روز', s.active7d], ['مجموع سکه‌ها', s.totalCoins], ['مراحل کامل‌شده', s.completedStages], ['مراحل موجود', s.stages], ['درخواست کانال در انتظار', s.pendingChannels], ['خطای ۲۴ ساعت', s.errors24h], ['مشکوک ۲۴ ساعت', s.suspicious24h]];
  v.innerHTML = `<div class="grid">${items.map(([l, n]) => `<div class="stat"><b class="num">${Number(n).toLocaleString('fa-IR')}</b><span>${l}</span></div>`).join('')}</div><p class="muted small">روز جاری (تهران): ${esc(s.today)}</p>`;
}

async function users(v) {
  v.innerHTML = `<div class="card"><div class="row"><input id="q" class="grow" placeholder="جست‌وجو با شناسه‌ی ایتا، نام یا نام‌کاربری"><button class="primary" id="s">جست‌وجو</button></div></div><div id="list"></div><div id="detail"></div>`;
  const load = async () => {
    const r = await api('GET', `/users?q=${encodeURIComponent($('#q').value)}`);
    $('#list').innerHTML = `<div class="card"><table><tr><th>شناسه</th><th>نام</th><th>سکه</th><th>سطح</th><th>مراحل</th><th>آخرین بازدید</th></tr>${r.users.map((u) => `<tr class="click" data-u="${esc(u.id)}"><td dir="ltr">${esc(u.id)}</td><td>${esc(u.name)} ${u.banned ? '<span class="pill red">مسدود</span>' : ''}</td><td class="num">${u.coins}</td><td>${u.level}</td><td>${u.done}</td><td>${dt(u.last_seen)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">کاربری پیدا نشد.</td></tr>'}</table></div>`;
    $$('[data-u]').forEach((tr) => (tr.onclick = () => detail(tr.dataset.u)));
  };
  $('#s').onclick = load; $('#q').addEventListener('keydown', (e) => e.key === 'Enter' && load());
  await load();
  async function detail(id) {
    const d = await api('GET', `/users/${encodeURIComponent(id)}`);
    const u = d.user;
    $('#detail').innerHTML = `<div class="card"><h2>${esc(u.name)} <span class="muted small" dir="ltr">${esc(u.id)}</span></h2>
      <div class="grid"><div class="stat"><b class="num">${u.coins}</b><span>سکه</span></div><div class="stat"><b>${u.level} — ${esc(u.title)}</b><span>سطح</span></div><div class="stat"><b class="num">${u.xp}</b><span>XP</span></div><div class="stat"><b>${d.stats.completed}</b><span>مرحله‌ی کامل (آخرین: ${d.lastStage ?? '—'})</span></div></div>
      <h2>تغییر سکه (با دلیل)</h2><div class="row"><input id="delta" type="number" step="1" placeholder="مقدار (منفی = کسر)" style="width:180px"><input id="reason" class="grow" placeholder="دلیل (الزامی)"><button class="primary" id="adj">اعمال</button><button class="${u.banned ? '' : 'danger'}" id="ban">${u.banned ? 'رفع مسدودی' : 'مسدود کردن'}</button></div>
      <h2>تاریخچه‌ی تراکنش‌ها</h2><table><tr><th>زمان</th><th>نوع</th><th>مقدار</th><th>مانده</th><th>شرح</th></tr>${d.ledger.rows.map((r) => `<tr><td>${dt(r.created_at)}</td><td>${esc(r.kind)}</td><td class="num ${r.delta > 0 ? 'ok' : 'err'}" dir="ltr">${r.delta > 0 ? '+' : ''}${r.delta}</td><td class="num">${r.balance_after}</td><td>${esc(r.reason || '')}</td></tr>`).join('')}</table></div>`;
    let reqId = rid(); // شناسه‌ی یکتا: کلیک مکرر دوبار اعمال نمی‌شود
    $('#adj').onclick = async () => {
      try { await api('POST', `/users/${encodeURIComponent(id)}/coins`, { delta: Number($('#delta').value), reason: $('#reason').value, requestId: reqId }); toast('اعمال شد', 'ok'); reqId = rid(); detail(id); } catch (e) { toast(e.message, 'err'); }
    };
    $('#ban').onclick = async () => { try { await api('POST', `/users/${encodeURIComponent(id)}/ban`, { banned: !u.banned }); detail(id); } catch (e) { toast(e.message, 'err'); } };
  }
}

async function channels(v) {
  const r = await api('GET', '/channels');
  v.innerHTML = `<div class="card"><p class="muted small">مأموریت‌ها بر پایه‌ی خوداظهاری کاربرند؛ عضویت واقعی بررسی نمی‌شود. هر تغییر در سابقه‌ی مدیر ثبت می‌شود.</p></div>` + r.channels.map((c) => `<div class="card" data-id="${esc(c.id)}">
    <div class="row"><b dir="ltr">${esc(c.id)}</b><span class="muted small">دریافت‌کننده: ${c.recipients} نفر · مجموع پرداخت: ${c.paid} سکه</span></div>
    <div class="row"><div class="grow"><label>نام</label><input data-f="name" value="${esc(c.name)}"></div><div class="grow"><label>لینک</label><input data-f="url" dir="ltr" value="${esc(c.url)}"></div><div><label>پاداش</label><input data-f="reward" type="number" min="0" value="${c.reward}" style="width:100px"></div></div>
    <div><label>توضیح</label><input data-f="description" value="${esc(c.description)}"></div>
    <div class="row"><label><input type="checkbox" data-f="active" ${c.active ? 'checked' : ''}> فعال</label><button class="primary" data-save="${esc(c.id)}">ذخیره</button><button data-pay="${esc(c.id)}">تاریخچه‌ی پرداخت</button></div><div class="pay"></div></div>`).join('');
  $$('[data-save]').forEach((b) => (b.onclick = async () => {
    const card = b.closest('.card'); const f = (k) => card.querySelector(`[data-f="${k}"]`);
    try { await api('PUT', `/channels/${b.dataset.save}`, { name: f('name').value, url: f('url').value, description: f('description').value, reward: Number(f('reward').value), active: f('active').checked }); toast('ذخیره شد', 'ok'); channels(v); } catch (e) { toast(e.message, 'err'); }
  }));
  $$('[data-pay]').forEach((b) => (b.onclick = async () => {
    const p = await api('GET', `/channels/${b.dataset.pay}/payouts`);
    b.closest('.card').querySelector('.pay').innerHTML = `<table><tr><th>زمان</th><th>کاربر</th><th>سکه</th></tr>${p.payouts.map((x) => `<tr><td>${dt(x.created_at)}</td><td>${esc(x.name)} <span class="muted small" dir="ltr">${esc(x.user_id)}</span></td><td>${x.delta}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">هنوز پرداختی نیست.</td></tr>'}</table>`;
  }));
}

async function stages(v) {
  const r = await api('GET', '/stages');
  v.innerHTML = `<div class="card"><div class="row"><button class="primary" id="newr">افزودن چیستان</button><button id="newj">افزودن/ویرایش مرحله با JSON</button><span class="muted small">${r.stages.length} مرحله</span></div></div>
    <div class="card"><table><tr><th>#</th><th>عنوان</th><th>نوع</th><th>دشواری</th><th>بخش‌ها</th><th></th></tr>${r.stages.map((s) => `<tr><td>${s.id}</td><td>${esc(s.title)}</td><td>${esc(s.kind)}</td><td>${esc(s.difficulty)}</td><td>${s.parts.join('، ')}</td><td><button data-e="${s.id}">ویرایش</button> <button class="danger" data-d="${s.id}">حذف</button></td></tr>`).join('')}</table></div><div id="ed"></div>`;
  $$('[data-d]').forEach((b) => (b.onclick = async () => { if (!confirm(`مرحله‌ی ${b.dataset.d} حذف شود؟ (پیشرفت کاربران ثبت‌شده می‌ماند)`)) return; try { await api('DELETE', `/stages/${b.dataset.d}`); toast('حذف شد', 'ok'); stages(v); } catch (e) { toast(e.message, 'err'); } }));
  $$('[data-e]').forEach((b) => (b.onclick = async () => { const s = await api('GET', `/stages/${b.dataset.e}`); jsonEditor(v, JSON.stringify(s.stage, null, 2), Number(b.dataset.e)); }));
  $('#newj').onclick = () => jsonEditor(v, JSON.stringify({ id: r.stages.length + 1, land: 1, kind: 'riddle', difficulty: 'normal', title: 'عنوان', parts: [{ type: 'riddle', question: 'متن چیستان…', answers: ['پاسخ'], hint: 'راهنما' }] }, null, 2));
  $('#newr').onclick = () => {
    $('#ed').innerHTML = `<div class="card"><h2>چیستان جدید</h2><div class="row"><div><label>شماره‌ی مرحله</label><input id="rid" type="number" min="1" max="1000" value="${Math.max(0, ...r.stages.map((s) => s.id)) + 1}" style="width:120px"></div><div class="grow"><label>عنوان</label><input id="rt"></div></div>
      <label>متن چیستان</label><textarea id="rq" style="min-height:80px;direction:rtl;text-align:right;font-family:inherit;font-size:15px"></textarea>
      <label>پاسخ‌های معتبر (هر خط یک پاسخ؛ مترادف‌ها را هم بنویسید)</label><textarea id="ra" style="min-height:90px;direction:rtl;text-align:right;font-family:inherit;font-size:15px"></textarea>
      <label>راهنما (اختیاری)</label><input id="rh"><label>دشواری</label><select id="rd"><option value="normal">ساده</option><option value="hard">دشوار</option></select>
      <div class="row" style="margin-top:10px"><button class="primary" id="rs">ذخیره</button></div></div>`;
    $('#rs').onclick = async () => {
      try { await api('POST', '/riddle', { id: Number($('#rid').value), title: $('#rt').value || 'چیستان', question: $('#rq').value, answers: $('#ra').value.split('\n').map((x) => x.trim()).filter(Boolean), hint: $('#rh').value || undefined, difficulty: $('#rd').value }); toast('ذخیره شد', 'ok'); stages(v); } catch (e) { toast(e.message, 'err'); }
    };
  };
}

function jsonEditor(v, text, id) {
  $('#ed').innerHTML = `<div class="card"><h2>ویرایش JSON مرحله</h2><textarea id="js">${esc(text)}</textarea><div class="row" style="margin-top:8px"><button id="val">اعتبارسنجی</button><button class="primary" id="sv">ذخیره</button></div><pre id="out" hidden></pre></div>`;
  const parse = () => { try { return JSON.parse($('#js').value); } catch (e) { toast('JSON نامعتبر: ' + e.message, 'err'); return null; } };
  $('#val').onclick = async () => { const s = parse(); if (!s) return; const r = await api('POST', '/stages/validate', { stage: s }); const o = $('#out'); o.hidden = false; o.textContent = r.errors.length ? r.errors.join('\n') : '✓ معتبر است'; };
  $('#sv').onclick = async () => { const s = parse(); if (!s) return; try { await api('PUT', `/stages/${id ?? s.id}`, { stage: s }); toast('ذخیره شد', 'ok'); stages(v); } catch (e) { toast(e.message, 'err'); const o = $('#out'); o.hidden = false; o.textContent = e.message; } };
}

const GROUP = { rewards: ['پاداش مراحل (سکه)', { normal: 'مرحله‌ی معمولی', combo: 'مرحله‌ی ترکیبی', hard: 'مرحله‌ی دشوار', boss: 'مرحله‌ی رئیس', bonusWord: 'کلمه‌ی اضافه', noHint: 'پاداش حل بدون راهنما', dailyMission: 'مأموریت روزانه (پیش‌فرض)' }], prices: ['قیمت راهنماها (سکه)', { letter: 'نمایش یک حرف', remove_extras: 'حذف حروف اضافه', riddle_hint: 'راهنمایی چیستان', reveal_word: 'آشکار کردن کلمه‌ی جدول', solve: 'حل کامل یک سؤال' }], xp: ['امتیاز تجربه (XP)', { normal: 'مرحله‌ی معمولی', combo: 'ترکیبی', hard: 'دشوار', boss: 'رئیس', bonusWord: 'کلمه‌ی اضافه', daily: 'جایزه‌ی روزانه', mission: 'مأموریت', achievement: 'دستاورد' }] };
async function settings(v) {
  const { settings: s } = await api('GET', '/settings');
  v.innerHTML = `<div class="card"><p class="muted small">جایزه‌ی روزانه (۲۰ سکه) و پاداش کانال‌ها (۱۰۰ سکه) طبق مشخصات ثابت‌اند و از اینجا تغییر نمی‌کنند.</p>${Object.entries(GROUP).map(([g, [title, keys]]) => `<h2>${title}</h2><div class="grid">${Object.entries(keys).map(([k, l]) => `<div><label>${l}</label><input type="number" min="0" step="1" data-g="${g}" data-k="${k}" value="${s[g][k]}"></div>`).join('')}</div>`).join('')}<div class="row" style="margin-top:14px"><button class="primary" id="sv">ذخیره‌ی تنظیمات</button></div></div>`;
  $('#sv').onclick = async () => {
    const body = {};
    $$('[data-g]').forEach((i) => { (body[i.dataset.g] ||= {})[i.dataset.k] = Number(i.value); });
    try { await api('PUT', '/settings', body); toast('ذخیره شد', 'ok'); } catch (e) { toast(e.message, 'err'); }
  };
}

async function missions(v) {
  const { missions: ms, missionKinds } = { ...(await api('GET', '/missions')), missionKinds: ['complete_stages', 'bonus_words', 'no_hint_stage'] };
  const kinds = { complete_stages: 'کامل کردن مرحله', bonus_words: 'یافتن کلمه‌ی اضافه', no_hint_stage: 'حل بدون راهنما' };
  v.innerHTML = `<div class="card"><table><tr><th>شناسه</th><th>عنوان</th><th>نوع</th><th>هدف</th><th>جایزه</th><th>فعال</th><th></th></tr>${ms.map((m) => `<tr data-m="${esc(m.id)}"><td dir="ltr">${esc(m.id)}</td><td><input value="${esc(m.title)}" data-f="title"></td><td><select data-f="kind">${missionKinds.map((k) => `<option value="${k}" ${k === m.kind ? 'selected' : ''}>${kinds[k]}</option>`).join('')}</select></td><td><input type="number" min="1" value="${m.target}" data-f="target" style="width:80px"></td><td><input type="number" min="1" value="${m.reward}" data-f="reward" style="width:90px"></td><td><input type="checkbox" data-f="active" ${m.active ? 'checked' : ''} style="width:auto"></td><td><button class="primary" data-save>ذخیره</button></td></tr>`).join('')}</table>
    <h2>مأموریت جدید</h2><div class="row"><input id="nid" placeholder="شناسه‌ی انگلیسی (مثلاً stages5)" dir="ltr" style="width:200px"><input id="nt" class="grow" placeholder="عنوان"><select id="nk" style="width:200px">${missionKinds.map((k) => `<option value="${k}">${kinds[k]}</option>`).join('')}</select><input id="ng" type="number" min="1" placeholder="هدف" style="width:90px"><input id="nr" type="number" min="1" placeholder="جایزه" style="width:90px"><button class="primary" id="add">افزودن</button></div></div>`;
  const put = async (id, body) => { try { await api('PUT', `/missions/${encodeURIComponent(id)}`, body); toast('ذخیره شد', 'ok'); missions(v); } catch (e) { toast(e.message, 'err'); } };
  $$('[data-save]').forEach((b) => (b.onclick = () => {
    const tr = b.closest('tr'); const f = (n) => $(`[data-f="${n}"]`, tr);
    put(tr.dataset.m, { title: f('title').value, kind: f('kind').value, target: Number(f('target').value), reward: Number(f('reward').value), active: f('active').checked });
  }));
  $('#add').onclick = () => put($('#nid').value, { title: $('#nt').value, kind: $('#nk').value, target: Number($('#ng').value), reward: Number($('#nr').value), active: true });
}

async function logs(v) {
  const [e, s, a] = await Promise.all([api('GET', '/errors'), api('GET', '/suspicious'), api('GET', '/audit')]);
  v.innerHTML = `<div class="card"><h2>گزارش خطا</h2><table><tr><th>زمان</th><th>منبع</th><th>پیام</th><th>کاربر</th></tr>${e.errors.map((x) => `<tr><td>${dt(x.created_at)}</td><td>${esc(x.source)}</td><td>${esc(x.message)}</td><td dir="ltr">${esc(x.user_id || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">خطایی ثبت نشده.</td></tr>'}</table></div>
    <div class="card"><h2>فعالیت‌های مشکوک</h2><table><tr><th>زمان</th><th>نوع</th><th>جزئیات</th><th>کاربر</th></tr>${s.items.map((x) => `<tr><td>${dt(x.created_at)}</td><td>${esc(x.kind)}</td><td>${esc(x.detail || '')}</td><td dir="ltr">${esc(x.user_id || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">موردی نیست.</td></tr>'}</table></div>
    <div class="card"><h2>سابقه‌ی اقدامات مدیر</h2><table><tr><th>زمان</th><th>مدیر</th><th>اقدام</th><th>جزئیات</th></tr>${a.items.map((x) => `<tr><td>${dt(x.created_at)}</td><td dir="ltr">${esc(x.admin)}</td><td>${esc(x.action)}</td><td dir="ltr">${esc(x.detail || '')}</td></tr>`).join('')}</table></div>`;
}

async function backup(v) {
  v.innerHTML = `<div class="card"><p>یک نسخه‌ی کامل JSON از کاربران، تراکنش‌ها، مراحل، پیشرفت و تنظیمات دانلود می‌شود. فایل را در جای امن نگه دارید (شامل اطلاعات کاربران است).</p><button class="primary" id="dl">دانلود پشتیبان</button></div>`;
  $('#dl').onclick = async () => {
    try {
      const data = await api('GET', '/backup');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const a = document.createElement('a'); a.href = url; a.download = `vazhechi-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) { toast(e.message, 'err'); }
  };
}

(async () => {
  if (!token) return loginView();
  try { await api('GET', '/stats'); main(); } catch { loginView(); }
})();
