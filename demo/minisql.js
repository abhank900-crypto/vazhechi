// جایگزین سبک node:sqlite برای نسخه‌ی تک‌فایل مرورگر: فقط دستورهای SQL که بازی واقعاً اجرا می‌کند.
// داده در localStorage می‌ماند. (نسخه‌ی اصلی بازی با SQLite واقعی روی سرور کار می‌کند؛ این فقط برای بازی آزمایشی روی گوشی است.)
const LS_KEY = 'vazhechi.demo.db.v1';
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const PERSIST = ['avatars', 'channel_opens', 'users', 'ledger', 'xp_log', 'progress', 'inventory', 'purchases', 'channel_claims', 'daily_mission_progress', 'achievements', 'land_claims', 'settings'];
const TABLES = ['avatars', 'channel_opens', 'users', 'ledger', 'xp_log', 'stages', 'progress', 'inventory', 'purchases', 'channel_claims', 'daily_mission_defs', 'daily_mission_progress', 'achievements', 'land_claims', 'channels', 'settings', 'error_log', 'suspicious', 'admin_audit'];

let seq = 0;
const uniq = (msg) => { const e = new Error('UNIQUE constraint failed: ' + msg); e.code = 'ERR_SQLITE_ERROR'; return e; };

export class DatabaseSync {
  constructor() {
    this.t = Object.fromEntries(TABLES.map((n) => [n, []]));
    this.snap = null;
    try { const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (raw) for (const n of PERSIST) if (raw[n]) this.t[n] = raw[n]; } catch { /* خالی */ }
    seq = Math.max(0, ...this.t.ledger.map((r) => r.id), ...this.t.xp_log.map((r) => r.id));
    this.timer = null;
    this.depth = 0;
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      try { localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(PERSIST.map((n) => [n, this.t[n]])))); } catch { /* حافظه پر/غیرفعال */ }
    }, 150);
  }

  exec(sql) {
    const s = norm(sql);
    if (s === 'BEGIN IMMEDIATE') { this.snap = JSON.stringify(this.t); }
    else if (s === 'COMMIT') { this.snap = null; this.save(); }
    else if (s === 'ROLLBACK') { if (this.snap) { this.t = JSON.parse(this.snap); this.snap = null; } }
    // بقیه (طرح جدول، PRAGMA، ALTER) در این نسخه بی‌اثر است
  }

  close() {}

  prepare(sql) {
    const s = norm(sql);
    const h = HANDLERS.get(s) || (/^INSERT INTO (error_log|suspicious|admin_audit)\b/.test(s) ? NOOP : null);
    if (!h) throw new Error('minisql: دستور پشتیبانی‌نشده: ' + s.slice(0, 140));
    const run = (...a) => { const r = h(this.t, a, this); if (!this.snap) this.save(); return r; };
    const rows = (...a) => { const r = h(this.t, a, this); return Array.isArray(r) ? r : []; };
    return {
      get: (...a) => rows(...a)[0],
      all: (...a) => rows(...a),
      run: (...a) => { const r = run(...a); return Array.isArray(r) ? { changes: 0, lastInsertRowid: 0 } : r; },
    };
  }
}

const NOOP = () => ({ changes: 0, lastInsertRowid: 0 });
const HANDLERS = new Map();
const H = (sql, fn) => HANDLERS.set(norm(sql), fn);
const cp = (r) => (r ? { ...r } : r);
const ch = (n = 1, id = 0) => ({ changes: n, lastInsertRowid: id });
const find = (arr, p) => arr.find(p);

// ── طرح جدول
H('PRAGMA table_info(users)', () => ['id', 'name', 'username', 'coins', 'xp', 'source', 'banned', 'deleted_at', 'created_at', 'last_seen'].map((name) => ({ name })));

