// The door's small decisions, kept apart from the screen so the tests can check them.
import { evAt, nightOf } from './api';

const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** One letter off (a typo, a missing or extra letter): «Lucia», «Luica» and «Lusía» all find «Lucía». */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, miss = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++miss > 1) return false;
    if (a[i + 1] === b[j] && a[i] === b[j + 1]) { i += 2; j += 2; continue; } // two letters swapped
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return miss + (a.length - i) + (b.length - j) <= 1;
}
/** A name matches when it holds what was typed, or every typed word is close to one of its words. */
export function nameMatch(name: string, q: string): boolean {
  const n = fold(name), k = fold(q.trim());
  if (!k || n.includes(k)) return true;
  const words = n.split(/\s+/);
  return k.split(/\s+/).every(w => words.some(x => x.startsWith(w) || (w.length >= 4 && (near(x, w) || near(x.slice(0, w.length), w)))));
}

type Ev = { id: string; date: string; time: string };
const at = evAt;
/** The event the door is working right now: tonight's closest to the clock (the night runs until 06:00, so
 *  a party at 23:00 is still «tonight» at 2:00), else the next one, else the last. */
export function autoEvent(evs: Ev[], now = Date.now()): string {
  const night = nightOf(now);
  const tonight = evs.filter(e => nightOf(at(e)) === night).sort((a, b) => Math.abs(at(a) - now) - Math.abs(at(b) - now));
  if (tonight[0]) return tonight[0].id;
  const next = evs.filter(e => at(e) >= now).sort((a, b) => at(a) - at(b))[0];
  if (next) return next.id;
  return [...evs].sort((a, b) => at(b) - at(a))[0]?.id ?? 'all';
}

