import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import qrcode from 'qrcode-generator';
import { artRatio, canMove, drawBg, drawFlag } from './art';
import { IDS } from './identities';
import { fDate, hhmm, pad4 } from './api';
import { useEd } from './brand';
import { L } from './i18n';
import { playRelease, playStamp } from './sound';

export interface TicketData {
  code: string; serial: number; bg: string; live?: boolean; receipt?: string; redeemedAt: string | null; voidedAt?: string | null;
  shareToken?: string | null; passToken?: string | null;
  event: { name: string; date: string; time: string; place?: string };
}

/** Editions: a background that brings its own ticket stock and tag (Noche Boricua; a client's own identity). */
/** Bâb's own tickets: the Nº (and on «Marquesina», the event's name) is set in the art's own dots. */
const OWN = new Set(['agua', 'marquesina', 'lamina']);
const look = (bg: string) => (OWN.has(bg) ? `ly-${bg}` : undefined);

const EDITION: Record<string, { cls: string; tag: () => string }> = {
  boricua: { cls: 'ed-pr', tag: () => L('Edición especial', 'Special edition') },
};
for (const i of IDS) EDITION[i.id] = { cls: `ed-${i.id}`, tag: () => (i.tag ? L(i.tag.es, i.tag.en) : i.name) };

/** The ticket's art. With «Escena viva» on (and a background that moves), it plays while on screen, about
 *  12 frames a second; still with reduced motion, on a phone that went quiet, or with the page hidden. */
function useArt(cv: RefObject<HTMLCanvasElement | null>, t: TicketData, ed: string, key = true) {
  const live = t.live !== false && canMove(t.bg);
  useEffect(() => {
    const el = cv.current;
    if (!el) return;
    const info = { serial: t.serial, name: t.event.name, key };
    drawBg(el, t.code, t.bg, 0, info);
    if (!live) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let seen = false, raf = 0, last = 0;
    const loop = (now: number) => {
      raf = 0;
      if (!seen || document.hidden || still.matches || document.documentElement.classList.contains('quiet')) return;
      if (now - last >= 80) { last = now; drawBg(el, t.code, t.bg, now / 1000, info); }
      raf = requestAnimationFrame(loop);
    };
    const go = () => { if (!raf) raf = requestAnimationFrame(loop); };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) go(); }, { rootMargin: '40px' });
    io.observe(el);
    const vis = () => { if (!document.hidden) go(); };
    document.addEventListener('visibilitychange', vis);
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', vis); if (raf) cancelAnimationFrame(raf); };
  }, [cv, t.code, t.bg, t.serial, t.event.name, live, ed, key]);
}

/** The QR in Bâb's dots: round modules, and the three finder squares drawn as rings. */
export function QrDots({ code, className }: { code: string; className: string }) {
  const { n, dots } = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(code);
    q.make();
    const n = q.getModuleCount();
    const fin = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
    const dots: [number, number][] = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c) && !fin(r, c)) dots.push([c, r]);
    return { n, dots };
  }, [code]);
  const F = (x: number, y: number) => (
    <g key={`${x}-${y}`} className="fg" data-c={`${x + 3.5},${y + 3.5}`}>
      <rect className="fr" x={x + .5} y={y + .5} width={6} height={6} rx={1.4} strokeWidth={1} />
      <rect className="fi" x={x + 2} y={y + 2} width={3} height={3} rx={.7} />
    </g>
  );
  return (
    <svg className={`qr ${className}`} viewBox={`-1 -1 ${n + 2} ${n + 2}`} role="img" aria-label={`${L('Código QR', 'QR code')} ${code}`}>
      {dots.map(([x, y]) => <circle key={y * n + x} className="d" cx={x + .5} cy={y + .5} r={.42} />)}
      {F(0, 0)}{F(n - 7, 0)}{F(0, n - 7)}
    </svg>
  );
}

/** One ticket. When `redeemedAt` arrives while on screen, the stub tears off and the stamp lands.
 *  Tapping it hands the ticket's own element to the big QR, which grows out of it. */
