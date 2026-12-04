// ساخت یک فایل HTML مستقل: node demo/build.mjs  →  dist/vazhechi-play.html
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const esbuild = (() => { try { return require('esbuild'); } catch { return require('/opt/npm-tools/node_modules/esbuild'); } })();
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const d = (p) => join(root, 'demo', p);

const stageDir = join(root, 'data/stages');
const STAGE_FILES = Object.fromEntries(readdirSync(stageDir).filter((f) => f.endsWith('.json')).sort().map((f) => [f, readFileSync(join(stageDir, f), 'utf8')]));

const virtual = { name: 'virtual', setup(b) {
  b.onResolve({ filter: /^\/shared\// }, (a) => ({ path: join(root, a.path.slice(1)) }));
  b.onResolve({ filter: /^virtual:stage-data$/ }, () => ({ path: 'stage-data', namespace: 'vz' }));
  b.onLoad({ filter: /.*/, namespace: 'vz' }, () => ({ contents: `export const STAGE_FILES = ${JSON.stringify(STAGE_FILES)};`, loader: 'js' }));
} };

const out = await esbuild.build({
  entryPoints: [d('entry.js')], bundle: true, write: false, minify: true, format: 'iife', target: 'chrome90', charset: 'utf8',
  alias: { 'node:sqlite': d('minisql.js'), 'node:fs': d('fs-shim.js'), 'node:path': d('path-shim.js'), 'node:crypto': d('crypto-shim.js') },
  plugins: [virtual],
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync(join(root, 'public/css/app.css'), 'utf8');
const svg = readFileSync(join(root, 'public/icons/icon.svg'));
let html = readFileSync(join(root, 'public/index.html'), 'utf8');
html = html
  .replace(/\s*<link rel="manifest"[^>]*>/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="data:image/svg+xml;base64,${svg.toString('base64')}">`)
  .replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace(/<script type="module" src="\/js\/app.js"><\/script>/, () => `<script>${js}</script>`);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/vazhechi-play.html'), html);
console.log('ok', (html.length / 1024).toFixed(0) + ' KB');
