// اعتبارسنجی همه‌ی فایل‌های مرحله پیش از انتشار: node tools/validate-stages.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStage } from '../shared/stage-schema.js';
import { answerKey } from '../shared/persian.js';
import { LEX_KEYS as LEXICON_KEYS } from './vocab.mjs';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'stages');
let total = 0;
let bad = 0;
const ids = new Set();
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
  for (const s of JSON.parse(readFileSync(join(dir, f), 'utf8'))) {
    total++;
    const errs = validateStage(s);
    if (ids.has(s.id)) errs.push('شناسه‌ی تکراری');
    ids.add(s.id);
    for (const p of s.parts || []) if (p.type === 'letters') for (const w of [...p.targets, ...(p.bonus || [])]) if (!LEXICON_KEYS.has(answerKey(w))) errs.push(`«${w}» در فهرست واژگان نیست`);
    if (errs.length) { bad++; console.error(`✗ ${f} مرحله ${s.id}: ${errs.join(' | ')}`); }
  }
}
console.log(bad ? `✗ ${bad} از ${total} مرحله نامعتبر است.` : `✓ همه‌ی ${total} مرحله معتبر است.`);
process.exit(bad ? 1 : 0);
