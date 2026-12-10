// The rules of Bâb, as pure functions over a Db. The server runs them; tests check them.
import { BG_PUBLIC, bgIds, ROLES, themes, TEMPLATE_KINDS, type Account, type LogEntry, type AccountView, type Role, type AdminView, type DoorView, type BabEvent, type BgId, type Db, type Person, type PersonView, type ShareView, type Template, type TemplateKind, type ThemeId, type Ticket, type Workspace } from './types';

export class BabError extends Error {
  /** `extra`: more for the screen than the message says (for a wrong PIN, how many tries are left). */
  constructor(public status: number, public code: string, message: string, public extra?: Record<string, unknown>) { super(message); }
}

/** Unambiguous alphabet: no 0/O, 1/I/L. */
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_RE = /^BB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
export const PIN_RE = /^\d{4}$/;
export const MAX_FAILS = 5;
export const LOCK_MINUTES = 15;
export const MAX_ISSUE = 50;

export type Rand = (n: number) => Uint8Array;

function pick(rand: Rand, n: number): string {
  // rejection sampling keeps every character equally likely
  let out = '';
  while (out.length < n) {
    for (const b of rand(n * 2)) {
      if (b < 248) out += ALPHABET[b % 31];
      if (out.length === n) break;
    }
  }
  return out;
}

/** Inside one workspace (wsPart), the codes the other workspaces already use, and the workspace itself. */
const OTHER_CODES = new WeakMap<Db, string[]>();
const WS_OF = new WeakMap<Db, Workspace>();
/** The backgrounds a workspace may use (all, unless Abzu Studio chose some), and the one new tickets start with. */
export const bgsOf = (w?: Workspace): BgId[] => (w?.bgs?.length ? w.bgs : [...BG_PUBLIC]);
export const bgOf = (w?: Workspace): BgId => (w?.bg && bgsOf(w).includes(w.bg) ? w.bg : bgsOf(w)[0]);
/** «Escena viva»: whether a workspace's new tickets start with the art moving (on unless it says no). */
export const liveOf = (w?: Workspace): boolean => w?.live !== false;
function liveIn(v: unknown): boolean {
  if (typeof v !== 'boolean') throw new BabError(400, 'live', 'Escena viva: sí o no.');
  return v;
}
function bgIn(db: Db, v: unknown): BgId {
  const w = WS_OF.get(db);
  if (!bgIds().includes(String(v))) throw new BabError(400, 'bg', 'Ese fondo no existe.');
  if (!bgsOf(w).includes(v as BgId)) throw new BabError(400, 'bg_off', 'Ese fondo no está disponible en este espacio.');
  return v as BgId;
}
export function newCode(db: Db, rand: Rand): string {
  const taken = new Set(db.tickets.map(t => t.code));
  for (const c of OTHER_CODES.get(db) ?? []) taken.add(c); // codes are unique across every workspace
  for (;;) {
    const c = `BB-${pick(rand, 4)}-${pick(rand, 4)}`;
    if (!taken.has(c)) return c;
  }
}

export function newToken(rand: Rand): string {
  return Buffer.from(rand(24)).toString('base64url'); // 192 bits
}

export function newPin(rand: Rand): string {
  for (;;) {
    const [a, b] = rand(2);
    const v = ((a << 8) | b) % 10000;
    const pin = String(v).padStart(4, '0');
    if (!/^(\d)\1{3}$/.test(pin) && !['1234', '4321', '0123', '9876'].includes(pin)) return pin;
  }
}

export const newId = (rand: Rand) => Buffer.from(rand(9)).toString('base64url');

