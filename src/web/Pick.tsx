// Bâb's own picker, in place of the system's <select>: what is chosen is always in
// sight with its own mark (the event's date plate, the person's initials, the background itself), and
// the list opens as a sheet from the bottom on a phone or a plate under the key on a wider screen, with
// big rows, a search when the list is long, and the keyboard (↑ ↓ Enter Esc, or start typing).
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { drawBg } from './art';
import { L } from './i18n';

export type Opt = { value: string; label: string; detail?: string; lead?: ReactNode; group?: string };

const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function Pick({ value, options, onChange, label, id, disabled, tone, className = '', search }: {
  value: string; options: Opt[]; onChange: (v: string) => void; label: string; id?: string; disabled?: boolean;
  /** 'screen': on the black screens (door bar, activity wall) */ tone?: 'screen'; className?: string; search?: boolean;
}) {
  // 'out' plays the closing animation before the list goes away
  const [open, setOpenRaw] = useState<false | 'in' | 'out'>(false);
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenRaw(o => {
    const next = typeof v === 'function' ? v(o === 'in') : v;
    if (next) return 'in';
    if (o === 'in') { setTimeout(() => setOpenRaw(x => (x === 'out' ? false : x)), 180); return 'out'; }
    return o;
  });
  const btn = useRef<HTMLButtonElement>(null);
  const cur = options.find(o => o.value === value);
  const lid = useId();
  return (
    <>
      <button ref={btn} type="button" id={id} className={`pick${tone ? ' dark' : ''}${open === 'in' ? ' open' : ''} ${className}`} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open === 'in'} aria-controls={open ? lid : undefined} aria-label={`${label}: ${cur?.label ?? '—'}`}
        onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
        onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); } }}>
        {cur?.lead && <span className="pk-lead">{cur.lead}</span>}
        <span className="pk-txt"><b>{cur?.label ?? '—'}</b>{cur?.detail && <small>{cur.detail}</small>}</span>
        <svg className="pk-chev" viewBox="0 0 10 6" aria-hidden="true">{[[1, 1], [3, 3], [5, 5], [7, 3], [9, 1]].map(([x, y]) => <circle key={x} cx={x} cy={y} r=".95" />)}</svg>
      </button>
      {open && <Sheet out={open === 'out'} lid={lid} anchor={btn.current!} title={label} options={options} value={value} tone={tone} search={search ?? options.length > 7}
        onPick={v => { setOpen(false); if (v !== value) onChange(v); btn.current?.focus({ preventScroll: true }); }} onClose={() => { setOpen(false); btn.current?.focus({ preventScroll: true }); }} />}
    </>
  );
}

