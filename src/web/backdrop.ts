import { useEffect, type RefObject } from 'react';

/* The engine behind a client's own page background (see identities/README.md): one 2D canvas at half resolution, enlarged without
   smoothing like the rest of Bâb's art. What never moves is painted once per size and edition and only slid with the
   tilt; each frame draws only what moves, about 20 times a second, and nothing while the page is hidden. Still with
   «Reducir movimiento», and a phone that cannot keep up goes quiet (html.quiet), as with Bâb's own (Holo.tsx). */

export type Tilt = { x: number; y: number };
export type Scene = {
  /** A font the still layer uses: it is drawn again once the font arrives. */
  font?: string;
  ready?: () => boolean;
  load?: () => Promise<unknown>;
  /** Lays out the moving things for this size (art pixels). */
  layout(w: number, h: number): void;
  /** Paints what never moves into a layer M art pixels larger on each side. */
  still(s: CanvasRenderingContext2D, w: number, h: number, dark: boolean, M: number): void;
  /** Paints what moves; t in seconds (0 = still). */
  live(x: CanvasRenderingContext2D, w: number, h: number, t: number, dark: boolean, tilt: Tilt): void;
};
export const PX = 2; // one art pixel = 2 CSS pixels
const M = 12;

export function useBackdrop(ref: RefObject<HTMLCanvasElement | null>, make: () => Scene) {
  useEffect(() => {
    const cv = ref.current!;
    const x = cv.getContext('2d');
    if (!x) return;
    const scene = make();
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const darkQ = matchMedia('(prefers-color-scheme: dark)');
    const isDark = () => { const e = document.documentElement.dataset.ed; return e ? e === 'negra' : darkQ.matches; };
    const isStill = () => still.matches || document.documentElement.classList.contains('quiet');
    const ready = () => scene.ready ? scene.ready() : !scene.font || !document.fonts || document.fonts.check(scene.font);

    // tilt: the phone's angle relative to how it is being held (the rest point drifts slowly), or the mouse
    const aim = { x: 0, y: 0 }, cur: Tilt = { x: 0, y: 0 };
    let rest: { b: number; g: number } | null = null;
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      rest ??= { b: e.beta, g: e.gamma };
      rest.b += (e.beta - rest.b) * .004; rest.g += (e.gamma - rest.g) * .004;
      aim.x = clamp((e.gamma - rest.g) / 28); aim.y = clamp((e.beta - rest.b) / 28);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      aim.x = (e.clientX / innerWidth - .5) * 1.2; aim.y = (e.clientY / innerHeight - .5) * 1.2;
    };
    addEventListener('deviceorientation', onTilt, { passive: true });
    addEventListener('pointermove', onMove, { passive: true });

    let layer: HTMLCanvasElement | null = null, lDark = false, lFont = false;
    let w = 0, h = 0;
    const draw = (t: number) => {
      const W = Math.ceil(innerWidth / PX), H = Math.ceil(innerHeight / PX);
      if (W !== w || H !== h) { w = cv.width = W; h = cv.height = H; scene.layout(w, h); }
      cur.x += (aim.x - cur.x) * .08; cur.y += (aim.y - cur.y) * .08;
      const dark = isDark(), font = ready();
      if (!layer || layer.width !== w + 2 * M || layer.height !== h + 2 * M || lDark !== dark || lFont !== font) {
        layer ??= document.createElement('canvas');
        layer.width = w + 2 * M; layer.height = h + 2 * M; lDark = dark; lFont = font;
        scene.still(layer.getContext('2d')!, w, h, dark, M);
      }
      x.drawImage(layer, Math.round(-M - cur.x * 6), Math.round(-M - cur.y * 6));
      scene.live(x, w, h, t, dark, cur);
      x.globalAlpha = 1;
    };

    let raf = 0, last = 0, seen = 0, slow = 0, prev = 0;
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = 0;
      if (prev && now - t0 > 1500 && seen < 90 && !isStill()) { seen++; if (now - prev > 40) slow++; if (seen === 90 && slow > 45) document.documentElement.classList.add('quiet'); }
      prev = now;
      const moving = !isStill();
      if (!moving || now - last >= 50) { last = now; draw(moving ? (now - t0) / 1000 : 0); }
      if (moving && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const once = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const onVis = () => { if (!document.hidden) once(); };
    const edObs = new MutationObserver(once);
    edObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ed', 'class'] });
    addEventListener('resize', once);
    still.addEventListener('change', once);
    darkQ.addEventListener('change', once);
    document.addEventListener('visibilitychange', onVis);
    (scene.load ? scene.load() : scene.font && document.fonts ? document.fonts.load(scene.font) : Promise.resolve()).then(once, () => undefined);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('deviceorientation', onTilt);
      removeEventListener('pointermove', onMove);
      removeEventListener('resize', once);
      still.removeEventListener('change', once);
      darkQ.removeEventListener('change', once);
      document.removeEventListener('visibilitychange', onVis);
      edObs.disconnect();
    };
  }, [ref, make]);
}