// ── users
H('SELECT * FROM users WHERE id = ?', (t, [id]) => t.users.filter((u) => u.id === id).map(cp));
H('SELECT id, deleted_at FROM users WHERE id = ?', (t, [id]) => t.users.filter((u) => u.id === id).map((u) => ({ id: u.id, deleted_at: u.deleted_at })));
H('SELECT coins FROM users WHERE id = ?', (t, [id]) => t.users.filter((u) => u.id === id).map((u) => ({ coins: u.coins })));
H('SELECT xp FROM users WHERE id = ?', (t, [id]) => t.users.filter((u) => u.id === id).map((u) => ({ xp: u.xp })));
H('INSERT INTO users(id, name, username, source, created_at, last_seen) VALUES (?,?,?,?,?,?)', (t, [id, name, username, source, c, l]) => {
  if (t.users.some((u) => u.id === id)) throw uniq('users.id');
  t.users.push({ id, name, username, coins: 0, xp: 0, source, banned: 0, deleted_at: null, avatar: null, created_at: c, last_seen: l });
  return ch();
});
H('UPDATE users SET coins = ? WHERE id = ?', (t, [v, id]) => { if (v < 0) throw new Error('CHECK constraint failed: coins'); const u = find(t.users, (x) => x.id === id); if (u) u.coins = v; return ch(u ? 1 : 0); });
H('UPDATE users SET xp = ? WHERE id = ?', (t, [v, id]) => { const u = find(t.users, (x) => x.id === id); if (u) u.xp = v; return ch(u ? 1 : 0); });
H('UPDATE users SET last_seen = ?, username = COALESCE(?, username) WHERE id = ?', (t, [ls, un, id]) => { const u = find(t.users, (x) => x.id === id); if (u) { u.last_seen = ls; if (un != null) u.username = un; } return ch(u ? 1 : 0); });
H('UPDATE users SET name = ? WHERE id = ?', (t, [n, id]) => { const u = find(t.users, (x) => x.id === id); if (u) u.name = n; return ch(u ? 1 : 0); });

H('UPDATE users SET avatar = ? WHERE id = ?', (t, [a, id]) => { const u = find(t.users, (x) => x.id === id); if (u) u.avatar = a; return ch(u ? 1 : 0); });
H("UPDATE users SET avatar = 'upload' WHERE id = ?", (t, [id]) => { const u = find(t.users, (x) => x.id === id); if (u) u.avatar = 'upload'; return ch(u ? 1 : 0); });
H('SELECT id, name, coins, xp, avatar FROM users WHERE banned = 0 AND deleted_at IS NULL', (t) => t.users.filter((u) => !u.banned && !u.deleted_at).map(({ id, name, coins, xp, avatar }) => ({ id, name, coins, xp, avatar })));
H('SELECT user_id, COUNT(*) AS n FROM progress WHERE completed_at IS NOT NULL GROUP BY user_id', (t) => {
  const m = new Map(); for (const p of t.progress) if (p.completed_at != null) m.set(p.user_id, (m.get(p.user_id) || 0) + 1);
  return [...m].map(([user_id, n]) => ({ user_id, n }));
});
H('SELECT key, updated_at FROM avatars WHERE user_id = ?', (t, [u]) => t.avatars.filter((a) => a.user_id === u).map(cp));
H('INSERT INTO avatars(user_id, key, data, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET key = excluded.key, data = excluded.data, updated_at = excluded.updated_at', (t, [user_id, key, bytes, updated_at]) => {
  let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const data = btoa(bin); const r = find(t.avatars, (a) => a.user_id === user_id);
  if (r) Object.assign(r, { key, data, updated_at }); else t.avatars.push({ user_id, key, data, updated_at });
  return ch();
});
H('SELECT id FROM channels', (t) => t.channels.map((c) => ({ id: c.id })));

// ── ledger / xp
H('SELECT id FROM ledger WHERE key = ?', (t, [k]) => t.ledger.filter((r) => r.key === k).map((r) => ({ id: r.id })));
H('INSERT INTO ledger(user_id, delta, balance_after, kind, ref, reason, key, created_at) VALUES (?,?,?,?,?,?,?,?)', (t, [user_id, delta, balance_after, kind, ref, reason, key, created_at]) => {
  if (t.ledger.some((r) => r.key === key)) throw uniq('ledger.key');
  t.ledger.push({ id: ++seq, user_id, delta, balance_after, kind, ref, reason, key, created_at });
  return ch(1, seq);
});
H('SELECT id, delta, balance_after, kind, ref, reason, created_at FROM ledger WHERE user_id = ? ORDER BY id DESC LIMIT ?', (t, [u, lim]) =>
  t.ledger.filter((r) => r.user_id === u).sort((a, b) => b.id - a.id).slice(0, lim).map(({ id, delta, balance_after, kind, ref, reason, created_at }) => ({ id, delta, balance_after, kind, ref, reason, created_at })));
