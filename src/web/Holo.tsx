// The page's foil, «Cromo» (medium intensity): liquid chrome behind everything.
// Grey reflections run along slow waves (the «Ondas» family) and the brightest turns gold;
// tilting the phone (or moving the mouse) slides the light across it.
// One WebGL quad, square pixels, ordered 4×4 dither, so it stays Abzu pixel art.
// It also paints the glass of the controls registered in glass.ts: each lens reads the same foil at
// bent coordinates, so it really refracts what is behind it, in the same pass.
import { useEffect, useRef } from 'react';
import { lenses, MAX_LENSES } from './glass';

const VERT = `attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 res; uniform float t, px, dark, dpr, mode; uniform vec2 tilt; uniform vec3 bg, tint;
// lenses, in CSS pixels from the top left: x y w h · radius, swell, tinted
uniform int nl; uniform vec4 lens[${MAX_LENSES}]; uniform vec3 lensP[${MAX_LENSES}];
float bayer(vec2 c) {
  vec2 a = mod(c, 2.), b = mod(floor(c / 2.), 2.);
  float x = 2. * a.x + 3. * a.y - 4. * a.x * a.y;   // 0 2 3 1
  float y = 2. * b.x + 3. * b.y - 4. * b.x * b.y;
  return (4. * x + y + .5) / 16.;
}
vec3 cromo(vec2 fc) {
  vec2 cell = floor(fc / px);
  vec2 uv = cell * px / res.y;
  float asp = res.x / res.y;
  float w = sin(uv.x * 2.6 + t * .11 + sin(uv.y * 1.9 - t * .07) * 1.5)
          + .6 * sin(uv.y * 3.7 - t * .09 + uv.x * 1.2 + tilt.y * .6);
  vec2 d = normalize(vec2(.78, .62));
  float s = dot(uv - .5 * vec2(asp, 1.), d) - (tilt.x * .7 - tilt.y * .5);
  float sheen = exp(-s * s * 9.);
  // liquid chrome: reflections run along the waves as the phone tilts; the brightest turns gold
  float n = w + .5 * sin(uv.x * 5.3 - uv.y * 4.1 + t * .13);
  float v = .5 + .5 * sin(n * 3.1 + tilt.x * 2.4 + tilt.y * 1.6);
  vec3 steel = dark > .5 ? vec3(.78, .8, .86) : vec3(.36, .38, .44);
  vec3 c = mix(steel, vec3(.949, .663, 0.), smoothstep(.9, 1., v) * .9);
  float k = .02 + .2 * smoothstep(.25, 1., v) + .12 * sheen * v;
  float q = floor(k * 5. + bayer(cell)) / 5.;
  return mix(bg, c, q * mix(.34, .5, dark));
}
const vec3 GOLD = vec3(.949, .663, 0.);
// one round dot per cell of pitch device pixels, antialiased at any density
float dotMask(vec2 fc, float pitch, float r) { vec2 l = (fract(fc / pitch) - .5) * pitch; return clamp(r - length(l) + .5, 0., 1.); }
// «Tablero»: the page is the ticket's own LED board. Every dot is there, unlit; the abzu water fills
// the bottom of the board with a thin gold crest, the same water the tickets carry.
vec3 tablero(vec2 fc) {
  float P = 6. * dpr;
  vec2 c = floor(fc / P), uv = (c + .5) * P / res.y;
  vec3 abzu = dark > .5 ? vec3(.298, .49, 1.) : vec3(.129, .322, .784);
  vec3 off = mix(bg, dark > .5 ? vec3(1.) : vec3(0.), dark > .5 ? .07 : .07);
  float sw = .5 * sin(uv.x * 3.1 + t * .35 + tilt.x * 1.5) + .3 * sin(uv.x * 7.3 - t * .5) + .2 * sin(uv.x * 1.3 + t * .2);
  float level = .17 + .05 * sw + tilt.y * .03, depth = level - uv.y;
  vec3 lit = off; float on = 0.;
  if (depth > 0.) {
    float v = .5 + .5 * sin(uv.x * 11. + uv.y * 17. - t * .45 + sin(uv.y * 9. - uv.x * 5. + t * .3) * 1.6);
    float b = smoothstep(.3, 1., v) * (1. - depth * 2.2) * .95;
    float q = floor(b * 4. + bayer(c)) / 4.;
    lit = mix(off, abzu, q * .85); on = q;
    if (depth < P / res.y * 1.05) { lit = GOLD; on = 1.; }
  }
  float m = dotMask(fc, P, P * (on > 0. ? .36 : .3));
  return mix(bg, lit, m);
}
// «Papel»: security ticket stock. Two guilloché rosettes printed in a faint ink cross into a moiré,
// and a holographic thread down the right side turns from gold to abzu as the phone tilts. Nothing
// moves but the light: the lines shift only with the tilt.
float rosette(vec2 p, float k, float lobes, float ph) {
  float r = length(p), a = atan(p.y, p.x);
  float f = r / k + .45 * sin(a * lobes + r / (k * 2.3) + ph);
  return abs(fract(f) - .5) * k;      // ~distance to the nearest line, in CSS px
}
vec3 papel(vec2 fc) {
  vec2 p = vec2(fc.x, res.y - fc.y) / dpr, R = res / dpr;
  float lw = .55 / dpr + .25;
  float a = rosette(p - vec2(-.15 * R.x, 1.1 * R.y) - tilt * 12., 22., 14., tilt.x * .8);
  float b = rosette(p - vec2(1.15 * R.x, -.1 * R.y) + tilt * 12., 26., 11., tilt.y * .8);
  float l = max(1. - smoothstep(lw - .5, lw + .5, a), 1. - smoothstep(lw - .5, lw + .5, b));
  vec3 ink = dark > .5 ? vec3(1.) : vec3(.08, .08, .09);
  vec3 col = mix(bg, ink, l * (dark > .5 ? .05 : .065));
  // the thread: 14 px wide, 9% from the right edge, dotted, iridescent with the tilt
  float tx = R.x * .91, d = abs(p.x - tx);
  if (d < 7.) {
    float s = .5 + .5 * sin(p.y * .045 + tilt.x * 5. + tilt.y * 3. + t * .15);
    vec3 abzu = dark > .5 ? vec3(.298, .49, 1.) : vec3(.129, .322, .784);
    vec3 holo = mix(abzu, GOLD, smoothstep(.35, .75, s));
    float m = dotMask(fc - vec2(tx * dpr, 0.), 3.5 * dpr, 1.15 * dpr);
    col = mix(col, holo, m * (.35 + .5 * s) * (1. - smoothstep(5., 7., d)));
  }
  return col;
}
// «Umbral»: bâb is a door. The room is dark dots; light comes in under the door at the bottom and
// opens upward as a wedge of gold dots, breathing very slowly; the tilt moves where the door stands.
vec3 umbral(vec2 fc) {
  float P = 6. * dpr;
  vec2 c = floor(fc / P), uv = (c + .5) * P / res.y;
  float asp = res.x / res.y, x = uv.x - asp * (.5 + tilt.x * .12), y = uv.y;
  float spread = (.1 + y * (.38 + tilt.y * .08)) * min(asp, 1.);
  float wedge = 1. - smoothstep(.3, 1., abs(x) / spread);
  float rays = .82 + .18 * sin(atan(x, y + .25) * 22. + t * .08);
  float I = wedge * exp(-y * 4.2) * rays * (1. + .05 * sin(t * .9));
  I += (1. - smoothstep(0., .012, y)) * (1. - smoothstep(.2, .3, abs(x)));   // the gap under the door
  float q = I < .1 ? 0. : floor(clamp(I, 0., 1.) * 5. + bayer(c)) / 5.;
  vec3 off = mix(bg, dark > .5 ? vec3(1.) : vec3(0.), .06);
  vec3 lit = mix(off, GOLD, q * (dark > .5 ? .85 : .75));
  return mix(bg, lit, dotMask(fc, P, P * (q > 0. ? .36 : .28)));
}
vec3 foil(vec2 fc) {
  if (mode < .5) return cromo(fc);
  if (mode < 1.5) return tablero(fc);
  if (mode < 2.5) return papel(fc);
  return umbral(fc);
}
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
void main() {
  vec3 col = foil(gl_FragCoord.xy);
  vec2 p = vec2(gl_FragCoord.x, res.y - gl_FragCoord.y) / dpr;
  for (int i = 0; i < ${MAX_LENSES}; i++) {
    if (i >= nl) break;
    vec4 L = lens[i]; vec3 P = lensP[i];
    float sw = P.y;
    vec2 hs = L.zw * .5 * (1. + sw * vec2(.12, .3)), ctr = L.xy + L.zw * .5, lp = p - ctr;
    float r = min(P.x * (1. + sw), min(hs.x, hs.y)), sd = box(lp, hs, r);
    if (sd > 8.) continue;
    // a soft contact shadow just outside
    if (sd > 0.) { col *= 1. - .1 * (1. - dark * .5) * pow(clamp(1. - box(lp - vec2(0., 2.), hs, r) / 8., 0., 1.), 2.); continue; }
    vec2 g = normalize(vec2(box(lp + vec2(.5, 0.), hs, r) - box(lp - vec2(.5, 0.), hs, r),
                            box(lp + vec2(0., .5), hs, r) - box(lp - vec2(0., .5), hs, r)) + 1e-5);
    // inside: the foil magnified and bent toward the rim, frosted, then tinted (less while it travels)
    float bend = pow(1. - smoothstep(0., 10., -sd), 2.), mag = 1.2 + sw * .3;
    vec2 q = ctr + lp / mag + g * bend * 10.;
    vec3 glass = mix(foil(vec2(q.x, res.y / dpr - q.y) * dpr), mix(bg, vec3(1.), .6 - dark * .5), .42 - dark * .2);
    glass = mix(glass, tint, P.z * (1. - .45 * smoothstep(.05, .5, sw)));
    float rim = 1. - smoothstep(0., 1.2, -sd), lit = dot(g, normalize(vec2(-.6, -.8)));
    glass += rim * (max(lit, 0.) * (.5 + dark * .25) + .1 + dark * .08);
    glass *= 1. - rim * max(-lit, 0.) * .2;
    col = mix(col, glass, clamp(.5 - sd * dpr, 0., 1.));
  }
  gl_FragColor = vec4(col, 1.);
}`;

