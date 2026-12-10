// Bâb's sounds, made in the browser (no files), the "Rubber stamp" set:
// the stub tears off the paper, then a rubber stamp lands with its dull thump and a bit of ink.
// When the big QR is open, its dots let go with a small tick before the stamp.
// A refusal is a low, muted bell falling. Quiet on purpose: it is a door, not a game.

let ctx: AudioContext | undefined;
let bus: GainNode | undefined;
let noiseBuf: AudioBuffer | undefined;

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    bus = ctx.createGain();
    bus.gain.value = .55;
    // a short room, so nothing sounds dry
    const len = Math.floor(ctx.sampleRate * .8), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.4) * .5;
    }
    const verb = ctx.createConvolver(), wet = ctx.createGain();
    verb.buffer = ir; wet.gain.value = .16;
    bus.connect(ctx.destination);
    bus.connect(verb).connect(wet).connect(ctx.destination);
    const n = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Browsers only allow sound after a touch or a key: the first gesture unlocks it. */
function unlockSound() {
  try { audio(); } catch { /* no sound */ }
}
if (typeof window !== 'undefined') {
  const once = () => { unlockSound(); window.removeEventListener('pointerdown', once); window.removeEventListener('keydown', once); };
  window.addEventListener('pointerdown', once);
  window.addEventListener('keydown', once);
}

function burst(a: AudioContext, at: number, dur: number, type: BiquadFilterType, freq: number, q: number, vol: number, sweepTo?: number) {
  const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
  src.buffer = noiseBuf!;
  f.type = type; f.frequency.setValueAtTime(freq, at); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + Math.min(.004, dur / 4));
  g.gain.exponentialRampToValueAtTime(.0001, at + dur);
  src.connect(f).connect(g).connect(bus!);
  src.start(at, Math.random() * .8); src.stop(at + dur + .02);
}

function tone(a: AudioContext, at: number, f0: number, f1: number, dur: number, vol: number, out: AudioNode = bus!) {
  const o = a.createOscillator(), g = a.createGain();
  o.frequency.setValueAtTime(f0, at);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + dur * .6);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + .004);
  g.gain.exponentialRampToValueAtTime(.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + dur + .05);
}

/** Paper giving way: a run of tiny crackles that speeds up over a soft body, then stops. */
function tear(a: AudioContext, at: number, dur = .22, vol = .8) {
  const n = 40;
  for (let k = 0; k < n; k++) {
    const u = k / n, t = at + dur * Math.pow(u, .8) + Math.random() * .006;
    burst(a, t, .004 + Math.random() * .01, 'bandpass', 2200 + Math.random() * 4200, 1.4, vol * (.08 + .32 * u * Math.random()));
  }
  burst(a, at, dur, 'lowpass', 900, .7, vol * .07, 2600);
}

/** The rubber stamp: a dull low thump, the slap of the block, and the ink pressing out. */
function stamp(a: AudioContext, at: number) {
  tone(a, at, 150, 52, .2, .55);
  burst(a, at, .035, 'lowpass', 1400, .7, .35);
  burst(a, at + .004, .02, 'highpass', 3000, .7, .08);
  burst(a, at + .03, .16, 'bandpass', 1900, 1.2, .07, 420);
}

function at(fn: (a: AudioContext, t: number) => void, delay = 0) {
  try { const a = audio(); fn(a, a.currentTime + .01 + delay); } catch { /* no sound */ }
}

/** The big QR's dots let go. */
export function playRelease() { at((a, t) => { burst(a, t, .004, 'highpass', 3200, .7, .18); tone(a, t, 2300, 2300, .035, .03); }); }
/** The stub tears off. */
export function playTear() { at((a, t) => tear(a, t)); }
/** The stamp lands. */
export function playStamp() { at((a, t) => stamp(a, t)); navigator.vibrate?.([24]); }
/** A correct redeem from the door: tear, then the stamp. */
export function playOk() { playTear(); at((a, t) => stamp(a, t), .26); navigator.vibrate?.([18, 240, 30]); }

export function playNo() {
  at((a, t) => {
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(bus!);
    for (const [f, d, len] of [[392, 0, .5], [293.66, .14, .7]] as const)
      for (const [r, amp, dec] of [[1, 1, 1], [2.76, .32, .45]] as const) tone(a, t + d, f * r, f * r, len * dec, .2 * amp, lp);
  });
  navigator.vibrate?.([70, 50, 70]);
}
