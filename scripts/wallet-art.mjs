// Draws the pictures of the Apple Wallet pass with the web's own art code, so they match the tickets: per look (Bâb's,
// and each client identity's) the icon and the logo, and per background a strip (the ticket's art, dithered pixels
// enlarged without smoothing). Bâb's go to public/wallet, an identity's to its own wallet/ folder (identities/<id>/,
// or BAB_IDENTITIES). Run again when a background changes: node scripts/wallet-art.mjs
import { createServer } from 'vite';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // the browser Playwright already has here
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const OUT = 'public/wallet';
const IDENTITIES = resolve(process.env.BAB_IDENTITIES || 'identities');
const out = (f) => { const [d, rest] = f.split('/'); const id = d === 'strip' ? rest.replace(/(@2x)?\.png$/, '') : d; return id !== 'bab' && existsSync(join(IDENTITIES, id)) ? join(IDENTITIES, id, 'wallet', f.startsWith(id + '/') ? rest : f) : join(OUT, f); };
const server = await createServer({ server: { port: 5199, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('http://localhost:5199/');
await page.evaluate(() => document.fonts.ready);

const shots = await page.evaluate(async () => {
  const art = await import('/src/web/art.ts');
  const ids = await import('/src/web/identities.ts');
  const own = Object.fromEntries(await Promise.all(ids.IDS.map(async i => [i.id, (await ids.identityModule(i.id))?.wallet])));
  await Promise.all(Object.values(own).map(w => w?.ready?.()));
  const png = cv => cv.toDataURL('image/png').split(',')[1];
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const out = {};
  // the Bâb mark on the dot matrix: «bâb» in cream, the circumflex lit in gold
  const B = ['#....', '#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'];
  const A = ['..^..', '.^.^.', '.....', '.###.', '....#', '.####', '#...#', '.####'];
  const dots = [B, A, B].flatMap((rows, li) => rows.flatMap((row, y) => [...row].map((c, x) => ({ x: li * 6 + x, y, c })))).filter(d => d.c !== '.');
  const mark = (x, X, Y, cell) => { for (const d of dots) { x.fillStyle = d.c === '^' ? '#F2A900' : '#F2F2F0'; x.beginPath(); x.arc(X + (d.x + .5) * cell, Y + (d.y + .5) * cell, cell * .4, 0, 7); x.fill(); } };
  const looks = {
    bab: { bg: '#141415', draw: (x, s) => mark(x, s * .5 - 17 * s * .054 / 2, s * .5 - 8 * s * .054 / 2, s * .054) },
  };
  for (const i of ids.IDS) if (own[i.id]?.mark) looks[i.id] = { bg: i.wallet?.bg ?? '#141415', draw: own[i.id].mark };
  // Bâb's icon is the web's own (favicon.svg), so the pass and the home-screen icon are the same object
  const fav = new Image(); fav.src = '/favicon.svg'; await fav.decode();
  for (const [k, L] of Object.entries(looks)) {
    for (const [f, s] of [['icon.png', 29], ['icon@2x.png', 58], ['icon@3x.png', 87]]) {
      const c = canvas(s, s), x = c.getContext('2d');
      if (k === 'bab') x.drawImage(fav, 0, 0, s, s); else { x.fillStyle = L.bg; x.fillRect(0, 0, s, s); L.draw(x, s); }
      out[`${k}/${f}`] = png(c);
    }
    for (const [f, h] of [['logo.png', 50], ['logo@2x.png', 100]]) {
      const c = canvas(h, h), x = c.getContext('2d');
      if (k === 'bab') { c.width = Math.round(h * 17 / 8 * .8); const cell = h * .8 / 8; mark(x, 0, h * .1, cell); }
      else L.draw(x, h);
      out[`${k}/${f}`] = png(c);
    }
  }
  // strips: each background's art for a sample code, cropped to Wallet's 375×98 and enlarged with hard pixels. Wallet
  // writes the event's name over the strip, on the left, so the art fades into the pass's colour there.
  document.documentElement.dataset.ed = 'negra';
  const ground = Object.fromEntries(ids.IDS.filter(i => i.wallet).map(i => [i.id, i.wallet.bg.replace(/^rgb\(|\)$/g, '')]));
  for (const b of art.BACKGROUNDS) {
    const src = canvas(1, 1); art.drawBg(src, 'BB-WALL-ET42', b.id, 0);
    await new Promise(r => setTimeout(r, 400)); art.drawBg(src, 'BB-WALL-ET42', b.id, 0);
    const sh = Math.round(src.width * 98 / 375), sy = Math.round((src.height - sh) / 2);
    const g = ground[b.id] ?? '20,20,21';
    for (const [f, w, h] of [[`strip/${b.id}.png`, 375, 98], [`strip/${b.id}@2x.png`, 750, 196]]) {
      const c = canvas(w, h), x = c.getContext('2d'); x.imageSmoothingEnabled = false;
      const fade = x.createLinearGradient(0, 0, w, 0);
      if (ground[b.id]) {
        // a client's art carries its name in big letters, which would fight the event's name: only their emblem, on the
        // right, whole and at full height, on their own colour
        const sx = Math.round(src.width * (own[b.id]?.crop ?? .72)), k = h / src.height, dw = Math.round((src.width - sx) * k);
        x.fillStyle = `rgb(${g})`; x.fillRect(0, 0, w, h); x.drawImage(src, sx, 0, src.width - sx, src.height, w - dw, 0, dw, h);
        fade.addColorStop(0, `rgba(${g},1)`); fade.addColorStop((w - dw) / w, `rgba(${g},1)`); fade.addColorStop((w - dw * .75) / w, `rgba(${g},0)`); fade.addColorStop(1, `rgba(${g},0)`);
      } else {
        x.drawImage(src, 0, sy, src.width, sh, 0, 0, w, h);
        fade.addColorStop(0, `rgba(${g},.84)`); fade.addColorStop(.5, `rgba(${g},.5)`); fade.addColorStop(1, `rgba(${g},.05)`);
      }
      x.fillStyle = fade; x.fillRect(0, 0, w, h);
      out[f] = png(c);
    }
  }
  return out;
});
for (const [f, b64] of Object.entries(shots)) {
  await mkdir(join(out(f), '..'), { recursive: true });
  await writeFile(out(f), Buffer.from(b64, 'base64'));
}
console.log(`${Object.keys(shots).length} images`);
await browser.close();
await server.close();