/** `moved`: the event's day or time changed since this phone last saw the ticket. */
export function Ticket({ t, onOpen: tap, k, moved }: { t: TicketData; onOpen?: (el: HTMLElement) => void; k?: number; moved?: boolean }) {
  const off = !!t.voidedAt;
  const onOpen = off ? undefined : tap;
  const root = useRef<HTMLElement>(null);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const flagRef = useRef<HTMLCanvasElement>(null);
  const ed = useEd();
  const pr = t.bg === 'boricua';
  const edn = EDITION[t.bg];
  const used = !!t.redeemedAt || off;
  const [settled, setSettled] = useState(used);
  const [flash, setFlash] = useState(false);
  const was = useRef(used);

  useArt(bgRef, t, ed);
  useEffect(() => { if (flagRef.current) drawFlag(flagRef.current); }, [pr]);
  useEffect(() => {
    if (used && !was.current) {
      was.current = used;
      // redeemed while its big QR is open: that view plays the moment, this one just settles
      if (root.current?.style.visibility === 'hidden') { setSettled(true); return; }
      setFlash(true); setSettled(false);
      const a = setTimeout(() => setSettled(true), 950), b = setTimeout(() => setFlash(false), 950);
      return () => { clearTimeout(a); clearTimeout(b); };
    }
    if (!used) setSettled(false);
    was.current = used;
  }, [used]);

  const open = (e: React.SyntheticEvent<HTMLElement>) => onOpen?.(e.currentTarget);
  const cls = ['tk', edn?.cls, look(t.bg), used && 'used', used && settled && 'settled', flash && 'flash', off && 'void'].filter(Boolean).join(' ');
  const state = off ? L('anulado', 'void') : used ? L('canjeado', 'redeemed') : L('válido', 'valid');
  return (
    <article ref={root} data-code={t.code} className={cls + (onOpen ? ' tap' : '')} style={k === undefined ? undefined : { '--k': k } as CSSProperties} aria-label={`Ticket ${pad4(t.serial)} · ${t.event.name} · ${state}`}
      {...(onOpen ? { role: 'button', tabIndex: 0, onClick: open,
        onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } } } : {})}>
      <div className="tk-main">
        <canvas className="bg" ref={bgRef} />
        {!OWN.has(t.bg) && <div className="tk-serial"><small>Nº</small>{pad4(t.serial)}</div>}
        <div className="tk-body">
          <div className="t">{t.event.name}{edn && <span className="ed">{edn.tag()}</span>}</div>
          <div className={`kv${moved ? ' moved' : ''}`}><span>{moved ? L('Cambió la hora', 'New time') : L('Fecha · hora', 'Date · time')}</span><b>{fDate(t.event.date)} · {t.event.time || '—'}</b></div>
          {t.receipt && <div className="kv"><span>{L('Recibo', 'Receipt')}</span><b>{t.receipt}</b></div>}
        </div>
        {off
          ? <div className="stamp">{L('ANULADO', 'VOID')}<small>{L('no vale', 'not valid')}</small></div>
          : <div className="stamp">{L('CANJEADO', 'REDEEMED')}<small>{t.redeemedAt ? hhmm(t.redeemedAt) : ''}</small></div>}
      </div>
      <div className="tk-stub">
        <div className="perf" />
        <div className="stub-code"><span>{L('Código', 'Code')}</span><b>{t.code}</b><div className="admit">{L('VÁLIDO · 1', 'ADMIT · 1')}</div></div>
        {pr && <canvas className="flag px" width={15} height={10} ref={flagRef} aria-label={L('Bandera de Puerto Rico', 'Flag of Puerto Rico')} />}
        <QrDots code={t.code} className="tk-qr" />
      </div>
    </article>
  );
}

/** Where tickets will be: the outline of an empty ticket, punched like the real one. */
export function GhostTicket() {
  return <div className="tk-ghost" aria-label={L('Sin tickets', 'No tickets')}><div className="g-main"><b>0</b></div><div className="g-stub" /></div>;
}

// ── The big QR ──────────────────────────────────────────────────────────────────────────────
// It is the same ticket, grown. Every part (art, Nº, title, fields, perforation, code, QR, stamp)
// travels from its exact place on the small ticket to its place in the big one, all on one spring,
// and goes back the same way on close. Parts that only exist on one side ride along with the card.

