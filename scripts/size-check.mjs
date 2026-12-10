// Size budget: gzip of the JS and CSS that dist/index.html loads before anything else (lazy chunks
// are not counted). Limits come from "budget" in package.json, in kB. Run after `npm run build`.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const { budget } = JSON.parse(readFileSync('package.json', 'utf8'));
const html = readFileSync('dist/index.html', 'utf8');
const files = [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.(js|css))"/g)].map((m) => [m[1], m[2]]);
const total = { js: 0, css: 0 };
for (const [f, kind] of files) total[kind] += gzipSync(readFileSync(`dist/${f}`)).length / 1024;
let bad = false;
for (const kind of ['js', 'css']) {
  const kb = total[kind].toFixed(1), max = budget[kind];
  console.log(`${kind}: ${kb} kB gzip (budget ${max})`);
  if (total[kind] > max) bad = true;
}
if (bad) { console.error('Over the size budget: lighten the initial load or explain in the PR why it grows.'); process.exit(1); }