H('SELECT COALESCE(SUM(CASE WHEN delta > 0 THEN delta END), 0) AS earned, COALESCE(SUM(CASE WHEN delta < 0 THEN -delta END), 0) AS spent FROM ledger WHERE user_id = ?', (t, [u]) => {
  const r = t.ledger.filter((x) => x.user_id === u);
  return [{ earned: r.reduce((a, x) => a + (x.delta > 0 ? x.delta : 0), 0), spent: r.reduce((a, x) => a + (x.delta < 0 ? -x.delta : 0), 0) }];
});
for (const kind of ['bonus_word', 'stage_boss', 'stage_nohint']) {
  H(`SELECT COUNT(*) AS n FROM ledger WHERE user_id = ? AND kind = '${kind}'`, (t, [u]) => [{ n: t.ledger.filter((r) => r.user_id === u && r.kind === kind).length }]);
}
H('SELECT id FROM xp_log WHERE key = ?', (t, [k]) => t.xp_log.filter((r) => r.key === k).map((r) => ({ id: r.id })));
H('INSERT INTO xp_log(user_id, amount, kind, key, created_at) VALUES (?,?,?,?,?)', (t, [user_id, amount, kind, key, created_at]) => {
  if (t.xp_log.some((r) => r.key === key)) throw uniq('xp_log.key');
  t.xp_log.push({ id: ++seq, user_id, amount, kind, key, created_at });
  return ch(1, seq);
});

// ── stages
H("INSERT OR IGNORE INTO stages(id, data, deleted, source, updated_at) VALUES (?,?,0,'file',?)", (t, [id, data, u]) => {
  if (t.stages.some((s) => s.id === id)) return ch(0);
  t.stages.push({ id, data, deleted: 0, source: 'file', updated_at: u });
  return ch(1);
});
H('SELECT data FROM stages WHERE id = ? AND deleted = 0', (t, [id]) => t.stages.filter((s) => s.id === id && !s.deleted).map((s) => ({ data: s.data })));
H('SELECT id FROM stages WHERE deleted = 0 ORDER BY id', (t) => t.stages.filter((s) => !s.deleted).map((s) => ({ id: s.id })).sort((a, b) => a.id - b.id));

// ── progress
H('SELECT * FROM progress WHERE user_id = ? AND stage_id = ?', (t, [u, s]) => t.progress.filter((p) => p.user_id === u && p.stage_id === s).map(cp));
H('SELECT stage_id, completed_at FROM progress WHERE user_id = ?', (t, [u]) => t.progress.filter((p) => p.user_id === u).map((p) => ({ stage_id: p.stage_id, completed_at: p.completed_at })));
H('SELECT COUNT(*) AS n FROM progress WHERE user_id = ? AND completed_at IS NOT NULL', (t, [u]) => [{ n: t.progress.filter((p) => p.user_id === u && p.completed_at != null).length }]);
H('INSERT INTO progress(user_id, stage_id, state, started_at) VALUES (?,?,?,?)', (t, [user_id, stage_id, state, started_at]) => {
  if (t.progress.some((p) => p.user_id === user_id && p.stage_id === stage_id)) throw uniq('progress');
  t.progress.push({ user_id, stage_id, state, started_at, completed_at: null, hints_used: 0 });
  return ch();
});
H('UPDATE progress SET state = ?, hints_used = ?, completed_at = CASE WHEN ? = 1 AND completed_at IS NULL THEN ? ELSE completed_at END WHERE user_id = ? AND stage_id = ?', (t, [state, hu, done, at, u, s]) => {
  const p = find(t.progress, (x) => x.user_id === u && x.stage_id === s);
  if (!p) return ch(0);
  p.state = state; p.hints_used = hu;
  if (done === 1 && p.completed_at == null) p.completed_at = at;
  return ch();
});