type R = { x: number; y: number; w: number; h: number };
type Rects = Partial<Record<Part, R | null>> & { perfY: number };
const PARTS = ['card', 'art', 'ser', 'ttl', 'kvd', 'kvr', 'perf', 'codeb', 'frame', 'qr', 'stamp', 'close'] as const;
type Part = typeof PARTS[number];
const BOX: Partial<Record<Part, true>> = { card: true, art: true, perf: true };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const box = (el: Element | null | undefined): R | null => {
  if (!el) return null;
  const b = el.getBoundingClientRect();
  return b.width ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
};

/** Where each part sits on the small ticket, right now. */
function measureSmall(el: HTMLElement): Rects {
  const used = el.classList.contains('used');
  const card = box(el)!;
  const q = (s: string) => el.querySelector(s);
  const kvs = el.querySelectorAll('.tk-body .kv');
  const st = q('.stamp') as HTMLElement | null, main = q('.tk-main');
  const mb = box(main);
  const S: Rects = {
    card, art: box(q('canvas.bg')), ser: box(q('.tk-serial')), ttl: box(q('.tk-body .t')), kvd: box(kvs[0]), kvr: box(kvs[1]),
    perf: used ? null : box(q('.perf')), codeb: used ? null : box(q('.stub-code')), qr: used ? null : box(q('.tk-qr')),
    stamp: used && st && mb ? { x: mb.x + st.offsetLeft, y: mb.y + st.offsetTop, w: st.offsetWidth, h: st.offsetHeight } : null,
    frame: null, close: null, perfY: 0,
  };
  // the stock's side notches sit on the perforation (or below the card once the stub is gone)
  S.perfY = mb && !used ? mb.h : card.h + 30;
  return S;
}

