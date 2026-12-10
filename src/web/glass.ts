// Glass on controls. A control registers the parts that wear glass; the page background («Cromo»,
// Holo.tsx) paints a lens under each one while `html.glass` is on, bending the foil that is really
// behind it. Without WebGL, with «Reduce motion», on a slow phone (`html.quiet`) or under a customer's
// own page background, `html.glass` is off and the same controls stay flat CSS.
import { useLayoutEffect, type RefObject } from 'react';

export type Lens = { el: HTMLElement; tinted: boolean; radius: number; swell: () => number };
export const lenses = new Set<Lens>();
export const MAX_LENSES = 4;

/** Swell of a part travelling between two x positions: 0 at rest, 1 halfway. */
export function traveller() {
  let a = 0, b = 0;
  return {
    go(from: number, to: number) { a = from; b = to; },
    swell(el: HTMLElement) {
      if (a === b) return 0;
      const p = Math.min(Math.max((el.getBoundingClientRect().left - a) / (b - a), 0), 1);
      if (p >= 1) a = b;
      return Math.sin(Math.PI * p);
    },
  };
}

/** Registers `ref` as a lens for as long as the component is mounted. */
export function useLens(ref: RefObject<HTMLElement | null>, tinted: boolean, radius: number, swell: (el: HTMLElement) => number = () => 0) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const l: Lens = { el, tinted, radius, swell: () => swell(el) };
    lenses.add(l);
    return () => { lenses.delete(l); };
  }, [ref, tinted, radius, swell]);
}