// ── inventory / purchases
H('SELECT kind, qty FROM inventory WHERE user_id = ? AND qty > 0', (t, [u]) => t.inventory.filter((r) => r.user_id === u && r.qty > 0).map((r) => ({ kind: r.kind, qty: r.qty })));
H('SELECT qty FROM inventory WHERE user_id = ? AND kind = ?', (t, [u, k]) => t.inventory.filter((r) => r.user_id === u && r.kind === k).map((r) => ({ qty: r.qty })));
H('INSERT INTO inventory(user_id, kind, qty) VALUES (?,?,?) ON CONFLICT(user_id, kind) DO UPDATE SET qty = qty + excluded.qty', (t, [u, k, q]) => {
  const r = find(t.inventory, (x) => x.user_id === u && x.kind === k);
  if (r) r.qty += q; else t.inventory.push({ user_id: u, kind: k, qty: q });
  return ch();
});
H('UPDATE inventory SET qty = qty - 1 WHERE user_id = ? AND kind = ?', (t, [u, k]) => {
  const r = find(t.inventory, (x) => x.user_id === u && x.kind === k);
  if (!r) return ch(0);
  if (r.qty - 1 < 0) throw new Error('CHECK constraint failed: qty');
  r.qty -= 1; return ch();
});
H('SELECT 1 FROM purchases WHERE purchase_id = ?', (t, [id]) => t.purchases.filter((p) => p.purchase_id === id).map(() => ({ 1: 1 })));
H('SELECT result FROM purchases WHERE purchase_id = ? AND user_id = ?', (t, [id, u]) => t.purchases.filter((p) => p.purchase_id === id && p.user_id === u).map((p) => ({ result: p.result })));
H('INSERT INTO purchases(purchase_id, user_id, kind, result, created_at) VALUES (?,?,?,?,?)', (t, [purchase_id, user_id, kind, result, created_at]) => {
  if (t.purchases.some((p) => p.purchase_id === purchase_id)) throw uniq('purchases.purchase_id');
  t.purchases.push({ purchase_id, user_id, kind, result, created_at }); return ch();
});

// ── کانال‌ها
H('SELECT COUNT(*) AS n FROM channels', (t) => [{ n: t.channels.length }]);
H('INSERT INTO channels(id, name, url, description, reward, active, sort) VALUES (?,?,?,?,?,1,?)', (t, [id, name, url, description, reward, sort]) => { t.channels.push({ id, name, url, description, reward, active: 1, sort }); return ch(); });
H('SELECT id, name, url, description, reward FROM channels WHERE active = 1 ORDER BY sort, rowid', (t) => t.channels.filter((c) => c.active).sort((a, b) => a.sort - b.sort).map(({ id, name, url, description, reward }) => ({ id, name, url, description, reward })));
H('SELECT id, reward FROM channels WHERE id = ? AND active = 1', (t, [id]) => t.channels.filter((c) => c.id === id && c.active).map((c) => ({ id: c.id, reward: c.reward })));
H('SELECT channel_id FROM channel_claims WHERE user_id = ?', (t, [u]) => t.channel_claims.filter((c) => c.user_id === u).map((c) => ({ channel_id: c.channel_id })));
H("INSERT OR IGNORE INTO channel_claims(user_id, channel_id, status, claimed_at) VALUES (?,?, 'claimed', ?)", (t, [u, c, at]) => {
  if (t.channel_claims.some((x) => x.user_id === u && x.channel_id === c)) return ch(0);
  t.channel_claims.push({ user_id: u, channel_id: c, status: 'claimed', claimed_at: at }); return ch();
});

H('SELECT channel_id FROM channel_opens WHERE user_id = ?', (t, [u]) => t.channel_opens.filter((c) => c.user_id === u).map((c) => ({ channel_id: c.channel_id })));
H('SELECT 1 FROM channel_opens WHERE user_id = ? AND channel_id = ?', (t, [u, c]) => t.channel_opens.filter((x) => x.user_id === u && x.channel_id === c).map(() => ({ 1: 1 })));
H('SELECT 1 FROM channel_claims WHERE user_id = ? AND channel_id = ?', (t, [u, c]) => t.channel_claims.filter((x) => x.user_id === u && x.channel_id === c).map(() => ({ 1: 1 })));
H('SELECT id FROM channels WHERE id = ? AND active = 1', (t, [id]) => t.channels.filter((c) => c.id === id && c.active).map((c) => ({ id: c.id })));
H('INSERT OR IGNORE INTO channel_opens(user_id, channel_id, opened_at) VALUES (?,?,?)', (t, [u, c, at]) => {
  if (!t.channel_opens.some((x) => x.user_id === u && x.channel_id === c)) t.channel_opens.push({ user_id: u, channel_id: c, opened_at: at });
  return ch();
});