function Sheet({ out, lid, anchor, title, options, value, tone, search, onPick, onClose }: {
  out: boolean; lid: string; anchor: HTMLElement; title: string; options: Opt[]; value: string; tone?: 'screen'; search: boolean;
  onPick: (v: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => { const k = fold(q.trim()); return k ? options.filter(o => fold(`${o.label} ${o.detail ?? ''}`).includes(k)) : options; }, [q, options]);
  const [act, setAct] = useState(() => Math.max(0, options.findIndex(o => o.value === value)));
  const box = useRef<HTMLDivElement>(null);
  const ul = useRef<HTMLUListElement>(null);
  const phone = matchMedia('(max-width: 640px)').matches;
  // on a wider screen the plate hangs 4 px under the key, as wide as it (240–360 px), lined up with its
  // left edge; over the key when there is more room above
  const [{ pos, up }] = useState(() => {
    if (phone) return { pos: {} as CSSProperties, up: false };
    const r = anchor.getBoundingClientRect(), want = Math.min(400, (search ? 46 : 0) + 8 + options.length * 43);
    const below = innerHeight - r.bottom - 16, above = r.top - 16;
    const w = Math.min(360, Math.max(r.width, 240)), left = Math.max(12, Math.min(r.left, innerWidth - w - 12));
    const goUp = below < want && above > below;
    return { up: goUp, pos: (goUp ? { bottom: innerHeight - r.top + 4, left, width: w, maxHeight: Math.min(want, above) } : { top: r.bottom + 4, left, width: w, maxHeight: Math.min(want, below) }) as CSSProperties };
  });

  useEffect(() => { setAct(a => Math.min(a, Math.max(0, list.length - 1))); }, [list.length]);
  // keep the lit row in view by scrolling the list only (scrollIntoView would move the page behind too)
  useEffect(() => {
    const l = ul.current, li = l?.querySelector<HTMLElement>(`[data-i="${act}"]`);
    if (!l || !li) return;
    if (li.offsetTop < l.scrollTop) l.scrollTop = li.offsetTop - 4;
    else if (li.offsetTop + li.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = li.offsetTop + li.offsetHeight - l.clientHeight + 4;
  }, [act]);
  useEffect(() => {
    if (!search) ul.current?.focus({ preventScroll: true });
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    const away = () => { if (!phone) onClose(); };
    document.addEventListener('pointerdown', out, true);
    addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', out, true); removeEventListener('resize', away); };
  }, [anchor, onClose, phone, search]);

  const typed = useRef({ s: '', t: 0 });
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAct(a => Math.min(list.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAct(a => Math.max(0, a - 1)); }
    else if (e.key === 'Home') { e.preventDefault(); setAct(0); }
    else if (e.key === 'End') { e.preventDefault(); setAct(list.length - 1); }
    else if (e.key === 'Enter' && list[act]) { e.preventDefault(); onPick(list[act].value); }
    else if (!search && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      // start typing a name to jump to it
      const t = typed.current, now = Date.now();
      t.s = (now - t.t < 700 ? t.s : '') + fold(e.key); t.t = now;
      const i = list.findIndex(o => fold(o.label).startsWith(t.s));
      if (i >= 0) setAct(i);
    }
  };

  // the keys work wherever the focus is while the list is open (the key itself keeps it on some browsers)
  const keyRef = useRef(key); keyRef.current = key;
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => keyRef.current(e as unknown as KeyboardEvent);
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  let lastGroup: string | undefined;
  return createPortal(
    // a click inside the sheet stays here (React would carry it to the row the key sits in)
    <div className={`pk-layer${phone ? ' pk-phone' : ''}${out ? ' out' : ''}`} onClick={e => e.stopPropagation()}>
      {phone && <div className="pk-scrim" onClick={onClose} />}
      <div ref={box} className={`pk-sheet${tone ? ' dark' : ''}${up ? ' up' : ''}`} style={phone ? undefined : pos} role="dialog" aria-label={title}>
        {phone && <div className="pk-head"><span className="pk-grip" /><b>{title}</b><button type="button" className="key sm" onClick={onClose}><span className="led" />{L('Cerrar', 'Close')}</button></div>}
        {search && <input className="pk-q" type="search" value={q} onChange={e => { setQ(e.target.value); setAct(0); }} placeholder={L('Buscar', 'Search')} aria-label={L(`Buscar en ${title}`, `Search ${title}`)} aria-controls={lid} aria-activedescendant={list[act] ? `${lid}-${act}` : undefined} autoFocus={!phone} autoComplete="off" spellCheck={false} />}
        <ul ref={ul} id={lid} className="pk-list" role="listbox" aria-label={title} tabIndex={-1} aria-activedescendant={list[act] ? `${lid}-${act}` : undefined}>
          {list.map((o, i) => {
            const head = o.group && o.group !== lastGroup ? o.group : null; lastGroup = o.group;
            return [
              head && <li key={`g-${head}`} className="pk-group" role="presentation">{head}</li>,
              <li key={o.value} id={`${lid}-${i}`} data-i={i} role="option" aria-selected={o.value === value} className={`pk-opt${i === act ? ' act' : ''}`}
                onPointerMove={() => setAct(i)} onClick={() => onPick(o.value)}>
                <span className="led" />
                {o.lead && <span className="pk-lead">{o.lead}</span>}
                <span className="pk-txt"><b>{o.label}</b>{o.detail && <small>{o.detail}</small>}</span>
              </li>,
            ];
          })}
          {!list.length && <li className="pk-none" role="presentation">0</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

// ── marks for the rows ──
const MES = () => L('ene feb mar abr may jun jul ago sep oct nov dic', 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec').split(' ');
/** An event's date as a small plate: the day in dot matrix, the month under it. */
export function DateMark({ date }: { date: string }) {
  const [, m, d] = (date || '').split('-');
  return <span className="mk-date"><b>{d ? +d : '·'}</b><i>{m ? MES()[+m - 1] : ''}</i></span>;
}
/** A person's initials on a black plate. */
export function Initials({ name }: { name: string }) {
  const ini = name.trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
  return <span className="mk-ini">{ini || '·'}</span>;
}
/** The background itself, drawn small (each one is drawn from a code, so this one uses a fixed sample). */
export function BgMark({ id }: { id: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (cv.current) drawBg(cv.current, 'BB-MUES-TRA2', id); }, [id]);
  return <span className="mk-bg"><canvas ref={cv} className="bg" /></span>;
}
/** The «Auto» / «all» choices: the circumflex pilot of the mark. */
export function PilotMark({ lit }: { lit?: boolean }) { return <span className={`mk-pilot${lit ? ' lit' : ''}`} />; }