const clean = (s: unknown, max = 120) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// ── events ──
type EventInput = { name?: unknown; date?: unknown; time?: unknown; place?: unknown; capacity?: unknown; allowOther?: unknown };
/** Plazas: a whole number from 1 to 100 000, or nothing (no limit). */
function capacityOf(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw new BabError(400, 'capacity', 'El aforo es un número de 1 a 100 000, o vacío.');
  return n;
}
export function createEvent(db: Db, input: EventInput, rand: Rand, now: Date): BabEvent {
  const name = clean(input.name);
  const date = clean(input.date, 10);
  const time = clean(input.time, 5);
  const place = clean(input.place, 160);
  const capacity = capacityOf(input.capacity);
  if (!name) throw new BabError(400, 'event_name', 'El evento necesita un nombre.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new BabError(400, 'event_date', 'La fecha no es válida.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new BabError(400, 'event_time', 'La hora no es válida.');
  const ev: BabEvent = { id: newId(rand), name, date, time, place, capacity, allowOther: input.allowOther === true, createdAt: now.toISOString() };
  db.events.push(ev);
  return ev;
}

export function updateEvent(db: Db, id: string, input: EventInput): BabEvent {
  const ev = db.events.find(e => e.id === id);
  if (!ev) throw new BabError(404, 'event_missing', 'Ese evento ya no existe.');
  const probe = createEvent({ ...db, events: [] }, {
    name: input.name ?? ev.name, date: input.date ?? ev.date, time: input.time ?? ev.time, place: input.place ?? ev.place ?? '',
    capacity: input.capacity === undefined ? ev.capacity ?? null : input.capacity, allowOther: input.allowOther === undefined ? !!ev.allowOther : input.allowOther,
  }, () => new Uint8Array(9), new Date(ev.createdAt));
  Object.assign(ev, { name: probe.name, date: probe.date, time: probe.time, place: probe.place, capacity: probe.capacity, allowOther: probe.allowOther });
  return ev;
}

export function deleteEvent(db: Db, id: string): void {
  if (db.tickets.some(t => t.eventId === id)) throw new BabError(409, 'event_has_tickets', 'Ese evento tiene tickets. Muévelos o bórralos primero.');
  const i = db.events.findIndex(e => e.id === id);
  if (i < 0) throw new BabError(404, 'event_missing', 'Ese evento ya no existe.');
  db.events.splice(i, 1);
}

// ── people ──
export type HashPin = (pin: string, salt: string) => string;

export function createPerson(db: Db, input: { name?: unknown }, rand: Rand, hash: HashPin, now: Date): { person: Person; pin: string } {
  const name = clean(input.name, 80);
  if (!name) throw new BabError(400, 'person_name', 'La persona necesita un nombre.');
  if (db.people.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new BabError(409, 'person_exists', 'Ya hay una persona con ese nombre.');
  const pin = newPin(rand);
  const salt = Buffer.from(rand(16)).toString('hex');
  const person: Person = { id: newId(rand), name, token: newToken(rand), pinHash: hash(pin, salt), pinSalt: salt, fails: 0, lockedUntil: null, createdAt: now.toISOString() };
  db.people.push(person);
  return { person, pin };
}

/** New PIN; with `link`, also a new link (the old one stops working). */
export function resetAccess(db: Db, id: string, link: boolean, rand: Rand, hash: HashPin): { person: Person; pin: string } {
  const p = db.people.find(x => x.id === id);
  if (!p) throw new BabError(404, 'person_missing', 'Esa persona ya no existe.');
  const pin = newPin(rand);
  p.pinSalt = Buffer.from(rand(16)).toString('hex');
  p.pinHash = hash(pin, p.pinSalt);
  p.fails = 0; p.lockedUntil = null;
  if (link) p.token = newToken(rand);
  return { person: p, pin };
}

export function deletePerson(db: Db, id: string): void {
  if (db.tickets.some(t => t.personId === id)) throw new BabError(409, 'person_has_tickets', 'Esa persona tiene tickets. Muévelos o bórralos primero.');
  const i = db.people.findIndex(p => p.id === id);
  if (i < 0) throw new BabError(404, 'person_missing', 'Esa persona ya no existe.');
  db.people.splice(i, 1);
}

/** Checks a PIN against a link. Locks the link for a while after too many misses. */
export function checkPin(db: Db, token: string, pin: unknown, hash: HashPin, now: Date, equal: (a: string, b: string) => boolean): Person {
  const p = db.people.find(x => x.token === token);
  if (!p) throw new BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
  if (p.lockedUntil && Date.parse(p.lockedUntil) > now.getTime()) throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
  if (typeof pin !== 'string' || !PIN_RE.test(pin) || !equal(hash(pin, p.pinSalt), p.pinHash)) {
    p.fails += 1;
    if (p.fails >= MAX_FAILS) { p.fails = 0; p.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString(); throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.'); }
    throw new BabError(401, 'pin_wrong', 'PIN incorrecto.', { left: MAX_FAILS - p.fails });
  }
  p.fails = 0; p.lockedUntil = null;
  return p;
}

// ── tickets ──
export function issueTickets(db: Db, input: { personId?: unknown; eventId?: unknown; receipt?: unknown; count?: unknown; bg?: unknown; live?: unknown }, rand: Rand, now: Date): Ticket[] {
  const person = db.people.find(p => p.id === input.personId);
  if (!person) throw new BabError(400, 'person_missing', 'Elige a quién se le asignan los tickets.');
  const ev = db.events.find(e => e.id === input.eventId);
  if (!ev) throw new BabError(400, 'event_missing', 'Elige el evento.');
  const receipt = clean(input.receipt, 40);
  if (!receipt) throw new BabError(400, 'receipt', 'Indica el recibo de compra.');
  const count = Number(input.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_ISSUE) throw new BabError(400, 'count', `La cantidad va de 1 a ${MAX_ISSUE}.`);
  // no background (or one that does not exist): the workspace's own; one it may not use: refused
  const bg = bgIds().includes(String(input.bg)) ? bgIn(db, input.bg) : bgOf(WS_OF.get(db));
  const live = input.live === undefined || input.live === null ? liveOf(WS_OF.get(db)) : liveIn(input.live);
  const out: Ticket[] = [];
  for (let i = 0; i < count; i++) {
    db.serial += 1;
    const t: Ticket = { code: newCode(db, rand), serial: db.serial, personId: person.id, eventId: ev.id, receipt, bg, live, issuedAt: now.toISOString(), redeemedAt: null };
    db.tickets.push(t);
    out.push(t);
  }
  return out;
}

/** Same receipt already used: the tickets it issued, so the admin can be asked before issuing again. */
export const sameReceipt = (db: Db, receipt: string) => { const r = clean(receipt, 40).toLowerCase(); return r ? db.tickets.filter(t => t.receipt.toLowerCase() === r) : []; };

const findTicket = (db: Db, code: string) => {
  const t = db.tickets.find(x => x.code === code.trim().toUpperCase());
  if (!t) throw new BabError(404, 'ticket_missing', 'No hay ningún ticket con ese código.');
  return t;
};

/** Redeeming twice is an error, so nobody can use a ticket two times. */
/** `by`: the name of the account (door) that redeems it, so any door can see who let it in. */
export function redeem(db: Db, code: string, now: Date, by?: string): Ticket {
  const t = findTicket(db, code);
  if (t.voidedAt) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if (t.redeemedAt) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  t.redeemedAt = now.toISOString();
  if (by) t.redeemedBy = by;
  return t;
}

/** A group arriving together: redeems every listed ticket that is still valid, in one write.
 *  Already-used or unknown codes are skipped, never an error, so one bad ticket does not hold the rest. */
export function redeemMany(db: Db, codes: unknown, now: Date, by?: string): { done: string[]; skipped: string[] } {
  if (!Array.isArray(codes) || !codes.length || codes.length > 50) throw new BabError(400, 'codes', 'Elige de 1 a 50 tickets.');
  const done: string[] = [], skipped: string[] = [];
  for (const c of codes) {
    const t = db.tickets.find(x => x.code === String(c).toUpperCase());
    if (!t || t.redeemedAt || t.voidedAt) { skipped.push(String(c)); continue; }
    t.redeemedAt = now.toISOString();
    if (by) t.redeemedBy = by;
    done.push(t.code);
  }
  return { done, skipped };
}

/** When a redemption made without connection happened: the time the door saw it, never in the
 *  future and at most 3 days back (anything else becomes now). */
export function syncTime(at: unknown, now: Date): string {
  const ms = typeof at === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(at) ? Date.parse(at) : NaN;
  const n = now.getTime();
  return new Date(Number.isFinite(ms) && ms <= n && ms >= n - 3 * 86400000 ? ms : n).toISOString();
}

export type SyncResult = { code: string; serial?: number; r: 'done' | 'taken' | 'missing' | 'void'; redeemedAt?: string | null; redeemedBy?: string };

/** Redemptions a door made while the server could not be reached, sent when it is back, in one write.
 *  Each keeps the time it happened. A ticket another door let in meanwhile stays theirs and comes back
 *  as 'taken' (with when and by whom) so the door can say so; an unknown code comes back as 'missing'. */
export function syncRedeems(db: Db, items: unknown, now: Date, by?: string): SyncResult[] {
  if (!Array.isArray(items) || !items.length || items.length > 500) throw new BabError(400, 'items', 'Envía de 1 a 500 canjes.');
  // a door that opened from its own copy only knows the Nº (the copy keeps no codes), so either one works
  return items.map((it): SyncResult => {
    const x = (it ?? {}) as { code?: unknown; serial?: unknown; at?: unknown };
    const code = String(x.code ?? '').toUpperCase(), serial = Number(x.serial);
    const t = code ? db.tickets.find(y => y.code === code) : Number.isInteger(serial) && serial > 0 ? db.tickets.find(y => y.serial === serial) : undefined;
    const id = { code: t?.code ?? code, ...(Number.isInteger(serial) && serial > 0 ? { serial } : t ? { serial: t.serial } : {}) };
    if (!t) return { ...id, r: 'missing' };
    if (t.redeemedAt) return { ...id, r: 'taken', redeemedAt: t.redeemedAt, redeemedBy: t.redeemedBy };
    if (t.voidedAt) return { ...id, r: 'void' };
    t.redeemedAt = syncTime(x.at, now);
    if (by) t.redeemedBy = by;
    return { ...id, r: 'done', redeemedAt: t.redeemedAt, redeemedBy: by };
  });
}

export function unredeem(db: Db, code: string): Ticket {
  const t = findTicket(db, code);
  t.redeemedAt = null;
  delete t.redeemedBy;
  return t;
}

/** Anulado (a refund, a cancellation): stays in the list and the numbers, and the door turns it away.
 *  A ticket already used has to be undone first, so a void never hides who came in. */
export function voidTicket(db: Db, code: string, on: boolean, now: Date): Ticket {
  const t = findTicket(db, code);
  if (on && t.redeemedAt) throw new BabError(409, 'void_used', 'Ese ticket ya entró. Deshaz el canje antes de anularlo.');
  t.voidedAt = on ? now.toISOString() : null;
  return t;
}

export function updateTicket(db: Db, code: string, input: { eventId?: unknown; personId?: unknown; bg?: unknown; live?: unknown }): Ticket {
  const t = findTicket(db, code);
  if (input.eventId !== undefined) {
    if (!db.events.some(e => e.id === input.eventId)) throw new BabError(400, 'event_missing', 'Ese evento no existe.');
    t.eventId = input.eventId as string;
  }
  if (input.personId !== undefined) {
    if (!db.people.some(p => p.id === input.personId)) throw new BabError(400, 'person_missing', 'Esa persona no existe.');
    // a ticket that changes hands loses the links its last holder made
    if (t.personId !== input.personId) { t.shareToken = null; t.passToken = null; }
    t.personId = input.personId as string;
  }
  // a background taken out of the workspace later stays on the tickets that already have it
  if (input.bg !== undefined && input.bg !== t.bg) t.bg = bgIn(db, input.bg);
  if (input.live !== undefined) t.live = liveIn(input.live);
  return t;
}

export function deleteTicket(db: Db, code: string): void {
  const t = findTicket(db, code);
  db.tickets.splice(db.tickets.indexOf(t), 1);
}

// ── views ──
export function personView(db: Db, personId: string): PersonView {
  const p = db.people.find(x => x.id === personId);
  if (!p) throw new BabError(401, 'session', 'Tu sesión terminó. Abre tu enlace otra vez.');
  return {
    name: p.name,
    rev: db.rev,
    tickets: db.tickets.filter(t => t.personId === p.id).map(t => {
      const ev = db.events.find(e => e.id === t.eventId);
      return {
        code: t.code, serial: t.serial, bg: t.bg, live: t.live !== false, receipt: t.receipt, issuedAt: t.issuedAt, redeemedAt: t.redeemedAt, voidedAt: t.voidedAt ?? null,
        shareToken: t.shareToken ?? null, passToken: t.passToken ?? null,
        event: { name: ev?.name ?? '—', date: ev?.date ?? '', time: ev?.time ?? '', place: ev?.place ?? '' },
      };
    }),
    msgs: { share: defaultTemplate(db, p.ws ?? WS_MAIN, 'share').body, pass: defaultTemplate(db, p.ws ?? WS_MAIN, 'pass').body },
    theme: themeOf(db, p.ws),
  };
}

export function adminView(db: Db, now: Date): AdminView {
  return {
    rev: db.rev,
    events: db.events.map(({ ws: _w, ...e }) => e),
    people: db.people.map(p => ({ id: p.id, name: p.name, token: p.token, createdAt: p.createdAt, locked: !!p.lockedUntil && Date.parse(p.lockedUntil) > now.getTime() })),
    tickets: db.tickets.map(({ ws: _w, ...t }) => t),
  };
}

/** The door's view: names, numbers, events and whether each ticket is used. Nothing else. */
export function doorView(db: Db): DoorView {
  return {
    rev: db.rev,
    events: db.events.map(({ id, name, date, time, allowOther }) => ({ id, name, date, time, allowOther: !!allowOther })),
    people: db.people.map(({ id, name }) => ({ id, name })),
    tickets: db.tickets.map(({ code, serial, personId, eventId, redeemedAt, redeemedBy, voidedAt }) => ({ code, serial, personId, eventId, redeemedAt, redeemedBy, voidedAt: voidedAt ?? null })),
  };
}

// ── the change log (admin only) ──
export const LOG_KEEP = 2000;
/** Who did what: issuing, moving, voiding, undoing, deleting, links, accounts, doors. Redemptions are
 *  already on each ticket (when and which door), so they are not repeated here. */
export function addLog(db: Db, who: string, action: string, detail: string, now: Date): void {
  const e: LogEntry = { at: now.toISOString(), who: clean(who, 80), action, detail: clean(detail, 200) };
  db.log = [...(db.log ?? []), e].slice(-LOG_KEEP);
}

// ── «Preparar puerta»: a one-time code that signs a phone in as a door ──
export const PAIR_HOURS = 16; // one night: the door's session ends by itself the next day
export type Sha = (s: string) => string;
const PAIR_RE = /^[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{4}$/;
export function createPair(db: Db, accountId: unknown, label: unknown, rand: Rand, sha: Sha, now: Date): { code: string; expiresAt: string; label: string } {
  const a = db.accounts.find(x => x.id === accountId);
  if (!a) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  if (a.role !== 'puerta') throw new BabError(400, 'pair_role', 'Solo se prepara un teléfono con una cuenta de puerta.');
  const name = clean(label, 40);
  if (!name) throw new BabError(400, 'pair_label', 'Ponle un nombre a esta puerta.');
  const code = `${pick(rand, 4)}-${pick(rand, 4)}`;
  const expiresAt = new Date(now.getTime() + 15 * 60_000).toISOString(); // the code itself lasts 15 min; the session it opens, one night
  db.pairs = [...(db.pairs ?? []).filter(p => Date.parse(p.expiresAt) > now.getTime()), { hash: sha(code), accountId: a.id, label: name, expiresAt }];
  return { code, expiresAt, label: name };
}
/** Uses a pairing code once. Returns the account and the door's name for the session it opens. */
export function usePair(db: Db, code: unknown, sha: Sha, now: Date): { account: Account; label: string } {
  const c = clean(code, 9).toUpperCase();
  const norm = c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
  const p = PAIR_RE.test(c) ? (db.pairs ?? []).find(x => x.hash === sha(norm) && Date.parse(x.expiresAt) > now.getTime()) : undefined;
  if (!p) throw new BabError(403, 'pair_code', 'Ese código no vale o ya caducó. Pide otro en el admin.');
  db.pairs = (db.pairs ?? []).filter(x => x !== p);
  const account = db.accounts.find(x => x.id === p.accountId);
  if (!account || account.role !== 'puerta') throw new BabError(403, 'pair_code', 'Ese código no vale o ya caducó. Pide otro en el admin.');
  return { account, label: p.label };
}

// ── accounts (admin side) ──
/** Temporary passwords: 18 characters from an unambiguous alphabet, in groups of 6. */
export function newTempPassword(rand: Rand): string {
  const p = pick(rand, 18);
  return `${p.slice(0, 6)}-${p.slice(6, 12)}-${p.slice(12)}`;
}
const USER_RE = /^[a-z0-9._-]{1,32}$/;
const MIN_PASS = 10;
/** Admins that keep `a`'s side running: Abzu Studio's (every workspace) or that workspace's own. */
const admins = (db: Db, a?: Account) => db.accounts.filter(x => x.role === 'admin' && (!a || isSuper(x) === isSuper(a))).length;

export const accountView = (a: Account, now: Date): AccountView =>
  ({ id: a.id, user: a.user, name: a.name, role: a.role, createdAt: a.createdAt, locked: !!a.lockedUntil && Date.parse(a.lockedUntil) > now.getTime() });

function checkPassword(p: unknown): string {
  if (typeof p !== 'string' || p.length < MIN_PASS) throw new BabError(400, 'password_short', `La contraseña necesita al menos ${MIN_PASS} caracteres.`);
  if (p.length > 200) throw new BabError(400, 'password_long', 'La contraseña es demasiado larga.');
  return p;
}

/** First account only: when there are none, whoever sets up the web becomes admin. */
export function setupFirstAdmin(db: Db, input: { user?: unknown; name?: unknown; password?: unknown }, rand: Rand, hash: HashPin, now: Date): Account {
  if (db.accounts.length) throw new BabError(409, 'setup_done', 'La web ya tiene cuentas. Entra con la tuya.');
  return addAccount(db, { ...input, role: 'admin' }, checkPassword(input.password), rand, hash, now);
}

function addAccount(db: Db, input: { user?: unknown; name?: unknown; role?: unknown }, password: string, rand: Rand, hash: HashPin, now: Date): Account {
  const user = clean(input.user, 32).toLowerCase();
  const name = clean(input.name, 80) || user;
  const role = input.role as Role;
  if (!USER_RE.test(user)) throw new BabError(400, 'user', 'El usuario va en minúsculas, sin espacios, hasta 32 caracteres.');
  if (!ROLES.includes(role)) throw new BabError(400, 'role', 'Ese rol no existe.');
  if (db.accounts.some(a => a.user === user)) throw new BabError(409, 'user_exists', 'Ya hay una cuenta con ese usuario.');
  const salt = Buffer.from(rand(16)).toString('hex');
  const a: Account = { id: newId(rand), user, name, role, passHash: hash(password, salt), passSalt: salt, fails: 0, lockedUntil: null, stamp: newId(rand), createdAt: now.toISOString() };
  db.accounts.push(a);
  return a;
}

/** A new account gets a temporary password, shown once. */
export function createAccount(db: Db, input: { user?: unknown; name?: unknown; role?: unknown }, rand: Rand, hash: HashPin, now: Date): { account: Account; password: string } {
  const password = newTempPassword(rand);
  return { account: addAccount(db, input, password, rand, hash, now), password };
}

/** Same as Adê: nobody can reset their own password this way (that once locked the owner out). */
export function resetAccountPassword(db: Db, meId: string, id: string, rand: Rand, hash: HashPin): { account: Account; password: string } {
  if (meId === id) throw new BabError(400, 'reset_self', 'No puedes darte una contraseña temporal a ti. Cámbiala en «Mi contraseña».');
  const a = db.accounts.find(x => x.id === id);
  if (!a) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  const password = newTempPassword(rand);
  a.passSalt = Buffer.from(rand(16)).toString('hex');
  a.passHash = hash(password, a.passSalt);
  a.fails = 0; a.lockedUntil = null; a.stamp = newId(rand);
  return { account: a, password };
}

export function changeOwnPassword(db: Db, meId: string, current: unknown, next: unknown, rand: Rand, hash: HashPin, equal: (a: string, b: string) => boolean): Account {
  const a = db.accounts.find(x => x.id === meId);
  if (!a) throw new BabError(401, 'session', 'Tu sesión terminó. Entra otra vez.');
  if (typeof current !== 'string' || !equal(hash(current, a.passSalt), a.passHash)) throw new BabError(400, 'password_wrong', 'La contraseña actual no es correcta.');
  const p = checkPassword(next);
  a.passSalt = Buffer.from(rand(16)).toString('hex');
  a.passHash = hash(p, a.passSalt);
  a.stamp = newId(rand);
  return a;
}

export function updateAccount(db: Db, meId: string, id: string, input: { name?: unknown; role?: unknown }): Account {
  const a = db.accounts.find(x => x.id === id);
  if (!a) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  if (input.role !== undefined) {
    if (!ROLES.includes(input.role as Role)) throw new BabError(400, 'role', 'Ese rol no existe.');
    if (a.role === 'admin' && input.role !== 'admin' && admins(db, a) <= 1) throw new BabError(400, 'last_admin', 'Debe quedar al menos un admin.');
    if (id === meId && input.role !== 'admin') throw new BabError(400, 'self_role', 'No puedes quitarte el rol de admin a ti.');
    a.role = input.role as Role;
  }
  if (input.name !== undefined) { const n = clean(input.name, 80); if (n) a.name = n; }
  return a;
}

export function deleteAccount(db: Db, meId: string, id: string): void {
  if (id === meId) throw new BabError(400, 'self_delete', 'No puedes borrar tu propia cuenta.');
  const i = db.accounts.findIndex(x => x.id === id);
  if (i < 0) throw new BabError(404, 'account_missing', 'Esa cuenta ya no existe.');
  if (db.accounts[i].role === 'admin' && admins(db, db.accounts[i]) <= 1) throw new BabError(400, 'last_admin', 'Debe quedar al menos un admin.');
  db.accounts.splice(i, 1);
}

export function checkLogin(db: Db, user: unknown, password: unknown, hash: HashPin, now: Date, equal: (a: string, b: string) => boolean): Account {
  const a = db.accounts.find(x => x.user === clean(user, 32).toLowerCase());
  if (a?.lockedUntil && Date.parse(a.lockedUntil) > now.getTime()) throw new BabError(429, 'locked', 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
  if (!a || typeof password !== 'string' || !equal(hash(password, a.passSalt), a.passHash)) {
    if (a) { a.fails += 1; if (a.fails >= MAX_FAILS) { a.fails = 0; a.lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString(); } }
    throw new BabError(401, 'login_wrong', 'Usuario o contraseña incorrectos.');
  }
  a.fails = 0; a.lockedUntil = null;
  return a;
}

/** What each role may do on the admin side. */
export function can(role: Role, action: 'read' | 'redeem' | 'edit' | 'accounts'): boolean {
  if (role === 'admin') return true;
  if (role === 'editor') return action !== 'accounts';
  return action === 'read' || action === 'redeem';
}


// ── workspaces: one per client of Abzu Studio ──
/** The workspace everything before workspaces belongs to. */
export const WS_MAIN = 'abzu';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
type WsInput = { name?: unknown; until?: unknown; maxEvents?: unknown; maxTickets?: unknown; paused?: unknown; bgs?: unknown; bg?: unknown; live?: unknown; theme?: unknown };
function themeInput(v: unknown): Workspace['theme'] {
  if (v === null || v === undefined || v === '') return null;
  if (!themes().includes(String(v))) throw new BabError(400, 'ws_theme', 'Ese fondo de página no existe.');
  return v as Workspace['theme'];
}
/** The page background of a workspace (null: Bâb's own). */
export const themeOf = (db: Db, ws?: string | null): ThemeId | null => workspaces(db).find(w => w.id === (ws ?? WS_MAIN))?.theme ?? null;
/** Abzu Studio's choice of backgrounds for a workspace: some of them (never none), or null for all. */
function bgsInput(v: unknown): BgId[] | null {
  if (v === null || v === undefined) return null;
  if (!Array.isArray(v) || !v.length || v.some(x => !bgIds().includes(String(x)))) throw new BabError(400, 'ws_bgs', 'Elige al menos un fondo.');
  const set = bgIds().filter(b => v.includes(b));
  // exactly the ones for everyone = null, so a background added later for everyone reaches it too
  return set.length === BG_PUBLIC.length && BG_PUBLIC.every(b => set.includes(b)) ? null : set;
}
function bgInput(v: unknown, bgs: BgId[] | null): BgId | null {
  if (v === null || v === undefined || v === '') return null;
  if (!(bgs ?? [...BG_PUBLIC] as string[]).includes(String(v))) throw new BabError(400, 'ws_bg', 'El fondo por defecto tiene que estar entre los elegidos.');
  return v as BgId;
}
function limitOf(v: unknown, code: string, what: string): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 1_000_000) throw new BabError(400, code, `${what}: un número de 1 en adelante, o vacío.`);
  return n;
}
function untilOf(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const d = clean(v, 10);
  if (!DATE_RE.test(d) || new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) throw new BabError(400, 'ws_until', 'La fecha de fin no es válida.');
  return d;
}
export function workspaces(db: Db): Workspace[] {
  if (!db.workspaces?.length) db.workspaces = [{ id: WS_MAIN, name: 'Abzu Studio', until: null, maxEvents: null, maxTickets: null, paused: false, serial: db.serial, createdAt: new Date(0).toISOString() }];
  return db.workspaces;
}
export function findWs(db: Db, id: unknown): Workspace {
  const w = workspaces(db).find(x => x.id === id);
  if (!w) throw new BabError(404, 'ws_missing', 'Ese espacio ya no existe.');
  return w;
}
export function createWorkspace(db: Db, input: WsInput, rand: Rand, now: Date): Workspace {
  const name = clean(input.name, 80);
  if (!name) throw new BabError(400, 'ws_name', 'El espacio necesita un nombre.');
  if (workspaces(db).some(w => w.name.toLowerCase() === name.toLowerCase())) throw new BabError(409, 'ws_exists', 'Ya hay un espacio con ese nombre.');
  const w: Workspace = { id: newId(rand), name, until: untilOf(input.until), maxEvents: limitOf(input.maxEvents, 'ws_events_max', 'Eventos'), maxTickets: limitOf(input.maxTickets, 'ws_tickets_max', 'Tickets'), paused: input.paused === true, serial: 0, createdAt: now.toISOString() };
  w.bgs = bgsInput(input.bgs); w.bg = bgInput(input.bg, w.bgs);
  w.live = input.live === undefined || input.live === null ? null : liveIn(input.live);
  w.theme = themeInput(input.theme);
  workspaces(db).push(w);
  return w;
}
export function updateWorkspace(db: Db, id: string, input: WsInput): Workspace {
  const w = findWs(db, id);
  if (input.name !== undefined) { const n = clean(input.name, 80); if (!n) throw new BabError(400, 'ws_name', 'El espacio necesita un nombre.'); w.name = n; }
  if (input.until !== undefined) w.until = untilOf(input.until);
  if (input.maxEvents !== undefined) w.maxEvents = limitOf(input.maxEvents, 'ws_events_max', 'Eventos');
  if (input.maxTickets !== undefined) w.maxTickets = limitOf(input.maxTickets, 'ws_tickets_max', 'Tickets');
  if (input.paused !== undefined) w.paused = input.paused === true;
  if (input.bgs !== undefined) { w.bgs = bgsInput(input.bgs); if (w.bg && !bgsOf(w).includes(w.bg)) w.bg = null; }
  if (input.bg !== undefined) w.bg = bgInput(input.bg, w.bgs ?? null);
  if (input.live !== undefined) w.live = input.live === null ? null : liveIn(input.live);
  if (input.theme !== undefined) w.theme = themeInput(input.theme);
  return w;
}
export function deleteWorkspace(db: Db, id: string): void {
  if (id === WS_MAIN) throw new BabError(400, 'ws_main', 'El espacio de Abzu Studio no se borra.');
  findWs(db, id);
  if (db.events.some(e => e.ws === id) || db.people.some(p => p.ws === id) || db.tickets.some(t => t.ws === id)) throw new BabError(409, 'ws_has_data', 'Ese espacio tiene eventos, personas o tickets.');
  db.workspaces = workspaces(db).filter(w => w.id !== id);
  db.accounts = db.accounts.filter(a => a.ws !== id);
  db.templates = (db.templates ?? []).filter(t => t.ws !== id);
}
/** Open: full access. Closed (paused, or past its last day): its admins and editors only look. */
export function wsOpen(w: Workspace, now: Date): boolean {
  if (w.paused) return false;
  return !w.until || now.toISOString().slice(0, 10) <= w.until;
}
export function wsClosedError(w: Workspace): BabError {
  return new BabError(403, 'ws_closed', w.paused
    ? 'Este espacio está en pausa: puedes ver todo, pero no cambiar nada. Escribe a Abzu Studio para reactivarlo.'
    : `El acceso de este espacio terminó el ${w.until}: puedes ver todo, pero no cambiar nada. Escribe a Abzu Studio para renovarlo.`);
}
/** The contract's caps, checked before creating events or issuing tickets. */
export function checkWsLimits(db: Db, w: Workspace, adding: { events?: number; tickets?: number }): void {
  if (adding.events && w.maxEvents !== null && db.events.filter(e => (e.ws ?? WS_MAIN) === w.id).length + adding.events > w.maxEvents)
    throw new BabError(403, 'ws_events', `Este espacio permite ${w.maxEvents} eventos. Escribe a Abzu Studio para ampliarlo.`);
  if (adding.tickets && w.maxTickets !== null && db.tickets.filter(t => (t.ws ?? WS_MAIN) === w.id).length + adding.tickets > w.maxTickets)
    throw new BabError(403, 'ws_tickets', `Este espacio permite ${w.maxTickets} tickets; quedan ${Math.max(0, w.maxTickets - db.tickets.filter(t => (t.ws ?? WS_MAIN) === w.id).length)}. Escribe a Abzu Studio para ampliarlo.`);
}

/** One workspace's part of the base: only its events, people, tickets, accounts, log and templates,
 *  and its own Nº. `supers`: whether Abzu Studio's accounts (every workspace) are listed too. */
export function wsPart(db: Db, ws: string, supers: boolean): Db {
  const w = findWs(db, ws);
  const own = <X extends { ws?: string | null }>(xs: X[]) => xs.filter(x => x.ws !== null && (x.ws ?? WS_MAIN) === ws);
  const accIn = (a: Account) => a.ws === ws || (a.ws === undefined && ws === WS_MAIN && a.role !== 'admin') || (supers && isSuper(a));
  return { ...db, serial: w.serial, events: own(db.events), people: own(db.people), tickets: own(db.tickets), accounts: db.accounts.filter(accIn), log: own(db.log ?? []), templates: own(db.templates ?? []) };
}
/** Runs a rule inside one workspace (see wsPart); what it adds is stamped with the workspace, and
 *  nothing outside the workspace can be read or touched by it. */
export function inWs<T>(db: Db, ws: string, supers: boolean, fn: (d: Db) => T): T {
  const w = findWs(db, ws);
  const part = wsPart(db, ws, supers);
  const d: Db = { ...part, events: [...part.events], people: [...part.people], tickets: [...part.tickets], accounts: [...part.accounts], log: [...part.log!], templates: [...part.templates!] };
  OTHER_CODES.set(d, db.tickets.filter(t => !part.tickets.includes(t)).map(t => t.code));
  WS_OF.set(d, w);
  const out = fn(d);
  const merge = <X extends { ws?: string | null }>(all: X[], was: X[], now: X[], stamp: (x: X) => void) => {
    const old = new Set(was);
    for (const x of now) if (!old.has(x)) stamp(x);
    return [...all.filter(x => !old.has(x)), ...now];
  };
  const mark = (x: { ws?: string | null }) => { x.ws ??= ws; };
  db.events = merge(db.events, part.events, d.events, mark);
  db.people = merge(db.people, part.people, d.people, mark);
  db.tickets = merge(db.tickets, part.tickets, d.tickets, mark);
  db.accounts = merge(db.accounts, part.accounts, d.accounts, a => { if (a.ws === undefined) a.ws = ws; });
  db.log = merge(db.log ?? [], part.log!, d.log ?? [], mark);
  db.templates = merge(db.templates ?? [], part.templates!, d.templates ?? [], mark);
  db.pairs = d.pairs;
  w.serial = d.serial;
  return out;
}
/** An account that sees every workspace: Abzu Studio's own (from before workspaces: its admins). */
export const isSuper = (a: Account) => a.ws === null || (a.ws === undefined && a.role === 'admin');
/** The workspace an account works in (Abzu Studio's accounts pick one). */
export const wsOfAccount = (a: Account, picked: unknown, db: Db): string => {
  if (!isSuper(a)) return a.ws ?? WS_MAIN;
  return typeof picked === 'string' && workspaces(db).some(w => w.id === picked) ? picked : WS_MAIN;
};

// ── messages: saved templates per workspace ──
/** Bâb's own messages, used until a workspace saves its own (the screens show them in their language). */
export const BASE_TEMPLATES: Record<TemplateKind, string> = {
  link: 'Hola, {nombre}. Tus tickets: {enlace}\nÁbrelo antes de llegar: así tu ticket abre aunque en la puerta no haya señal.',
  pin: 'Tu PIN: {pin}',
  share: '{de} te comparte su ticket para {evento} · {fecha} {hora}: {enlace}\nEnséñalo en la puerta.',
  pass: '{de} te pasa un ticket para {evento} · {fecha} {hora}. Recógelo aquí: {enlace}\nPon tu nombre y un PIN, y el ticket queda a tu nombre.',
};
export function defaultTemplate(db: Db, ws: string, kind: TemplateKind): Template {
  const own = (db.templates ?? []).filter(t => (t.ws ?? WS_MAIN) === ws && t.kind === kind);
  return own.find(t => t.isDefault) ?? own[0] ?? { id: `base-${kind}`, kind, name: 'Bâb', body: BASE_TEMPLATES[kind], isDefault: true, createdAt: new Date(0).toISOString() };
}
type TplInput = { kind?: unknown; name?: unknown; body?: unknown; isDefault?: unknown };
function tplFields(input: TplInput, was?: Template) {
  const kind = (input.kind ?? was?.kind) as TemplateKind;
  if (!TEMPLATE_KINDS.includes(kind)) throw new BabError(400, 'tpl_kind', 'Ese tipo de mensaje no existe.');
  const name = input.name === undefined ? was!.name : clean(input.name, 60);
  if (!name) throw new BabError(400, 'tpl_name', 'Ponle un nombre a la plantilla.');
  const body = input.body === undefined ? was!.body : typeof input.body === 'string' ? input.body.replace(/\r\n/g, '\n').trim().slice(0, 1000) : '';
  if (!body) throw new BabError(400, 'tpl_body', 'El mensaje está vacío.');
  const need = kind === 'pin' ? /\{(pin)\}/ : /\{(enlace|link)\}/;
  if (!need.test(body)) throw new BabError(400, 'tpl_slot', kind === 'pin' ? 'El mensaje necesita el hueco {pin}.' : 'El mensaje necesita el hueco {enlace}.');
  return { kind, name, body };
}
const oneDefault = (db: Db, t: Template) => { for (const x of db.templates ?? []) if (x !== t && x.kind === t.kind) x.isDefault = false; t.isDefault = true; };
export function createTemplate(db: Db, input: TplInput, rand: Rand, now: Date): Template {
  const f = tplFields(input);
  const t: Template = { id: newId(rand), ...f, isDefault: false, createdAt: now.toISOString() };
  db.templates = [...(db.templates ?? []), t];
  if (input.isDefault === true || !(db.templates.some(x => x !== t && x.kind === t.kind))) oneDefault(db, t);
  return t;
}
export function updateTemplate(db: Db, id: string, input: TplInput): Template {
  const t = (db.templates ?? []).find(x => x.id === id);
  if (!t) throw new BabError(404, 'tpl_missing', 'Esa plantilla ya no existe.');
  Object.assign(t, tplFields({ ...input, kind: t.kind }, t));
  if (input.isDefault === true) oneDefault(db, t);
  return t;
}
export function deleteTemplate(db: Db, id: string): void {
  const t = (db.templates ?? []).find(x => x.id === id);
  if (!t) throw new BabError(404, 'tpl_missing', 'Esa plantilla ya no existe.');
  db.templates = (db.templates ?? []).filter(x => x !== t);
  const next = db.templates.find(x => x.kind === t.kind);
  if (t.isDefault && next) next.isDefault = true;
}

// ── a person shares or passes a ticket ──
const ownTicket = (db: Db, personId: string, code: string) => {
  const t = db.tickets.find(x => x.code === String(code).toUpperCase() && x.personId === personId);
  if (!t) throw new BabError(404, 'ticket_missing', 'No hay ningún ticket con ese código.');
  if (t.voidedAt) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if (t.redeemedAt) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  return t;
};
/** «Compartir»: a link that shows only this ticket, live. The holder keeps it and can take the link back. */
export function shareTicket(db: Db, personId: string, code: string, on: boolean, rand: Rand): Ticket {
  const t = ownTicket(db, personId, code);
  t.shareToken = on ? t.shareToken ?? newToken(rand) : null;
  return t;
}
/** «Pasar»: a one-time link. Until someone takes it, the ticket stays the holder's and still lets them in. */
export function passTicket(db: Db, personId: string, code: string, on: boolean, rand: Rand): Ticket {
  const t = ownTicket(db, personId, code);
  t.passToken = on ? t.passToken ?? newToken(rand) : null;
  return t;
}
const first = (name: string) => name.split(' ')[0];
const evOf = (db: Db, t: Ticket) => { const e = db.events.find(x => x.id === t.eventId); return { name: e?.name ?? '—', date: e?.date ?? '', time: e?.time ?? '', place: e?.place ?? '' }; };
export function shareView(db: Db, token: string): ShareView {
  const t = token.length >= 20 ? db.tickets.find(x => x.shareToken === token) : undefined;
  if (!t) throw new BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
  const p = db.people.find(x => x.id === t.personId);
  return { rev: db.rev, from: first(p?.name ?? ''), theme: themeOf(db, t.ws), ticket: { code: t.code, serial: t.serial, bg: t.bg, live: t.live !== false, redeemedAt: t.redeemedAt, voidedAt: t.voidedAt ?? null, event: evOf(db, t) } };
}
/** What the «Pasar» link shows before it is taken: who passes it and for which event, never the code. */
export function passView(db: Db, token: string, viewerId?: string): { from: string; serial: number; event: ReturnType<typeof evOf>; mine: boolean; me: string | null; theme: Workspace['theme'] } {
  const t = token.length >= 20 ? db.tickets.find(x => x.passToken === token) : undefined;
  if (!t) throw new BabError(404, 'link_unknown', 'Este enlace ya se usó o ya no es válido.');
  const p = db.people.find(x => x.id === t.personId);
  const v = viewerId ? db.people.find(x => x.id === viewerId && (x.ws ?? WS_MAIN) === (t.ws ?? WS_MAIN)) : undefined;
  return { from: first(p?.name ?? ''), serial: t.serial, event: evOf(db, t), mine: viewerId === t.personId, me: v && v.id !== t.personId ? v.name : null, theme: themeOf(db, t.ws) };
}
/** Takes a passed ticket: into the account already open on this phone (`into`), or a new one with the
 *  name and PIN the person chooses. The ticket's code stays; its name changes, so the door sees who it is. */
export function claimPass(db: Db, token: string, input: { name?: unknown; pin?: unknown }, into: string | undefined, rand: Rand, hash: HashPin, now: Date): { person: Person; ticket: Ticket; from: string } {
  const t = token.length >= 20 ? db.tickets.find(x => x.passToken === token) : undefined;
  if (!t) throw new BabError(404, 'link_unknown', 'Este enlace ya se usó o ya no es válido.');
  if (t.voidedAt) throw new BabError(409, 'voided', 'Este ticket está anulado.');
  if (t.redeemedAt) throw new BabError(409, 'already_redeemed', 'Este ticket ya estaba canjeado.');
  const ws = t.ws ?? WS_MAIN;
  const from = db.people.find(x => x.id === t.personId)?.name ?? '';
  let person = into ? db.people.find(x => x.id === into && (x.ws ?? WS_MAIN) === ws) : undefined;
  if (into && !person) throw new BabError(401, 'session', 'Tu sesión terminó. Abre tu enlace otra vez.');
  if (person?.id === t.personId) throw new BabError(400, 'pass_self', 'Este ticket ya es tuyo. Envía el enlace a quien vaya.');
  if (!person) {
    const name = clean(input.name, 80);
    if (name.length < 2) throw new BabError(400, 'person_name', 'Escribe tu nombre.');
    if (db.people.some(p => (p.ws ?? WS_MAIN) === ws && p.name.toLowerCase() === name.toLowerCase())) throw new BabError(409, 'person_exists', 'Ya hay alguien con ese nombre. Añade tu apellido.');
    const pin = typeof input.pin === 'string' ? input.pin : '';
    if (!PIN_RE.test(pin)) throw new BabError(400, 'pin_format', 'El PIN son 4 cifras.');
    if (/^(\d)\1{3}$/.test(pin) || ['1234', '4321', '0123', '9876'].includes(pin)) throw new BabError(400, 'pin_easy', 'Ese PIN es muy fácil de adivinar. Elige otro.');
    const salt = Buffer.from(rand(16)).toString('hex');
    person = { id: newId(rand), name, token: newToken(rand), pinHash: hash(pin, salt), pinSalt: salt, fails: 0, lockedUntil: null, createdAt: now.toISOString(), ws };
    db.people.push(person);
  }
  t.personId = person.id;
  t.passToken = null;
  t.shareToken = null;
  return { person, ticket: t, from };
}
