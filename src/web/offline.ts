// What keeps the night going when the server cannot be reached (a hosting outage, no wifi at the door).
//  · The door keeps a copy of what it needs to let people in (names, Nº, events, who is in) and,
//    while the server is down, redeems against it and queues the redemptions on the device. When the
//    server answers again the queue goes up on its own (/api/admin/redeem-sync), each with its own time.
//  · A person keeps their own tickets, so their QR opens with no server at all.
// Only what each screen already shows is kept, nothing more (only the essentials). Signing out deletes it.
import { useSyncExternalStore } from 'react';
import { ApiError } from './api';

/** The server could not be reached or could not answer: no network, a time-out, Cloudflare 52x, a 5xx. */
export const isDown = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status >= 500);

const read = <T,>(k: string): T | null => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* no storage */ } };

// ── the door ──
// The copy keeps no ticket codes, only a fingerprint of each one (PBKDF2 with a salt of this device):
// enough to check a QR or a typed code with no server, but a lost phone gives nobody a code to copy.
// The queue goes up by Nº for the same reason.
type Ev = { id: string; name: string; date: string; time: string; allowOther?: boolean };
type Tk = { code: string; h?: string; serial: number; personId: string; eventId: string; redeemedAt: string | null; redeemedBy?: string; voidedAt?: string | null };
type Me = { name: string; role: 'admin' | 'editor' | 'puerta'; door?: string };
export type DoorCopy = { v?: 2; salt?: string; events: Ev[]; people: { id: string; name: string }[]; tickets: Tk[]; me: Me; savedAt: string };
/** A redemption made on this device that the server has not seen yet. Older copies queued the code. */
export type Queued = { serial?: number; code?: string; at: string };
export type Clash = { code: string; serial: number; who: string; r: 'taken' | 'missing' | 'void'; redeemedAt?: string | null; redeemedBy?: string };

const DOOR = 'bab-door-copy', QUEUE = 'bab-door-queue', CLASH = 'bab-door-clash', SALT = 'bab-door-salt';

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
function salt(): string {
  let v = ''; try { v = localStorage.getItem(SALT) ?? ''; } catch { /* */ }
  if (!v) { v = hex(crypto.getRandomValues(new Uint8Array(16)).buffer); try { localStorage.setItem(SALT, v); } catch { /* */ } }
  return v;
}
const memo = new Map<string, string>();
/** A ticket code's fingerprint on this device. Slow on purpose (2 000 rounds), so it cannot be guessed back. */
export async function fingerprint(code: string, s: string): Promise<string | null> {
  const k = `${s}:${code}`;
  if (memo.has(k)) return memo.get(k)!;
  if (!crypto?.subtle) return null; // https or localhost only
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(s), iterations: 2000 }, key, 128);
  const h = hex(bits);
  memo.set(k, h);
  return h;
}

/** Keeps only the door's fields, even when the account is an admin with receipts and links in its state. */
export async function saveDoor(s: { events: Ev[]; people: { id: string; name: string }[]; tickets: Tk[]; me: { name: string; user?: string; role: Me['role']; door?: string } }) {
  const sl = salt();
  const tickets: Tk[] = [];
  for (const { code, serial, personId, eventId, redeemedAt, redeemedBy, voidedAt } of s.tickets) {
    const h = await fingerprint(code, sl);
    if (h) tickets.push({ code: '', h, serial, personId, eventId, redeemedAt, redeemedBy, voidedAt: voidedAt ?? null });
  }
  if (tickets.length !== s.tickets.length) return; // no way to keep it safely here: keep nothing
  write(DOOR, {
    v: 2, salt: sl,
    events: s.events.map(({ id, name, date, time, allowOther }) => ({ id, name, date, time, allowOther: !!allowOther })),
    people: s.people.map(({ id, name }) => ({ id, name })),
    tickets,
    me: { name: s.me.name || s.me.user || '', role: s.me.role, ...(s.me.door ? { door: s.me.door } : {}) },
    savedAt: new Date().toISOString(),
  } satisfies DoorCopy);
}
/** The copy; one saved before fingerprints (with codes) is dropped so no code stays on the phone. */
export const loadDoor = () => { const c = read<DoorCopy>(DOOR); if (c && c.v !== 2) { write(DOOR, null); return null; } return c; };
/** The ticket a scanned or typed code belongs to: by its code when the server sent it, else by fingerprint. */
export async function findTicket<T extends Tk>(tickets: T[], code: string, s?: string): Promise<T | undefined> {
  const t = tickets.find(x => x.code && x.code === code);
  if (t || !s || !tickets.some(x => x.h)) return t;
  const h = await fingerprint(code, s);
  return h ? tickets.find(x => x.h === h) : undefined;
}

