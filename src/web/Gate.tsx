// The way in. Bâb means «door»: the entry is a ticket of its own. Its head is a black dot-matrix plate
// where the mark powers up dot by dot and the pilot lights last; the form or the PIN pad is its stub.
// When the door opens, the stub tears off along the perforation (with the paper sound) and the page
// behind it comes in.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SourceLink, Switches, Wordmark } from './brand';
import { playTear } from './sound';

/** open() tears the stub off, then calls onIn once it has fallen. */
export function useDoor(onIn: () => void) {
  const [opened, setOpened] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const open = useCallback(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setOpened(true);
    if (!still) playTear();
    timer.current = setTimeout(onIn, still ? 0 : 640);
  }, [onIn]);
  return [opened, open] as const;
}

export function Gate({ label, title, opened, children }: { label: string; title?: string; opened?: boolean; children: ReactNode }) {
  return (
    <main className={`gate${opened ? ' open' : ''}`}>
      <div className="gate-bar"><Switches /><SourceLink /></div>
      <div className="gate-tk">
        <div className="gate-head">
          <Wordmark height={30} boot live />
          <small>{label}</small>
          {title && <h1>{title}</h1>}
        </div>
        <div className="gate-stub">
          <div className="perf" />
          {children}
        </div>
      </div>
    </main>
  );
}

/** A number on the dot-matrix screen that counts up the first time it appears. */
export function Count({ n }: { n: number }) {
  const [v, setV] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? n : 0));
  const born = useRef(performance.now());
  useEffect(() => {
    // it counts up only while the page is coming in; later changes just show the new number
    if (performance.now() - born.current > 1200 || matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(n); return; }
    const t0 = performance.now(), dur = 700 + Math.min(500, n * 8);
    let raf = 0;
    const f = (now: number) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      setV(Math.round(n * e));
      if (p < 1) raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  // after the first count, each change pops the number like a flap on a departures board
  return <i className="flap" key={n}>{v}</i>;
}
