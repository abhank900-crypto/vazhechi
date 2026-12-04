// ابزار کمکی: برای هر واژه‌ی پایه، واژه‌های قابل‌ساخت از فهرست را نشان می‌دهد.
import { canBuild, letterList } from '../shared/persian.js';
import { COMMON, LESS } from './lexicon.mjs';

const bases = process.argv.slice(2);
for (const base of bases) {
  const pool = letterList(base);
  const ok = (w) => letterList(w).length >= 3 && canBuild(w, pool);
  const c = COMMON.filter(ok);
  const l = LESS.filter(ok);
  console.log(`${base} [${pool.join(' ')}]  common(${c.length}): ${c.join('،')}  | less: ${l.join('،')}`);
}
