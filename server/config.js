// تنظیمات سرور. همه‌چیز از متغیرهای محیطی خوانده می‌شود؛ هیچ رمزی در کد نیست.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const dataDir = env.DATA_DIR || join(ROOT, 'data');
  mkdirSync(dataDir, { recursive: true });

  let sessionSecret = env.SESSION_SECRET || '';
  if (!sessionSecret) {
    if (production) throw new Error('SESSION_SECRET در حالت production الزامی است (حداقل ۳۲ نویسه‌ی تصادفی).');
    // حالت توسعه: یک رمز موقت یک‌بار ساخته و در data/.dev-secret نگه داشته می‌شود (در git نیست).
    const f = join(dataDir, '.dev-secret');
    if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
    sessionSecret = readFileSync(f, 'utf8').trim();
  }
  if (production && sessionSecret.length < 32) throw new Error('SESSION_SECRET باید حداقل ۳۲ نویسه باشد.');

  const adminIds = new Set(
    String(env.ADMIN_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

  return {
    production,
    port: Number(env.PORT || 3000),
    host: env.HOST || '0.0.0.0',
    dataDir,
    dbPath: env.DB_PATH || join(dataDir, 'vazhechi.sqlite'),
    stagesDir: env.STAGES_DIR || join(ROOT, 'data', 'stages'),
    publicDir: join(ROOT, 'public'),
    sharedDir: join(ROOT, 'shared'),
    sessionSecret,
    sessionTtlSec: Number(env.SESSION_TTL_SEC || 7 * 24 * 3600),
    adminPassword: env.ADMIN_PASSWORD || '',
    adminIds,
    // ورود آزمایشی بدون ایتا: فقط در توسعه (یا اگر صریحاً ALLOW_DEV_AUTH=1 باشد)
    allowDevAuth: env.ALLOW_DEV_AUTH ? env.ALLOW_DEV_AUTH === '1' : !production,
    // توکن ربات ایتا برای اعتبارسنجی initData — فقط سمت سرور
    eitaaBotToken: env.EITAA_BOT_TOKEN || '',
    // آدرس اسکریپت SDK ایتا را از مستندات رسمی بردارید و اینجا بدهید (حدس زده نمی‌شود).
    eitaaSdkUrl: env.EITAA_SDK_URL || '',
    initDataMaxAgeSec: Number(env.INITDATA_MAX_AGE_SEC || 24 * 3600),
    cspScriptSrcExtra: env.CSP_SCRIPT_SRC_EXTRA || '',
    trustProxy: env.TRUST_PROXY === '1',
    globalRatePerMin: Number(env.GLOBAL_RATE_PER_MIN || 300),
    answerRatePerMin: Number(env.ANSWER_RATE_PER_MIN || 120),
  };
}
