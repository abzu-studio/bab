// Bâb's own tickets: «Agua», «Marquesina» and «Lámina». Each one is a single grid of dots, seeded by
// the ticket code: the abzu water (the same field as abzustudio.com) with gold crests, the Nº and the
// mark in the dot face, and a round key of liquid glass that opens the big QR. Dots are batched into
// one path per tone, so a live frame is a few fills, cheap on a slow phone.
import { MARK, seed, setLine, setText, type Dot } from './dots';

export type ArtInfo = { serial: number; name: string; key?: boolean };
type Ctx = CanvasRenderingContext2D;

const GOLD = '#F2A900', SCREEN_INK = '#4C7DFF', OFF = '#151518', ZERO = '#3A3A40';
const LW = 360; // logical width: the art is drawn at this width (×2) and scaled by CSS
export const ART_H: Record<string, number> = { agua: 196, marquesina: 236, lamina: 200 };
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const pad4 = (n: number) => String(n).padStart(4, '0');

/** The water, solved per dot cell (in 6 px cell units), with its own phase, frequencies and focus per code.
 *  Every term is a sine of (something fixed per cell + something per frame), so the fixed halves are
 *  kept per grid and a frame only multiplies: sin(a + b) = sin a · cos b + cos a · sin b. */
type Grid = { cw: number; ch: number; sx: Float32Array; cx: Float32Array; sy: Float32Array; cy: Float32Array; sd: Float32Array; cd: Float32Array; sr: Float32Array; cr: Float32Array; dd: Float32Array };
const grids = new Map<string, Grid>();
function water(code: string, cw: number, ch: number, u: number) {
  const key = `${code} ${cw} ${ch} ${u}`;
  let g = grids.get(key);
  if (!g) {
    const r = seed(code);
    const fx = .064 + r() * .1, fy = .1 + r() * .1, fd = .045 + r() * .06, p1 = r() * 6.28, p2 = r() * 6.28;
    const fox = (.45 + r() * .5) * cw * u, foy = (.15 + r() * .7) * ch * u, k = .17 + r() * .1, n = cw * ch;
    g = { cw, ch, sx: new Float32Array(cw), cx: new Float32Array(cw), sy: new Float32Array(ch), cy: new Float32Array(ch), sd: new Float32Array(cw + ch), cd: new Float32Array(cw + ch),
      sr: new Float32Array(n), cr: new Float32Array(n), dd: new Float32Array(n) };
    for (let i = 0; i < cw; i++) { g.sx[i] = Math.sin(i * u * fx + p1); g.cx[i] = Math.cos(i * u * fx + p1); }
    for (let j = 0; j < ch; j++) { g.sy[j] = Math.sin(j * u * fy + p2); g.cy[j] = Math.cos(j * u * fy + p2); }
    for (let q = 0; q < cw + ch; q++) { g.sd[q] = Math.sin(q * u * fd); g.cd[q] = Math.cos(q * u * fd); }
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
      const d = Math.hypot(i * u - fox, (j * u - foy) * 1.3), q = j * cw + i;
      g.dd[q] = d; g.sr[q] = Math.sin(d * k); g.cr[q] = Math.cos(d * k);
    }
    if (grids.size > 64) grids.clear();
    grids.set(key, g);
  }
  return g;
}
/** The water's height (0–1, smoothed) for every cell at time `t`, into `out`. */
function waves(g: Grid, t: number, out: Float32Array) {
  const a = Math.sin(t * .5), b = Math.cos(t * .5), c = Math.sin(-t * .35), d = Math.cos(-t * .35), e = Math.sin(t * .25), f = Math.cos(t * .25), h = Math.sin(-t * 1.1), m = Math.cos(-t * 1.1);
  for (let j = 0; j < g.ch; j++) {
    const yv = g.sy[j] * d + g.cy[j] * c;
    for (let i = 0; i < g.cw; i++) {
      const q = j * g.cw + i;
      let v = g.sx[i] * b + g.cx[i] * a + yv + g.sd[i + j] * f + g.cd[i + j] * e + 1.4 * (g.sr[q] * m + g.cr[q] * h);
      v = (v + 4.4) / 8.8; out[q] = v * v * (3 - 2 * v);
    }
  }
}
let buf = new Float32Array(0);
const heights = (g: Grid, t: number) => { const n = g.cw * g.ch; if (buf.length < n) buf = new Float32Array(n); waves(g, t, buf); return buf; };