// ── مأموریت‌های روزانه
H('SELECT COUNT(*) AS n FROM daily_mission_defs', (t) => [{ n: t.daily_mission_defs.length }]);
H('INSERT INTO daily_mission_defs(id, title, kind, target, reward, active) VALUES (?,?,?,?,?,1)', (t, [id, title, kind, target, reward]) => { t.daily_mission_defs.push({ id, title, kind, target, reward, active: 1 }); return ch(); });
H('SELECT * FROM daily_mission_defs WHERE active = 1 ORDER BY rowid', (t) => t.daily_mission_defs.filter((d) => d.active).map(cp));
H('SELECT * FROM daily_mission_defs WHERE id = ? AND active = 1', (t, [id]) => t.daily_mission_defs.filter((d) => d.id === id && d.active).map(cp));
H('SELECT id, target FROM daily_mission_defs WHERE active = 1 AND kind = ?', (t, [k]) => t.daily_mission_defs.filter((d) => d.active && d.kind === k).map((d) => ({ id: d.id, target: d.target })));
H('SELECT mission_id, progress, claimed FROM daily_mission_progress WHERE user_id = ? AND day = ?', (t, [u, d]) => t.daily_mission_progress.filter((p) => p.user_id === u && p.day === d).map(({ mission_id, progress, claimed }) => ({ mission_id, progress, claimed })));
H('SELECT progress, claimed FROM daily_mission_progress WHERE user_id = ? AND day = ? AND mission_id = ?', (t, [u, d, m]) => t.daily_mission_progress.filter((p) => p.user_id === u && p.day === d && p.mission_id === m).map(({ progress, claimed }) => ({ progress, claimed })));
H('INSERT INTO daily_mission_progress(user_id, day, mission_id, progress, claimed) VALUES (?,?,?,?,0) ON CONFLICT(user_id, day, mission_id) DO UPDATE SET progress = MIN(?, progress + ?) WHERE claimed = 0', (t, [u, d, m, p0, cap, inc]) => {
  const r = find(t.daily_mission_progress, (x) => x.user_id === u && x.day === d && x.mission_id === m);
  if (!r) t.daily_mission_progress.push({ user_id: u, day: d, mission_id: m, progress: p0, claimed: 0 });
  else if (!r.claimed) r.progress = Math.min(cap, r.progress + inc);
  return ch();
});
H('UPDATE daily_mission_progress SET claimed = 1 WHERE user_id = ? AND day = ? AND mission_id = ?', (t, [u, d, m]) => { const r = find(t.daily_mission_progress, (x) => x.user_id === u && x.day === d && x.mission_id === m); if (r) r.claimed = 1; return ch(r ? 1 : 0); });

// ── دستاوردها و سرزمین‌ها
H('SELECT key FROM achievements WHERE user_id = ?', (t, [u]) => t.achievements.filter((a) => a.user_id === u).map((a) => ({ key: a.key })));
H('SELECT key, unlocked_at FROM achievements WHERE user_id = ?', (t, [u]) => t.achievements.filter((a) => a.user_id === u).map((a) => ({ key: a.key, unlocked_at: a.unlocked_at })));
H('INSERT OR IGNORE INTO achievements(user_id, key, unlocked_at) VALUES (?,?,?)', (t, [u, k, at]) => {
  if (t.achievements.some((a) => a.user_id === u && a.key === k)) return ch(0);
  t.achievements.push({ user_id: u, key: k, unlocked_at: at }); return ch();
});
H('SELECT land_id FROM land_claims WHERE user_id = ?', (t, [u]) => t.land_claims.filter((l) => l.user_id === u).map((l) => ({ land_id: l.land_id })));
H('SELECT 1 FROM land_claims WHERE user_id = ? AND land_id = ?', (t, [u, l]) => t.land_claims.filter((x) => x.user_id === u && x.land_id === l).map(() => ({ 1: 1 })));
H('INSERT INTO land_claims(user_id, land_id, claimed_at) VALUES (?,?,?)', (t, [u, l, at]) => {
  if (t.land_claims.some((x) => x.user_id === u && x.land_id === l)) throw uniq('land_claims');
  t.land_claims.push({ user_id: u, land_id: l, claimed_at: at }); return ch();
});

// ── تنظیمات
H("SELECT value FROM settings WHERE key = 'game'", (t) => t.settings.filter((s) => s.key === 'game').map((s) => ({ value: s.value })));
