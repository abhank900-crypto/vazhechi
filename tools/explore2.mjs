import { canBuild, letterList, answerKey } from '../shared/persian.js';
import { COMMON, LESS } from './lexicon.mjs';
const EXTRA = ['ا','ر','ن','ی','د','ه','م','ب','س','ت','و','ش','ک','گ'];
const out = [];
const seen = new Set();
for (const base of COMMON) {
  const L = letterList(base);
  if (L.length < 4 || L.length > 6) continue;
  const variants = [L];
  for (const e of EXTRA) variants.push([...L, e]);
  for (const e of EXTRA) for (const f of EXTRA) if (e <= f) variants.push([...L, e, f]);
  for (const pool of variants) {
    if (pool.length > 7) continue;
    const key = [...pool].sort().join('');
    if (seen.has(key)) continue; seen.add(key);
    const c = COMMON.filter(w => letterList(w).length >= 3 && canBuild(w, pool));
    out.push({ base, pool, n: c.length, c });
  }
}
out.sort((a,b)=> b.n-a.n);
const min = Number(process.argv[2]||5), max=Number(process.argv[3]||99);
let k=0;
const usedBases = new Set();
for (const o of out) {
  if (o.n<min||o.n>max) continue;
  if (usedBases.has(o.base)) continue; usedBases.add(o.base);
  console.log(o.base, '|', o.pool.join(''), '|', o.n, '|', o.c.join('،'));
  if (++k>=Number(process.argv[4]||80)) break;
}
