import { CROSSWORDS } from './content.mjs';
import { placeCrossword } from './crossword-placer.mjs';
for (const [k, items] of Object.entries(CROSSWORDS)) {
  try { const e = placeCrossword(items); console.log(k, 'OK', e.length); }
  catch (err) { console.log(k, 'FAIL', items.map(i=>i[0]).join('،')); }
}
