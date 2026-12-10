import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { traveller, useLens } from './glass';
import { L, setLang, useLang } from './i18n';
// The Bâb mark: the word "bâb" on the same dot matrix as Adê. Ink dots are the letters;
// the circumflex is the only lit group, in gold, like the pilot light of the object.
const B = ['#....', '#....', '#....', '####.', '#...#', '#...#', '#...#', '####.'];
const A = ['..^..', '.^.^.', '.....', '.###.', '....#', '.####', '#...#', '.####'];
const COLS = 5, ROWS = 8, GAP = 1;
const DOTS = [B, A, B].flatMap((rows, li) => rows.flatMap((row, y) => [...row].map((c, x) => ({ x: li * (COLS + GAP) + x, y, c })))).filter(d => d.c !== '.');

// boot order: the letters light up in a sweep from the left, dot by dot, and the circumflex last
const BOOT = DOTS.map((d, i) => (d.c === '^' ? 60 : d.x * 2.4 + d.y * .9 + ((i * 7919) % 5) * .6));

/** live: the circumflex is the pilot light. Lit and breathing while connected, dark when not.
 *  boot: the dots switch on one by one, like the matrix powering up, and the pilot lights last. */
export function Wordmark({ height = 22, live, boot }: { height?: number; live?: boolean; boot?: boolean }) {
  const w = 3 * COLS + 2 * GAP;
  return (
    <svg className={`wordmark${live === undefined ? '' : live ? ' on' : ' off'}${boot ? ' boot' : ''}`} viewBox={`0 0 ${w} ${ROWS}`} height={height} width={(height * w) / ROWS} role="img" aria-label="Bâb">
      {DOTS.map((d, i) => <circle key={i} cx={d.x + .5} cy={d.y + .5} r={.4} fill={d.c === '^' ? 'var(--sig)' : 'currentColor'} className={d.c === '^' ? 'hat' : undefined}
        style={boot ? { '--i': BOOT[i] } as CSSProperties : undefined} />)}
    </svg>
  );
}

/** A row of flat plates with one pressed. The pressed plate travels to the next one; with glass on,
 *  the row is a clear lens and the plate a tinted one that swells while it crosses. */
function Plates({ className, label, value, items, pick }: { className: string; label: string; value: string; pick: (v: string) => void;
  items: { v: string; lang?: string; aria?: string; body: ReactNode }[] }) {
  const row = useRef<HTMLSpanElement>(null), sel = useRef<HTMLSpanElement>(null);
  const tr = useMemo(traveller, []);
  useLens(row, false, 4);
  useLens(sel, true, 2, tr.swell);
  useLayoutEffect(() => {
    const b = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]'), s = sel.current;
    if (b && s) { s.style.width = `${b.offsetWidth}px`; s.style.transform = `translateX(${b.offsetLeft}px)`; }
  });
  const go = (v: string, el: HTMLElement) => {
    if (v === value) return;
    const s = sel.current;
    if (s) tr.go(s.getBoundingClientRect().left, el.getBoundingClientRect().left);
    pick(v);
  };
  return (
    <span className={className} role="group" aria-label={label} ref={row}>
      <span className="sel" ref={sel} aria-hidden="true" />
      {items.map(it => <button key={it.v} className={it.v} lang={it.lang} aria-label={it.aria} aria-pressed={value === it.v} onClick={e => go(it.v, e.currentTarget)}>{it.body}</button>)}
    </span>
  );
}

/** ES / EN: two flat plates like the edition switch; the lit one carries the pilot. */
export function LangSwitch() {
  const lang = useLang();
  return <Plates className="lgsw" label={L('Idioma', 'Language')} value={lang} pick={v => setLang(v as 'es' | 'en')}
    items={(['es', 'en'] as const).map(l => ({ v: l, lang: l, body: <><i />{l.toUpperCase()}</> }))} />;
}

/** Where this web's source code is (AGPL-3.0 §13: whoever uses it over the network can get it).
 *  The URL comes from package.json `repository`, or BAB_SOURCE_URL at build time for a modified copy. */
export function SourceLink() {
  return <a className="srclink" href={__SOURCE__} target="_blank" rel="noreferrer">{L('Código', 'Source')}</a>;
}

/** Both switches together, as they sit in every header. */
export function Switches() {
  return <span className="sws"><LangSwitch /><EdSwitch /></span>;
}

type Ed = 'blanca' | 'negra';
const KEY = 'bab-ed';
const sysDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
/** Applies the remembered edition before the first paint (called from main). */
export function applyEd() {
  try { const e = localStorage.getItem(KEY); if (e === 'blanca' || e === 'negra') document.documentElement.dataset.ed = e; } catch { /* no storage */ }
}
/** The edition in use right now; re-renders when the switch or the device changes it. */
export function useEd(): Ed {
  const read = (): Ed => (document.documentElement.dataset.ed as Ed | undefined) ?? (sysDark() ? 'negra' : 'blanca');
  const [ed, setEd] = useState<Ed>(read);
  useEffect(() => {
    const f = () => setEd(read());
    const q = matchMedia('(prefers-color-scheme: dark)'), mo = new MutationObserver(f);
    q.addEventListener('change', f);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ed'] });
    return () => { q.removeEventListener('change', f); mo.disconnect(); };
  }, []);
  return ed;
}

/** Blanca / negra, like Adê. Remembered on this device. */
export function EdSwitch() {
  const cur = (): Ed => (document.documentElement.dataset.ed as Ed | undefined) ?? (sysDark() ? 'negra' : 'blanca');
  const [ed, setEd] = useState<Ed>(cur);
  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme: dark)'), f = () => setEd(cur());
    q.addEventListener('change', f);
    return () => q.removeEventListener('change', f);
  }, []);
  const pick = (e: Ed) => {
    document.documentElement.dataset.ed = e;
    try { localStorage.setItem(KEY, e); } catch { /* no storage */ }
    setEd(e);
  };
  return <Plates className="edsw" label={L('Edición', 'Edition')} value={ed} pick={v => pick(v as Ed)} items={[
    { v: 'blanca', aria: L('Edición blanca', 'Light edition'), body: <i /> },
    { v: 'negra', aria: L('Edición negra', 'Dark edition'), body: <i /> },
  ]} />;
}
