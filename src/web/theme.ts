import { useSyncExternalStore } from 'react';
import { IDS } from './identities';
import { PAGE_BGS } from '../core/types';

/** The page background behind everything: Bâb's «Tablero» (null), «Papel», «Umbral» or a client's own (Abzu Studio sets it per workspace).
 *  Each page remembers its last one, so a person's link opens with their client's background before the PIN. */
export type Theme = string | null;
const THEMES: string[] = [...PAGE_BGS.slice(1), ...IDS.filter(i => i.theme).map(i => i.id)];
const KEY = () => `bab-theme:${location.pathname.replace(/\/+$/, '')}`;
const ok = (v: unknown): Theme => (THEMES.includes(v as string) ? v as Theme : null);
const read = (): Theme => { try { return ok(localStorage.getItem(KEY())); } catch { return null; } };
let cur: Theme = read();
const subs = new Set<() => void>();
const mark = () => { if (cur) document.documentElement.dataset.theme = cur; else delete document.documentElement.dataset.theme; };
mark();

export function setTheme(t: Theme | undefined) {
  const v = ok(t);
  if (v === cur) return;
  cur = v; mark();
  try { if (v) localStorage.setItem(KEY(), v); else localStorage.removeItem(KEY()); } catch { /* no storage: only this visit */ }
  subs.forEach(f => f());
}
export const useTheme = () => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);
