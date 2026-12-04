import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

export async function startTestServer(env = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'vz-'));
  const cfg = loadConfig({ DATA_DIR: dataDir, ADMIN_PASSWORD: 'admin-pass-123', ADMIN_IDS: 'dev_boss', ...env });
  const app = createApp(cfg, { db: openDb(':memory:') });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, path, { token, body } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined || method === 'GET' ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return { ...json, bodyStatus: json.status, status: res.status };
  };
  const login = async (id = 'tester', name = 'آزمایشی') => {
    const r = await call('POST', '/api/auth/dev', { body: { id, name } });
    return r.token;
  };
  return { app, cfg, call, login, base, close: () => app.close() };
}

let n = 0;
export const pid = () => `pid_${Date.now()}_${++n}_abcdef`;