/** One path per tone: dots are added to their bucket and each bucket is filled once. */
class Dots {
  private b = new Map<string, { fill: string; a: number; p: Path2D }>();
  add(fill: string, a: number, x: number, y: number, r: number) {
    const k = fill + a;
    let e = this.b.get(k);
    if (!e) this.b.set(k, e = { fill, a, p: new Path2D() });
    e.p.moveTo(x + r, y); e.p.arc(x, y, r, 0, Math.PI * 2);
  }
  fill(x: Ctx) { for (const e of this.b.values()) { x.globalAlpha = e.a; x.fillStyle = e.fill; x.fill(e.p); } x.globalAlpha = 1; }
}

function surface(cv: HTMLCanvasElement, h: number, ground: string): Ctx {
  if (cv.width !== LW * 2 || cv.height !== h * 2) { cv.width = LW * 2; cv.height = h * 2; }
  cv.classList.remove('px');
  const x = cv.getContext('2d')!;
  x.setTransform(2, 0, 0, 2, 0, 0); x.fillStyle = ground; x.fillRect(0, 0, LW, h);
  return x;
}

function mark(d: Dots, x0: number, y0: number, p: number, ink: string) {
  MARK.forEach((rows, li) => rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.') d.add(c === '^' ? GOLD : ink, 1, x0 + (li * 6 + x) * p + p / 2, y0 + y * p + p / 2, p * .4);
  })));
}

/** A black LED screen: every cell is a dot; the water sets how bright and big it is; crests burn gold.
 *  `lit` cells (text) take their own colour; `calm` damps the water around them. The dots live on a
 *  layer of their own, and a frame repaints only the cells whose tone changed since the last one. */
type Layer = { c: HTMLCanvasElement; x: Ctx; tone: Int8Array; key: string };
const layers = new WeakMap<HTMLCanvasElement, Layer>();
function screen(cv: HTMLCanvasElement, x: Ctx, key: string, code: string, t: number, W: number, H: number, s: number, lit: Map<number, string>, calm: (i: number, j: number) => number) {
  const cw = Math.floor(W / s), ch = Math.floor(H / s), ox = (W - cw * s) / 2, oy = (H - ch * s) / 2;
  let ly = layers.get(cv);
  const fresh = !ly || ly.key !== key;
  if (!ly || fresh) {
    const c = ly?.c ?? document.createElement('canvas');
    c.width = W * 2; c.height = H * 2;
    const lx = c.getContext('2d')!;
    lx.setTransform(2, 0, 0, 2, 0, 0); lx.fillStyle = '#000'; lx.fillRect(0, 0, W, H);
    layers.set(cv, ly = { c, x: lx, tone: new Int8Array(cw * ch).fill(-1), key });
  }
  const g = water(code, cw, ch, s / 6), hv = heights(g, t), R = Math.min(cw, ch) * s / 6 * .6, d = new Dots(), wipe = new Path2D(), tone = ly.tone;
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const X = ox + i * s + s / 2, Y = oy + j * s + s / 2, q0 = j * cw + i, L = lit.get(j * 4096 + i);
    let k: number;
    if (L) k = 10;
    else {
      const v = hv[q0] * calm(i, j), e = Math.max(0, (v - .34) / .66);
      k = e < .04 ? 0 : v > .84 && v < .87 && g.dd[q0] < R * .7 ? 1 : 2 + Math.min(7, Math.round(e * 7));
    }
    if (tone[q0] === k) continue;
    if (tone[q0] !== -1) wipe.rect(X - s / 2, Y - s / 2, s, s);
    tone[q0] = k;
    if (k === 10) d.add(L!, 1, X, Y, s * .34);
    else if (k === 0) d.add(OFF, 1, X, Y, s * .17);
    else if (k === 1) d.add(GOLD, 1, X, Y, s * .37);
    else { const q = (k - 2) / 7; d.add(SCREEN_INK, .35 + .65 * q, X, Y, s * (.17 + .2 * q)); }
  }
  ly.x.fillStyle = '#000'; ly.x.fill(wipe);
  d.fill(ly.x);
  x.drawImage(ly.c, 0, 0, W, H);
}

