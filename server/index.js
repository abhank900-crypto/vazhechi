import { loadConfig } from './config.js';
import { createApp } from './app.js';

const cfg = loadConfig();
const app = createApp(cfg);
app.server.listen(cfg.port, cfg.host, () => {
  console.log(`واژه‌چی روی http://${cfg.host}:${cfg.port} اجرا شد · ${app.store.ids().length} مرحله`);
  if (cfg.allowDevAuth) console.log('⚠ ورود آزمایشی فعال است (فقط برای توسعه).');
  if (!cfg.adminPassword && cfg.adminIds.size === 0) console.log('⚠ مدیر تعریف نشده: ADMIN_PASSWORD یا ADMIN_IDS را تنظیم کنید.');
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.close().then(() => process.exit(0)));
