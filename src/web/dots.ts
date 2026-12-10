// Bâb's dot face: lowercase on the mark's 5×8 matrix (x-height from row 3, baseline row 7), with two
// rows of descender. The mark, the event name on «Marquesina» and every Nº are set with it, so the
// whole ticket shares one grid of dots.

/** Seeded randomness: every ticket code draws its own art. */
export function seed(s: string) {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + .5) / 16);

/** The mark: «bâb». `#` ink, `^` the circumflex, the only lit group (the pilot light). */
const MB = ['#....', '#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'];
const MA = ['..^..', '.^.^.', '.....', '.###.', '....#', '.####', '#...#', '.####'];
export const MARK = [MB, MA, MB];

type Glyph = string[];
const BLANK = '.....';
const x3 = (top: string[], mid: string[], desc: string[] = [BLANK, BLANK]): Glyph => [...top, ...mid, ...desc];
const NONE = [BLANK, BLANK, BLANK], ASC = (r: string) => [r, r, r];
const ACUTE = ['...#.', '..#..', BLANK], HAT = ['..^..', '.^.^.', BLANK], TILDE = ['.##.#', '#..#.', BLANK], DIAER = ['.#.#.', BLANK, BLANK];
const X: Record<string, string[]> = {
  a: ['.###.', '....#', '.####', '#...#', '.####'], b: ['####.', '#...#', '#...#', '#...#', '####.'], c: ['.####', '#....', '#....', '#....', '.####'],
  d: ['.####', '#...#', '#...#', '#...#', '.####'], e: ['.###.', '#...#', '#####', '#....', '.####'], h: ['####.', '#...#', '#...#', '#...#', '#...#'],
  i: ['.##..', '..#..', '..#..', '..#..', '.###.'], k: ['#..#.', '#.#..', '##...', '#.#..', '#..#.'], m: ['####.', '#.#.#', '#.#.#', '#.#.#', '#.#.#'],
  o: ['.###.', '#...#', '#...#', '#...#', '.###.'], r: ['#.##.', '##..#', '#....', '#....', '#....'], s: ['.####', '#....', '.###.', '....#', '####.'],
  u: ['#...#', '#...#', '#...#', '#...#', '.####'], v: ['#...#', '#...#', '#...#', '.#.#.', '..#..'], w: ['#.#.#', '#.#.#', '#.#.#', '#.#.#', '.#.#.'],
  x: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], z: ['#####', '...#.', '..#..', '.#...', '#####'],
};
const G: Record<string, Glyph> = {};
for (const k of 'acemorsuvwxz') G[k] = x3(NONE, X[k]);
G.n = x3(NONE, X.h);
G.b = x3(ASC('#....'), X.b); G.h = x3(ASC('#....'), X.h); G.k = x3(ASC('#....'), X.k); G.d = x3(ASC('....#'), X.d);
G.g = x3(NONE, X.d, ['....#', '.###.']); G.p = x3(NONE, X.b, ['#....', '#....']); G.q = x3(NONE, X.d, ['....#', '....#']); G.y = x3(NONE, X.u, ['....#', '.###.']);
G.f = x3(['..##.', '.#...', '.#...'], ['####.', '.#...', '.#...', '.#...', '.#...']);
G.t = x3([BLANK, '.#...', '.#...'], ['####.', '.#...', '.#...', '.#...', '..##.']);
G.i = x3([BLANK, '..#..', BLANK], X.i);
G.j = x3([BLANK, '...#.', BLANK], ['..##.', '...#.', '...#.', '...#.', '...#.'], ['...#.', '###..']);
G.l = x3(['##...', '.#...', '.#...'], ['.#...', '.#...', '.#...', '.#...', '..##.']);
for (const [k, v] of [['á', 'a'], ['é', 'e'], ['í', 'i'], ['ó', 'o'], ['ú', 'u']]) G[k] = x3(ACUTE, X[v]);
G['â'] = x3(HAT, X.a); G['ê'] = x3(HAT, X.e); G['ñ'] = x3(TILDE, X.h); G['ü'] = x3(DIAER, X.u);
const DIGITS = [
  ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'], ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'], ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'], ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'], ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'], ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
];
DIGITS.forEach((d, i) => { G[String(i)] = [BLANK, ...d, BLANK, BLANK]; });
const P = (rows: Record<number, string>): Glyph => Array.from({ length: 10 }, (_, i) => rows[i] ?? BLANK);
Object.assign(G, {
  '-': P({ 5: '.###.' }), '&': P({ 1: '.##..', 2: '#..#.', 3: '.##..', 4: '#.#.#', 5: '#..#.', 6: '#..#.', 7: '.##.#' }),
  '/': P({ 1: '....#', 2: '...#.', 3: '...#.', 4: '..#..', 5: '.#...', 6: '.#...', 7: '#....' }), '?': P({ 3: '.###.', 4: '#...#', 5: '...#.', 6: '..#..' }),
  '!': P({ 1: '..#..', 2: '..#..', 3: '..#..', 4: '..#..', 5: '..#..', 7: '..#..' }), '+': P({ 4: '..#..', 5: '.###.', 6: '..#..' }),
});
// narrow marks take 1 column
const NARROW: Record<string, Record<number, string>> = { '·': { 5: '#' }, '.': { 7: '#' }, ',': { 7: '#', 8: '#' }, ':': { 4: '#', 7: '#' }, "'": { 1: '#', 2: '#' } };

export type Dot = { x: number; y: number; lit: boolean };
export type Line = { dots: Dot[]; w: number };

/** A line of text as dots, in matrix cells. Characters the face lacks fall back to their unaccented
 *  lowercase, or a gap. */
export function setLine(text: string): Line {
  const dots: Dot[] = [];
  let x = 0;
  for (const raw of text.toLowerCase().normalize('NFC')) {
    if (raw === ' ') { x += 3; continue; }
    const n = NARROW[raw];
    if (n) { for (const [y] of Object.entries(n)) dots.push({ x, y: +y, lit: false }); x += 2; continue; }
    const g = G[raw] ?? G[raw.normalize('NFD').replace(/\p{M}/gu, '')];
    if (!g) { x += 3; continue; }
    g.forEach((row, y) => [...row].forEach((c, cx) => { if (c !== '.') dots.push({ x: x + cx, y, lit: c === '^' }); }));
    x += 6;
  }
  return { dots, w: Math.max(0, x - 1) };
}

/** Up to `max` lines, broken where the dots come out biggest for `width`. */
export function setText(text: string, width: number, max = 2): { lines: Line[]; pitch: number } {
  const words = text.trim().split(/\s+/);
  const tries: string[][] = [[words.join(' ')]];
  if (max >= 2) for (let i = 1; i < words.length; i++) tries.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
  if (max >= 3) for (let i = 1; i < words.length; i++) for (let j = i + 1; j < words.length; j++) tries.push([words.slice(0, i).join(' '), words.slice(i, j).join(' '), words.slice(j).join(' ')]);
  let best = { lines: [setLine('')], pitch: 0, score: -1 };
  for (const t of tries) {
    const lines = t.map(setLine), pitch = width / Math.max(1, ...lines.map(l => l.w));
    const score = pitch * (1 - (lines.length - 1) * .06);
    if (score > best.score) best = { lines, pitch, score };
  }
  return best;
}