const place = (lit: Map<number, string>, dots: Dot[], x0: number, y0: number, col: (d: Dot) => string) => {
  for (const d of dots) lit.set((y0 + d.y) * 4096 + x0 + d.x, col(d));
};

/** Liquid glass key: the art seen through a lens (magnified, bent harder at the rim), frosted, with a
 *  lit edge and a contact shadow. Draws the 7-dot QR glyph on top. */
const snaps = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
function lens(cv: HTMLCanvasElement, x: Ctx, cx: number, cy: number, r: number, dark: boolean, ink: string) {
  let snap = snaps.get(cv);
  if (!snap) snaps.set(cv, snap = document.createElement('canvas'));
  if (snap.width !== cv.width || snap.height !== cv.height) { snap.width = cv.width; snap.height = cv.height; }
  const sx = snap.getContext('2d')!;
  sx.clearRect(0, 0, snap.width, snap.height); sx.drawImage(cv, 0, 0);
  x.save();
  x.beginPath(); x.arc(cx, cy + 2, r + 1, 0, 7); x.fillStyle = dark ? 'rgba(0,0,0,.5)' : 'rgba(20,20,21,.10)'; x.fill();
  x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip();
  const through = (mag: number, rr: number) => {
    x.save(); x.beginPath(); x.arc(cx, cy, rr, 0, 7); x.clip();
    x.drawImage(snap, (cx - rr / mag) * 2, (cy - rr / mag) * 2, (2 * rr / mag) * 2, (2 * rr / mag) * 2, cx - rr, cy - rr, 2 * rr, 2 * rr);
    x.restore();
  };
  through(1.08, r); through(1.35, r - 5);
  x.fillStyle = dark ? 'rgba(255,255,255,.10)' : 'rgba(255,255,255,.45)'; x.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  const hi = x.createRadialGradient(cx - r * .35, cy - r * .45, 0, cx - r * .35, cy - r * .45, r * 1.1);
  hi.addColorStop(0, 'rgba(255,255,255,.22)'); hi.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = hi; x.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  const rim = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  rim.addColorStop(0, 'rgba(255,255,255,.95)'); rim.addColorStop(.45, 'rgba(255,255,255,.08)'); rim.addColorStop(1, 'rgba(255,255,255,.5)');
  x.lineWidth = 1.4; x.strokeStyle = rim; x.beginPath(); x.arc(cx, cy, r - .7, 0, 7); x.stroke();
  x.restore();
  const g = new Dots(); // a QR in seven dots: three corners and a scatter
  for (const [a, b] of [[0, 0], [2, 0], [0, 2], [4, 4], [6, 4], [4, 6], [6, 6], [2, 2], [6, 0], [0, 6]]) g.add(ink, 1, cx - 7 + a * 2.15 + 1.1, cy - 7 + b * 2.15 + 1.1, 1.05);
  g.fill(x);
}

/** «Agua»: the water on a black screen, the Nº in gold dots (leading zeros unlit), the mark. */
export function drawAgua(cv: HTMLCanvasElement, code: string, t: number, a: ArtInfo) {
  const H = ART_H.agua, x = surface(cv, H, '#000'), s = 6, num = pad4(a.serial);
  const n = setLine(num), lead = (num.match(/^0*/)?.[0].length ?? 0) * 6, lit = new Map<number, string>();
  place(lit, n.dots, 3, 2, d => (d.x < lead ? ZERO : GOLD));
  screen(cv, x, `a ${code} ${num}`, code, t, LW, H, s, lit, (i, j) => (i < 5 + n.w && j < 11 ? 0 : 1));
  const m = new Dots(); mark(m, LW - 20 - 17 * 1.9, 18, 1.9, '#F2F2F0'); m.fill(x);
  if (a.key !== false) lens(cv, x, LW - 40, H - 38, 24, true, '#FFFFFF');
}