// a tiny store so every part of the panel sees the queue change at once
const subs = new Set<() => void>();
const ping = () => subs.forEach(f => f());
const subscribe = (f: () => void) => { subs.add(f); const onStorage = (e: StorageEvent) => { if (e.key === QUEUE || e.key === CLASH) f(); }; window.addEventListener('storage', onStorage); return () => { subs.delete(f); window.removeEventListener('storage', onStorage); }; };
let qRaw = '', qVal: Queued[] = [], cRaw = '', cVal: Clash[] = [];
const snapQ = () => { let r = ''; try { r = localStorage.getItem(QUEUE) ?? ''; } catch { /* */ } if (r !== qRaw) { qRaw = r; qVal = read<Queued[]>(QUEUE) ?? []; } return qVal; };
const snapC = () => { let r = ''; try { r = localStorage.getItem(CLASH) ?? ''; } catch { /* */ } if (r !== cRaw) { cRaw = r; cVal = read<Clash[]>(CLASH) ?? []; } return cVal; };
export const useQueue = () => useSyncExternalStore(subscribe, snapQ, snapQ);
export const useClashes = () => useSyncExternalStore(subscribe, snapC, snapC);

export const queued = () => snapQ();
const same = (q: Queued, t: { serial: number; code?: string }) => (q.serial ? q.serial === t.serial : !!q.code && q.code === t.code);
export function enqueue(tks: { serial: number; code?: string }[]) {
  const q = snapQ(), at = new Date().toISOString();
  write(QUEUE, [...q, ...tks.filter(t => !q.some(x => same(x, t))).map(t => ({ serial: t.serial, at }))]);
  ping();
}
/** «Deshacer» on a redemption that never left the device. */
export function dequeue(t: { serial: number; code?: string }) { write(QUEUE, snapQ().filter(x => !same(x, t))); ping(); }
/** The ones that went up leave the queue; what came back wrong is kept to show. */
export function settle(sent: Queued[], clashes: Clash[]) {
  write(QUEUE, snapQ().filter(x => !sent.some(y => y.at === x.at && y.serial === x.serial && y.code === x.code)));
  if (clashes.length) write(CLASH, [...snapC(), ...clashes].slice(-50));
  ping();
}
export function clearClashes() { write(CLASH, null); ping(); }

/** What the door shows: the last copy from the server with this device's queued redemptions on top. */
export function withQueue<S extends { tickets: Tk[]; me: { name: string; user?: string } }>(s: S, q: Queued[]): S {
  if (!q.length) return s;
  const me = (s.me as { door?: string }).door || s.me.name || s.me.user || '';
  return { ...s, tickets: s.tickets.map(t => { const x = !t.redeemedAt && q.find(y => same(y, t)); return x ? { ...t, redeemedAt: x.at, redeemedBy: me, queued: true } : t; }) };
}

/** Signing out of the panel forgets the copy (the queue is never thrown away: Salir waits for it). */
export function forgetDoor() { write(DOOR, null); write(CLASH, null); ping(); }

// ── a person ──
const P = (token: string) => `bab-p-${token}`;
export const savePerson = (token: string, v: unknown) => write(P(token), v);
export const loadPerson = <T,>(token: string) => read<T>(P(token));
export const forgetPerson = (token: string) => write(P(token), null);