export function QrSheet({ t, from, onClose }: { t: TicketData; from: HTMLElement; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLCanvasElement>(null);
  const ed = useEd();
  const edn = EDITION[t.bg];
  const used = !!t.redeemedAt;
  const openedUsed = useRef(used);
  const ctl = useRef<{ close: () => void; redeem: () => void } | null>(null);
  const micro = `BÂB · ${t.code} · Nº ${pad4(t.serial)} · ${t.receipt ?? t.event.name} · `.repeat(6);

  useArt(art, t, ed, false);

  useLayoutEffect(() => {
    const ov = root.current!;
    const els = Object.fromEntries(PARTS.map(k => [k, ov.querySelector<HTMLElement>('.qs-' + k)])) as Record<Part, HTMLElement | null>;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let S = measureSmall(from), F = layout();
    let P = 0, V = 0, target = 1, raf = 0, last = 0, stampOwn = false, stampOn = openedUsed.current;

    function layout(): Rects {
      const W = innerWidth, H = innerHeight;
      const cw = Math.min(W - 32, 380), cx = (W - cw) / 2, artH = Math.round(cw * artRatio(t.bg));
      const sz = (k: Part) => { const e = els[k]; return e ? { w: e.offsetWidth, h: e.offsetHeight } : { w: 0, h: 0 }; };
      const ser = sz('ser'), ttl = sz('ttl'), kvd = sz('kvd'), kvr = sz('kvr'), cb = sz('codeb'), close = sz('close'), st = sz('stamp');
      // the QR window takes what is left of the screen, up to the card's width
      const fixed = artH + 16 + ttl.h + 12 + Math.max(kvd.h, kvr.h) + 16 + 18 + cb.h + 14 + 28 + 16 + close.h + 20;
      const qrS = Math.max(160, Math.min(cw - 96, H - 28 - fixed));
      for (const k of ['qr'] as const) { const e = els[k]; if (e) { e.style.width = e.style.height = qrS + 'px'; } }
      if (els.frame) els.frame.style.width = els.frame.style.height = qrS + 28 + 'px';
      const out: Rects = { perfY: 0 };
      let y = 0;
      out.art = { x: cx, y, w: cw, h: artH }; y += artH + 16;
      out.ttl = { x: cx + 22, y, ...ttl }; y += ttl.h + 12;
      out.kvd = { x: cx + 22, y, ...kvd }; out.kvr = { x: cx + cw - 22 - kvr.w, y, ...kvr }; y += Math.max(kvd.h, kvr.h) + 16;
      out.perf = { x: cx + 14, y, w: cw - 28, h: 2 }; out.perfY = y + 1; y += 18;
      out.codeb = { x: cx + 22, y, ...cb }; y += cb.h + 14;
      out.frame = { x: cx + (cw - qrS - 28) / 2, y, w: qrS + 28, h: qrS + 28 };
      out.qr = { x: cx + (cw - qrS) / 2, y: y + 14, w: qrS, h: qrS }; y += qrS + 28 + 16;
      out.close = { x: cx + (cw - close.w) / 2, y, ...close }; y += close.h + 20;
      const cy = Math.max(14, (H - y) / 2);
      for (const k of PARTS) { const r = out[k]; if (r) r.y += cy; }
      out.ser = { x: cx + (edn ? 10 : 12), y: cy + (edn ? 8 : 10), ...ser };
      out.card = { x: cx, y: cy, w: cw, h: y };
      out.stamp = { x: out.qr.x + (qrS - st.w) / 2, y: out.qr.y + (qrS - st.h) / 2, ...st };
      return out;
    }
    // a part with no twin on the other side is carried along with the card
    const toS = (r: R): R => { const c = S.card!, f = F.card!, k = c.w / f.w; return { x: c.x + (r.x - f.x) * k, y: c.y + (r.y - f.y) * k, w: r.w * k, h: r.h * k }; };
    const toF = (r: R): R => { const c = S.card!, f = F.card!, k = f.w / c.w; return { x: f.x + (r.x - c.x) * k, y: f.y + (r.y - c.y) * k, w: r.w * k, h: r.h * k }; };

    function render(p: number) {
      const lp = (a: number, b: number) => a + (b - a) * p, c = clamp(p);
      for (const k of PARTS) {
        const el = els[k]; if (!el) continue;
        let s = S[k], f = F[k], op = 1;
        if (k === 'stamp') { if (stampOwn) continue; if (!stampOn) { el.style.opacity = '0'; continue; } }
        if (!s && !f) { el.style.opacity = '0'; continue; }
        if (!s) { s = toS(f!); op = clamp((p - .5) / .5); }
        if (!f) { f = toF(s); op = clamp(1 - p / .3); }
        const x = lp(s.x, f.x), y = lp(s.y, f.y);
        if (BOX[k]) { el.style.transform = `translate(${x}px,${y}px)`; el.style.width = lp(s.w, f.w) + 'px'; el.style.height = lp(s.h, f.h) + 'px'; }
        else el.style.transform = `translate(${x}px,${y}px) scale(${lp(s.w / f.w, 1)})${k === 'stamp' ? ' rotate(-12deg)' : ''}`;
        el.style.opacity = String(op);
      }
      els.card!.style.setProperty('--perf', lp(S.perfY, F.perfY - F.card!.y) + 'px');
      els.card!.style.setProperty('--cut', lp(9, 12) + 'px');
      els.art!.style.setProperty('--cut', lp(9, 12) + 'px');
      (ov.querySelector('.qs-dim') as HTMLElement).style.opacity = String(c);
    }
    function step(now: number) {
      const dt = Math.min(.032, (now - last) / 1000); last = now;
      V += (230 * (target - P) - 27 * V) * dt; P += V * dt;
      const done = Math.abs(target - P) < .0008 && Math.abs(V) < .002;
      if (done) { P = target; V = 0; }
      render(P);
      if (done) { raf = 0; if (target === 0) finish(); return; }
      raf = requestAnimationFrame(step);
    }
    function go(to: number) {
      target = to;
      if (reduce) { P = to; render(P); if (to === 0) finish(); return; }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
    }
    let finished = false;
    function finish() { if (finished) return; finished = true; from.style.visibility = ''; onClose(); }

    // the moment it is redeemed with the QR open: the dots let go and fall, then the stamp lands
    function redeem() {
      playRelease();
      const svg = els.qr;
      if (svg) {
        const parts = [...svg.querySelectorAll<SVGElement>('.d, .fg')].map(d => {
          const c = d.dataset.c ? d.dataset.c.split(',').map(Number) : [+(d.getAttribute('cx') ?? 0), +(d.getAttribute('cy') ?? 0)];
          return { d, c, vx: (Math.random() - .5) * 9, vy: -Math.random() * 7 - 1, vr: (Math.random() - .5) * 540, delay: Math.random() * .28 };
        });
        const t0 = performance.now();
        const fall = (now: number) => {
          const tt0 = (now - t0) / 1000; let alive = false;
          for (const q of parts) {
            const tt = Math.max(0, tt0 - q.delay);
            if (tt < 1.4) alive = true;
            q.d.setAttribute('transform', `translate(${q.vx * tt} ${q.vy * tt + 42 * tt * tt}) rotate(${q.vr * tt} ${q.c[0]} ${q.c[1]})`);
            q.d.style.opacity = String(clamp(1 - tt / 1.3));
          }
          if (alive && !finished) requestAnimationFrame(fall); else svg.style.visibility = 'hidden';
        };
        if (reduce) svg.style.visibility = 'hidden'; else requestAnimationFrame(fall);
      }
      setTimeout(() => {
        if (finished) return;
        playStamp();
        const el = els.stamp!, f = F.stamp!;
        stampOn = true;
        if (reduce) { render(P); return; }
        stampOwn = true;
        let s = 0, v = 0, l = performance.now();
        const land = (n: number) => {
          const dt = Math.min(.032, (n - l) / 1000); l = n;
          v += (380 * (1 - s) - 20 * v) * dt; s += v * dt;
          const sc = 2.6 + (1 - 2.6) * s;
          el.style.transform = `translate(${f.x - (sc - 1) * f.w / 2}px,${f.y - (sc - 1) * f.h / 2}px) scale(${sc}) rotate(-12deg)`;
          el.style.opacity = String(clamp(s * 2.2));
          if (Math.abs(1 - s) < .001 && Math.abs(v) < .01) { stampOwn = false; return; }
          if (stampOwn && !finished) requestAnimationFrame(land);
        };
        requestAnimationFrame(land);
      }, reduce ? 0 : 520);
    }
    function close() { if (target === 0) return; stampOwn = false; S = measureSmall(from); go(0); }

    from.style.visibility = 'hidden';
    render(0);
    go(1);
    ctl.current = { close, redeem };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onResize = () => { F = layout(); render(P); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    document.body.style.overflow = 'hidden';
    els.close?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(raf); finished = true;
      from.style.visibility = '';
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = '';
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const was = useRef(used);
  useEffect(() => { if (used && !was.current) ctl.current?.redeem(); was.current = used; }, [used]);

  return (
    <div ref={root} className={`qs${used ? ' used' : ''}${edn ? ` ${edn.cls}` : ''}${OWN.has(t.bg) ? ` ly-${t.bg}` : ''}`} role="dialog" aria-modal="true" aria-label={`${L('QR del ticket', 'Ticket QR')} ${pad4(t.serial)}`}>
      <div className="qs-dim" onClick={() => ctl.current?.close()} />
      <div className="qs-p qs-card" />
      <canvas className="qs-p qs-art bg" ref={art} />
      {!OWN.has(t.bg) && <div className="qs-p qs-ser tk-serial"><small>Nº</small>{pad4(t.serial)}</div>}
      <div className="qs-p qs-ttl">{t.event.name}{edn && <span className="ed">{edn.tag()}</span>}</div>
      <div className="qs-p qs-kvd kv"><span>{L('Fecha · hora', 'Date · time')}</span><b>{fDate(t.event.date)} · {t.event.time || '—'}</b></div>
      {t.receipt && <div className="qs-p qs-kvr kv"><span>{L('Recibo', 'Receipt')}</span><b>{t.receipt}</b></div>}
      <div className="qs-p qs-perf" />
      <div className="qs-p qs-codeb stub-code"><span>{L('Código', 'Code')}</span><b>{t.code}</b><div className={`admit${used ? ' spent' : ''}`}>{used ? L('USADO · 0', 'USED · 0') : L('VÁLIDO · 1', 'ADMIT · 1')}</div></div>
      <div className="qs-p qs-frame" aria-hidden="true">
        <i className="tl" /><i className="tr" /><i className="bl" /><i className="br" />
        <div className="mt">{micro}</div><div className="mb">{micro}</div><div className="ml">{micro}</div><div className="mr">{micro}</div>
      </div>
      {!openedUsed.current && <QrDots code={t.code} className="qs-p qs-qr" />}
      <div className="qs-p qs-stamp stamp">{L('CANJEADO', 'REDEEMED')}<small>{t.redeemedAt ? hhmm(t.redeemedAt) : ''}</small></div>
      <button className="qs-p qs-close key" onClick={() => ctl.current?.close()}><span className="led" />{L('Cerrar', 'Close')}</button>
    </div>
  );
}