const rgb = (css: string, fallback: string) => {
  const [r, g, b] = (css.match(/\d+(\.\d+)?/g) ?? fallback.split(',')).map(Number);
  return [r / 255, g / 255, b / 255] as const;
};
const readBg = () => rgb(getComputedStyle(document.body).backgroundColor, '241,241,239');
// the tinted lens takes the screen's black, like the flat pressed plate
function readTint() {
  const probe = document.createElement('i');
  probe.style.color = 'var(--screen)';
  document.body.append(probe);
  const c = rgb(getComputedStyle(probe).color, '20,20,21');
  probe.remove();
  return c;
}

// Preview only: ?fondo=cromo|tablero|papel|umbral (remembered in this browser) picks the page background
// while J chooses one. The chosen one replaces the others before this reaches main.
const MODES = ['cromo', 'tablero', 'papel', 'umbral'];
function mode() {
  const q = new URLSearchParams(location.search).get('fondo');
  if (q && MODES.includes(q)) localStorage.setItem('bab-fondo', q);
  const m = localStorage.getItem('bab-fondo') ?? 'cromo';
  return MODES.includes(m) ? m : 'cromo';
}

export function Holo() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) { cv.remove(); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram()!;
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { cv.remove(); return; }
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(pr, n);
    const uRes = U('res'), uT = U('t'), uPx = U('px'), uDark = U('dark'), uTilt = U('tilt'), uBg = U('bg');
    const uMode = U('mode'), uTint = U('tint'), uDpr = U('dpr'), uN = U('nl'), uLens = U('lens'), uLensP = U('lensP');
    const lv = new Float32Array(MAX_LENSES * 4), lpv = new Float32Array(MAX_LENSES * 3);

    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const darkQ = matchMedia('(prefers-color-scheme: dark)');
    let bg = readBg(), tint = readTint();
    const isDark = () => { const e = document.documentElement.dataset.ed; return e ? e === 'negra' : darkQ.matches; };
    const onScheme = () => { bg = readBg(); tint = readTint(); once(); };
    darkQ.addEventListener('change', onScheme);
    const edObs = new MutationObserver(onScheme);
    edObs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ed'] });

    // tilt: the phone's angle relative to how it is being held (the rest point drifts slowly),
    // or the mouse on a computer
    const aim = { x: 0, y: 0 }, cur = { x: 0, y: 0 };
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
    // iOS asks for permission to read the angle, and only from a touch
    const ask = () => {
      const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      D.requestPermission?.().catch(() => undefined);
      removeEventListener('pointerdown', ask);
    };
    addEventListener('deviceorientation', onTilt);
    addEventListener('pointermove', onMove);
    addEventListener('pointerdown', ask);

    // still: with reduced motion, or on a phone too slow to keep up (it goes quiet: the foil stops
    // and the page drops its decorative motion, so the door's answers stay fast), one frame per change
    let quiet = document.documentElement.classList.contains('quiet');
    const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
    if (!quiet && ((nav.deviceMemory ?? 8) <= 2 || nav.connection?.saveData)) goQuiet();
    function goQuiet() { quiet = true; document.documentElement.classList.add('quiet'); glass(); }
    // glass only while the foil moves; still, the controls stay flat CSS
    function glass() { document.documentElement.classList.toggle('glass', !(still.matches || quiet)); }
    const isStill = () => still.matches || quiet;
    let slow = 0, seen = 0, last = 0;

    let raf = 0, w = 0, h = 0, dpr = 1;
    const t0 = performance.now();
    const frame = (now: number) => {
      raf = 0;
      // measure the first seconds once the page has settled: most frames late means a slow phone
      if (!quiet && last && now - t0 > 1500 && seen < 90) { seen++; if (now - last > 40) slow++; if (seen === 90 && slow > 45) goQuiet(); }
      last = now;
      dpr = Math.min(devicePixelRatio || 1, 2);
      const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
      if (W !== w || H !== h) { w = cv.width = W; h = cv.height = H; gl.viewport(0, 0, w, h); }
      cur.x += (aim.x - cur.x) * .06; cur.y += (aim.y - cur.y) * .06;
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uT, isStill() ? 0 : (now - t0) / 1000);
      gl.uniform1f(uPx, 3 * dpr);
      gl.uniform1f(uDark, isDark() ? 1 : 0);
      gl.uniform2f(uTilt, cur.x, cur.y);
      gl.uniform3f(uBg, bg[0], bg[1], bg[2]);
      gl.uniform3f(uTint, tint[0], tint[1], tint[2]);
      gl.uniform1f(uDpr, dpr);
      gl.uniform1f(uMode, MODES.indexOf(mode()));
      let k = 0;
      // clear lenses first, so a tinted lens inside a row is drawn over it
      if (!isStill()) for (const l of [...lenses].sort((x, y) => +x.tinted - +y.tinted)) {
        if (k === MAX_LENSES) break;
        const b = l.el.getBoundingClientRect();
        if (!b.width || b.bottom < -10 || b.top > innerHeight + 10) continue;
        lv.set([b.left, b.top, b.width, b.height], k * 4);
        lpv.set([l.radius, l.swell(), l.tinted ? 1 : 0], k * 3);
        k++;
      }
      gl.uniform1i(uN, k);
      gl.uniform4fv(uLens, lv);
      gl.uniform3fv(uLensP, lpv);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!document.hidden && !isStill()) raf = requestAnimationFrame(frame);
    };
    const once = () => { glass(); if (!raf) raf = requestAnimationFrame(frame); };
    const onVis = () => { if (!document.hidden) once(); };
    addEventListener('resize', once);
    still.addEventListener('change', once);
    document.addEventListener('visibilitychange', onVis);
    glass();
    raf = requestAnimationFrame(frame);
    return () => {
      document.documentElement.classList.remove('glass');
      cancelAnimationFrame(raf);
      removeEventListener('deviceorientation', onTilt);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', ask);
      removeEventListener('resize', once);
      still.removeEventListener('change', once);
      document.removeEventListener('visibilitychange', onVis);
      darkQ.removeEventListener('change', onScheme);
      edObs.disconnect();
    };
  }, []);
  return <canvas ref={ref} className="holo" aria-hidden="true" />;
}