/** «Marquesina»: the event's name lit in the dot face over calm water, the Nº in gold below it. */
export function drawMarquesina(cv: HTMLCanvasElement, code: string, t: number, a: ArtInfo) {
  const H = ART_H.marquesina, x = surface(cv, H, '#000');
  let T = setText(a.name || '—', LW - 40, 2);
  if (T.pitch < 3.6) T = setText(a.name || '—', LW - 40, 3);
  const s = Math.max(3, Math.min(6.2, T.pitch)), rows = Math.floor(H / s), top = Math.round(44 / s), lit = new Map<number, string>();
  T.lines.forEach((l, k) => place(lit, l.dots, Math.round(20 / s), top + k * 11, d => (d.lit ? GOLD : '#F2F2F0')));
  const end = top + T.lines.length * 11 - 2, num = pad4(a.serial), n = setLine(num), lead = (num.match(/^0*/)?.[0].length ?? 0) * 6;
  const ny = rows - 10; // the digits sit on glyph rows 1–7: two rows of margin below
  if (ny >= end) place(lit, n.dots, Math.round(20 / s), ny, d => (d.x < lead ? ZERO : GOLD));
  screen(cv, x, `m ${code} ${num} ${a.name}`, code, t, LW, H, s, lit, (_i, j) => (j >= top - 1 && j <= end ? .15 : j >= ny ? .3 : j * s < 34 ? .55 : 1));
  const m = new Dots(); mark(m, 20, 16, 1.6, '#F2F2F0'); m.fill(x);
  if (a.key !== false) lens(cv, x, LW - 38, 38, 22, true, '#FFFFFF');
}

/** «Lámina»: printed paper; the Nº big in dots, the water as a halftone that grows from the corner. */
export function drawLamina(cv: HTMLCanvasElement, code: string, t: number, a: ArtInfo) {
  const H = ART_H.lamina, paper = css('--tk') || '#FFFFFF', ink = css('--abzu') || '#2152C8';
  const x = surface(cv, H, paper), s = 7, cw = Math.ceil(LW / s), ch = Math.ceil(H / s), d = new Dots();
  const g = water(code, cw, ch, 7 / 6), hv = heights(g, t);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const X = i * s + s / 2, Y = j * s + s / 2, q0 = j * cw + i, dd = g.dd[q0];
    const v = hv[q0] * .66 * Math.min(1, Math.max(0, (X + Y * .9 - 150) / 200)) * 1.5;
    const rad = Math.min(s * .44, Math.max(0, v - .14) * 3.1);
    if (rad < .3) continue;
    const q = Math.round(rad * 4) / 4;
    if (v > .9 && dd < 140) d.add(GOLD, 1, X, Y, q); else d.add(ink, 1, X, Y, q);
  }
  d.fill(x);
  const num = pad4(a.serial), n = setLine(num), lead = (num.match(/^0*/)?.[0].length ?? 0) * 6;
  const p = Math.min(12, (LW - 104) / n.w), x0 = 22 - p * .1, y0 = H - 14 - 9 * p, inkN = css('--tk-ink') || '#141415', dim = css('--tk-perf') || '#D2D2CD';
  const nd = new Dots();
  for (const q of n.dots) nd.add(q.x < lead ? dim : inkN, 1, x0 + q.x * p + p / 2, y0 + q.y * p + p / 2, p * .4);
  mark(nd, LW - 20 - 17 * 1.9, 18, 1.9, inkN);
  nd.fill(x);
  const dark = document.documentElement.dataset.ed === 'negra' || (document.documentElement.dataset.ed !== 'blanca' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (a.key !== false) lens(cv, x, LW - 40, H - 40, 24, dark, inkN);
}
