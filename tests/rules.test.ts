import { describe, it, expect } from 'vitest';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import * as R from '../src/core/rules';
import { emptyDb, type Db } from '../src/core/types';

const rand: R.Rand = n => new Uint8Array(randomBytes(n));
const hash: R.HashPin = (pin, salt) => scryptSync(pin, salt, 32).toString('hex');
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const now = new Date('2026-11-08T22:00:00Z');

function setup(): { db: Db; pid: string; pin: string; token: string; evId: string } {
  const db = emptyDb();
  const ev = R.createEvent(db, { name: 'Cena de gala', date: '2026-12-14', time: '20:30' }, rand, now);
  const { person, pin } = R.createPerson(db, { name: 'Lucía Mora' }, rand, hash, now);
  return { db, pid: person.id, pin, token: person.token, evId: ev.id };
}

describe('codes', () => {
  it('are unique, in the BB-XXXX-XXXX format and without ambiguous characters', () => {
    const { db, pid, evId } = setup();
    for (let i = 0; i < 40; i++) R.issueTickets(db, { personId: pid, eventId: evId, receipt: `R-${i}`, count: 50, bg: 'ondas' }, rand, now);
    const codes = db.tickets.map(t => t.code);
    expect(new Set(codes).size).toBe(2000);
    for (const c of codes) expect(c).toMatch(R.CODE_RE);
    expect(codes.join('')).not.toMatch(/[01OIL]/);
  });
  it('never repeats a code even if chance tries', () => {
    const { db, pid, evId } = setup();
    R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-1', count: 1 }, () => new Uint8Array(8), now);
    let calls = 0;
    const sticky: R.Rand = n => (calls++ < 2 ? new Uint8Array(n) : new Uint8Array(randomBytes(n)));
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-2', count: 1 }, sticky, now);
    expect(t.code).not.toBe(db.tickets[0].code);
  });
  it('serial numbers go up and are not reused after deleting', () => {
    const { db, pid, evId } = setup();
    const a = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-1', count: 3 }, rand, now);
    R.deleteTicket(db, a[2].code);
    const [b] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-2', count: 1 }, rand, now);
    expect(a.map(t => t.serial)).toEqual([1, 2, 3]);
    expect(b.serial).toBe(4);
  });
});

describe('issuing', () => {
  it('requires a person, an event, a receipt and a valid count', () => {
    const { db, pid, evId } = setup();
    expect(() => R.issueTickets(db, { personId: 'x', eventId: evId, receipt: 'R', count: 1 }, rand, now)).toThrow(/a quién/);
    expect(() => R.issueTickets(db, { personId: pid, eventId: 'x', receipt: 'R', count: 1 }, rand, now)).toThrow(/evento/);
    expect(() => R.issueTickets(db, { personId: pid, eventId: evId, receipt: ' ', count: 1 }, rand, now)).toThrow(/recibo/);
    expect(() => R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R', count: 0 }, rand, now)).toThrow(/cantidad/);
    expect(() => R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R', count: 51 }, rand, now)).toThrow(/cantidad/);
    expect(db.tickets).toHaveLength(0);
  });
  it('an unknown background falls back to Agua, the default', () => {
    const { db, pid, evId } = setup();
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R', count: 1, bg: '<script>' }, rand, now);
    expect(t.bg).toBe('agua');
  });
});

describe('redemption', () => {
  it('a ticket is redeemed only once', () => {
    const { db, pid, evId } = setup();
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R', count: 1 }, rand, now);
    R.redeem(db, t.code, now);
    expect(() => R.redeem(db, t.code, now)).toThrow(/ya estaba canjeado/);
    R.unredeem(db, t.code);
    expect(R.redeem(db, t.code.toLowerCase(), now).redeemedAt).toBe(now.toISOString());
  });
  it('an unknown code gives a clear error', () => {
    const { db } = setup();
    expect(() => R.redeem(db, 'BB-AAAA-AAAA', now)).toThrow(/No hay ningún ticket/);
  });
});

describe("each person's access", () => {
  it('the right PIN gets in and a wrong one does not', () => {
    const { db, token, pin } = setup();
    expect(R.checkPin(db, token, pin, hash, now, equal).name).toBe('Lucía Mora');
    const wrong = pin === '0000' ? '1111' : '0000';
    expect(() => R.checkPin(db, token, wrong, hash, now, equal)).toThrow(/PIN incorrecto/);
    expect(() => R.checkPin(db, 'otro', pin, hash, now, equal)).toThrow(/enlace/);
  });
  it('after 5 failures the link locks for 15 minutes, even with the right PIN', () => {
    const { db, token, pin } = setup();
    const wrong = pin === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) expect(() => R.checkPin(db, token, wrong, hash, now, equal)).toThrow();
    expect(() => R.checkPin(db, token, pin, hash, now, equal)).toThrow(/Demasiados intentos/);
    const later = new Date(now.getTime() + 16 * 60_000);
    expect(R.checkPin(db, token, pin, hash, later, equal).name).toBe('Lucía Mora');
  });
  it('a new link invalidates the old one', () => {
    const { db, pid, token } = setup();
    const { pin, person } = R.resetAccess(db, pid, true, rand, hash);
    expect(person.token).not.toBe(token);
    expect(() => R.checkPin(db, token, pin, hash, now, equal)).toThrow(/enlace/);
    expect(R.checkPin(db, person.token, pin, hash, now, equal).id).toBe(pid);
  });
  it('PINs have 4 digits and avoid obvious ones', () => {
    for (let i = 0; i < 500; i++) {
      const p = R.newPin(rand);
      expect(p).toMatch(/^\d{4}$/);
      expect(['0000', '1111', '1234', '9999']).not.toContain(p);
    }
  });
  it('cada persona ve solo sus tickets', () => {
    const { db, pid, evId } = setup();
    const { person: other } = R.createPerson(db, { name: 'Andrés Pita' }, rand, hash, now);
    R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-1', count: 2 }, rand, now);
    R.issueTickets(db, { personId: other.id, eventId: evId, receipt: 'R-2', count: 3 }, rand, now);
    const v = R.personView(db, pid);
    expect(v.tickets).toHaveLength(2);
    expect(v.tickets.every(t => t.receipt === 'R-1')).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(/pinHash|token|Andrés/);
  });
  it('the admin view carries no PIN material', () => {
    const { db } = setup();
    expect(JSON.stringify(R.adminView(db, now))).not.toMatch(/pinHash|pinSalt/);
  });
  it('a group gets in at once and we know which door let it in', () => {
    const { db, pid, evId } = setup();
    const ts = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-9', count: 3 }, rand, now);
    R.redeem(db, ts[0].code, now, 'Puerta 1');
    const r = R.redeemMany(db, [ts[0].code, ts[1].code, ts[2].code, 'BB-NOPE-NOPE'], now, 'Puerta 2');
    expect(r.done).toEqual([ts[1].code, ts[2].code]);
    expect(r.skipped).toHaveLength(2);
    expect(db.tickets.find(t => t.code === ts[0].code)!.redeemedBy).toBe('Puerta 1');
    expect(db.tickets.find(t => t.code === ts[1].code)!.redeemedBy).toBe('Puerta 2');
    R.unredeem(db, ts[1].code);
    expect(db.tickets.find(t => t.code === ts[1].code)!.redeemedBy).toBeUndefined();
  });
  it('uploads offline redemptions with their time, and respects the door that got there first', () => {
    const { db, pid, evId } = setup();
    const ts = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-5', count: 3 }, rand, now);
    R.redeem(db, ts[0].code, now, 'Puerta 1');
    const r = R.syncRedeems(db, [
      { code: ts[0].code, at: '2026-11-08T21:50:00.000Z' },
      { code: ts[1].code.toLowerCase(), at: '2026-11-08T21:40:12.345Z' },
      { code: ts[2].code, at: '2026-11-09T09:00:00.000Z' }, // in the future → now
      { code: 'BB-NOPE-NOPE', at: '2026-11-08T21:41:00.000Z' },
    ], now, 'Puerta 2');
    expect(r.map(x => x.r)).toEqual(['taken', 'done', 'done', 'missing']);
    expect(r[0]).toMatchObject({ redeemedBy: 'Puerta 1', redeemedAt: now.toISOString() });
    expect(db.tickets[1]).toMatchObject({ redeemedAt: '2026-11-08T21:40:12.345Z', redeemedBy: 'Puerta 2' });
    expect(db.tickets[2].redeemedAt).toBe(now.toISOString());
    expect(R.syncTime('2026-11-01T00:00:00Z', now)).toBe(now.toISOString()); // more than 3 days ago
    expect(R.syncTime('ayer', now)).toBe(now.toISOString());
    expect(() => R.syncRedeems(db, [], now)).toThrow();
  });
  it('the door receives only what it needs to let people in', () => {
    const { db, pid, evId } = setup();
    R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-77', count: 2, bg: 'boricua' }, rand, now);
    const v = R.doorView(db), txt = JSON.stringify(v);
    expect(v.tickets).toHaveLength(2);
    expect(Object.keys(v.tickets[0]).sort()).toEqual(['code', 'eventId', 'personId', 'redeemedAt', 'redeemedBy', 'serial', 'voidedAt']);
    expect(Object.keys(v.people[0]).sort()).toEqual(['id', 'name']);
    expect(txt).not.toMatch(/R-77|boricua|token|pin|issuedAt|createdAt/);
  });
});

describe('voided tickets, offline by Nº, door pairing, log, capacity', () => {
  it('a voided ticket never gets in, alone, in a group or when uploading redemptions, and works again when reactivated', () => {
    const { db, pid, evId } = setup();
    const [a, b] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-1', count: 2 }, rand, now);
    R.voidTicket(db, a.code, true, now);
    expect(() => R.redeem(db, a.code, now)).toThrow(/anulado/);
    expect(R.redeemMany(db, [a.code, b.code], now).done).toEqual([b.code]);
    expect(R.syncRedeems(db, [{ code: a.code }], now)[0].r).toBe('void');
    R.voidTicket(db, a.code, false, now);
    expect(R.redeem(db, a.code, now).redeemedAt).toBeTruthy();
    expect(() => R.voidTicket(db, a.code, true, now)).toThrow(/Deshaz/); // one that already got in cannot be voided
    expect(R.doorView(db).tickets[0].voidedAt).toBeNull();
  });
  it("offline redemptions can be uploaded by Nº (the door's copy keeps no codes)", () => {
    const { db, pid, evId } = setup();
    const [a, b] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-1', count: 2 }, rand, now);
    const r = R.syncRedeems(db, [{ serial: a.serial, at: '2026-11-08T21:00:00.000Z' }, { serial: 999 }, { serial: b.serial }], now, 'Puerta norte');
    expect(r.map(x => x.r)).toEqual(['done', 'missing', 'done']);
    expect(r[0]).toMatchObject({ code: a.code, serial: a.serial });
    expect(db.tickets[0]).toMatchObject({ redeemedAt: '2026-11-08T21:00:00.000Z', redeemedBy: 'Puerta norte' });
  });
  it('a wrong PIN says how many attempts are left, and the fifth locks', () => {
    const { db, token } = setup();
    for (let i = 4; i >= 1; i--) {
      try { R.checkPin(db, token, '0000', hash, now, equal); } catch (e) { expect((e as R.BabError).extra).toEqual({ left: i }); }
    }
    expect(() => R.checkPin(db, token, '0000', hash, now, equal)).toThrow(/Demasiados/);
  });
  it('door pairing: the code works once, for 15 minutes, and only for door accounts', () => {
    const db = emptyDb();
    const sha: R.Sha = s => createHash('sha256').update(s).digest('hex');
    const admin = R.setupFirstAdmin(db, { user: 'admin', password: 'contraseña-larga' }, rand, hash, now);
    const door = R.createAccount(db, { user: 'puerta', role: 'puerta' }, rand, hash, now).account;
    expect(() => R.createPair(db, admin.id, 'Norte', rand, sha, now)).toThrow(/puerta/);
    expect(() => R.createPair(db, door.id, '  ', rand, sha, now)).toThrow(/nombre/);
    const p = R.createPair(db, door.id, 'Puerta norte', rand, sha, now);
    expect(p.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(JSON.stringify(db.pairs)).not.toContain(p.code); // only the fingerprint
    expect(R.usePair(db, p.code.replace('-', '').toLowerCase(), sha, now)).toMatchObject({ label: 'Puerta norte', account: { id: door.id } });
    expect(() => R.usePair(db, p.code, sha, now)).toThrow(/caducó/);
    const q = R.createPair(db, door.id, 'Sur', rand, sha, now);
    expect(() => R.usePair(db, q.code, sha, new Date(now.getTime() + 16 * 60_000))).toThrow(/caducó/);
  });
  it('the log records who did what and does not grow without limit', () => {
    const db = emptyDb();
    for (let i = 0; i < R.LOG_KEEP + 5; i++) R.addLog(db, 'Admin', 'issue', `línea ${i}`, now);
    expect(db.log).toHaveLength(R.LOG_KEEP);
    expect(db.log!.at(-1)).toMatchObject({ who: 'Admin', action: 'issue', detail: `línea ${R.LOG_KEEP + 4}` });
  });
  it("events keep place, capacity and whether they accept other events' tickets; a repeated receipt is detected", () => {
    const { db, pid, evId } = setup();
    const e = R.updateEvent(db, evId, { place: 'Calle Fortaleza 1, San Juan', capacity: '120', allowOther: true });
    expect(e).toMatchObject({ place: 'Calle Fortaleza 1, San Juan', capacity: 120, allowOther: true, name: 'Cena de gala' });
    expect(R.updateEvent(db, evId, { capacity: '' }).capacity).toBeNull();
    expect(() => R.updateEvent(db, evId, { capacity: 0 })).toThrow(/aforo/);
    R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R-9', count: 2 }, rand, now);
    expect(R.sameReceipt(db, ' r-9 ')).toHaveLength(2);
    expect(R.doorView(db).events[0].allowOther).toBe(true);
  });
});

describe('events and people', () => {
  it('validates date and time', () => {
    const db = emptyDb();
    expect(() => R.createEvent(db, { name: 'X', date: '2026-13-01', time: '20:00' }, rand, now)).toThrow(/fecha/);
    expect(() => R.createEvent(db, { name: 'X', date: '2026-02-30', time: '20:00' }, rand, now)).toThrow(/fecha/);
    expect(() => R.createEvent(db, { name: 'X', date: '2026-12-01', time: '25:00' }, rand, now)).toThrow(/hora/);
  });
  it('does not delete an event or a person with tickets', () => {
    const { db, pid, evId } = setup();
    R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R', count: 1 }, rand, now);
    expect(() => R.deleteEvent(db, evId)).toThrow(/tiene tickets/);
    expect(() => R.deletePerson(db, pid)).toThrow(/tiene tickets/);
  });
  it('does not repeat person names', () => {
    const { db } = setup();
    expect(() => R.createPerson(db, { name: 'lucía mora' }, rand, hash, now)).toThrow(/Ya hay/);
  });
});

describe('admin-side accounts', () => {
  const first = () => {
    const db = emptyDb();
    const a = R.setupFirstAdmin(db, { user: 'Admin', name: 'Admin', password: 'una-clave-larga' }, rand, hash, now);
    return { db, a };
  };
  it('the first account is admin and can be created only once', () => {
    const { db, a } = first();
    expect(a.role).toBe('admin');
    expect(a.user).toBe('admin');
    expect(() => R.setupFirstAdmin(db, { user: 'otra', password: 'una-clave-larga' }, rand, hash, now)).toThrow(/ya tiene cuentas/);
  });
  it('asks for passwords of at least 10 characters', () => {
    expect(() => R.setupFirstAdmin(emptyDb(), { user: 'admin', password: 'corta' }, rand, hash, now)).toThrow(/10 caracteres/);
  });
  it('temporary passwords have 18 unambiguous characters, in groups of 6', () => {
    const { db } = first();
    const { password } = R.createAccount(db, { user: 'puerta1', role: 'puerta' }, rand, hash, now);
    expect(password).toMatch(/^[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{6}-[A-HJ-NP-Z2-9]{6}$/);
    expect(R.checkLogin(db, 'PUERTA1', password, hash, now, equal).role).toBe('puerta');
  });
  it('nobody gives themselves a temporary password', () => {
    const { db, a } = first();
    expect(() => R.resetAccountPassword(db, a.id, a.id, rand, hash)).toThrow(/a ti/);
  });
  it('there is always at least one admin', () => {
    const { db, a } = first();
    const { account: b } = R.createAccount(db, { user: 'ana', role: 'admin' }, rand, hash, now);
    expect(() => R.updateAccount(db, a.id, a.id, { role: 'editor' })).toThrow(/a ti/);
    R.updateAccount(db, a.id, b.id, { role: 'editor' });
    expect(() => R.deleteAccount(db, b.id, a.id)).toThrow(/al menos un admin/);
    expect(() => R.deleteAccount(db, a.id, a.id)).toThrow(/propia/);
  });
  it('5 failures lock the account for 15 minutes', () => {
    const { db } = first();
    for (let i = 0; i < 5; i++) expect(() => R.checkLogin(db, 'admin', 'mala-clave-xx', hash, now, equal)).toThrow(/incorrectos/);
    expect(() => R.checkLogin(db, 'admin', 'una-clave-larga', hash, now, equal)).toThrow(/Demasiados/);
    expect(R.checkLogin(db, 'admin', 'una-clave-larga', hash, new Date(now.getTime() + 16 * 60_000), equal).user).toBe('admin');
  });
  it('changing the password closes old sessions (the stamp changes)', () => {
    const { db, a } = first();
    const before = a.stamp;
    expect(() => R.changeOwnPassword(db, a.id, 'mala', 'otra-clave-larga', rand, hash, equal)).toThrow(/actual/);
    R.changeOwnPassword(db, a.id, 'una-clave-larga', 'otra-clave-larga', rand, hash, equal);
    expect(a.stamp).not.toBe(before);
    expect(R.checkLogin(db, 'admin', 'otra-clave-larga', hash, now, equal).id).toBe(a.id);
  });
  it('permissions by role', () => {
    expect(R.can('puerta', 'redeem')).toBe(true);
    expect(R.can('puerta', 'edit')).toBe(false);
    expect(R.can('editor', 'edit')).toBe(true);
    expect(R.can('editor', 'accounts')).toBe(false);
    expect(R.can('admin', 'accounts')).toBe(true);
  });
});

describe('workspaces', () => {
  const two = () => {
    const db = emptyDb();
    R.workspaces(db);
    const w = R.createWorkspace(db, { name: 'Cliente A', maxEvents: 1, maxTickets: 3 }, rand, now);
    const ev0 = R.inWs(db, R.WS_MAIN, true, d => R.createEvent(d, { name: 'Abzu', date: '2026-12-01', time: '21:00' }, rand, now));
    const ev = R.inWs(db, w.id, false, d => R.createEvent(d, { name: 'Gala A', date: '2026-12-02', time: '21:00' }, rand, now));
    const p = R.inWs(db, w.id, false, d => R.createPerson(d, { name: 'Ana Ruiz' }, rand, hash, now).person);
    return { db, w, ev0, ev, p };
  };
  it('earlier data stays in Abzu Studio and each workspace sees only its own', () => {
    const { db, w, ev0, ev } = two();
    expect(R.workspaces(db)[0]).toMatchObject({ id: R.WS_MAIN, name: 'Abzu Studio' });
    expect(R.wsPart(db, w.id, false).events.map(e => e.id)).toEqual([ev.id]);
    expect(R.wsPart(db, R.WS_MAIN, true).events.map(e => e.id)).toEqual([ev0.id]);
    expect(() => R.inWs(db, w.id, false, d => R.updateEvent(d, ev0.id, { name: 'x' }))).toThrow(/no existe/);
  });
  it('each workspace counts its own Nº and codes never repeat across workspaces', () => {
    const { db, w, ev, p } = two();
    const a = R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 2 }, rand, now));
    expect(a.map(t => t.serial)).toEqual([1, 2]);
    expect(a.every(t => t.ws === w.id)).toBe(true);
    expect(R.findWs(db, w.id).serial).toBe(2);
    expect(R.findWs(db, R.WS_MAIN).serial).toBe(0);
  });
  it('event and ticket limits', () => {
    const { db, w, ev, p } = two();
    expect(() => R.checkWsLimits(db, w, { events: 1 })).toThrow(/permite 1 eventos/);
    expect(() => R.checkWsLimits(db, w, { tickets: 4 })).toThrow(/quedan 3/);
    R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 3 }, rand, now));
    expect(() => R.checkWsLimits(db, w, { tickets: 1 })).toThrow(/ws_tickets|quedan 0/);
  });
  it('closed when paused or past its date', () => {
    const { w } = two();
    expect(R.wsOpen(w, now)).toBe(true);
    w.until = '2026-11-08'; expect(R.wsOpen(w, now)).toBe(true);
    w.until = '2026-11-07'; expect(R.wsOpen(w, now)).toBe(false);
    w.until = null; w.paused = true; expect(R.wsOpen(w, now)).toBe(false);
  });
  it('earlier admin accounts see every workspace; the rest, their own', () => {
    const { db, w } = two();
    const sup = R.setupFirstAdmin(db, { user: 'admin', name: 'Admin', password: 'una-clave-larga-1' }, rand, hash, now);
    const cli = R.inWs(db, w.id, false, d => R.createAccount(d, { user: 'ana', role: 'admin' }, rand, hash, now).account);
    expect(R.isSuper(sup)).toBe(true);
    expect(R.isSuper(cli)).toBe(false);
    expect(R.wsOfAccount(cli, R.WS_MAIN, db)).toBe(w.id);
    expect(R.wsOfAccount(sup, w.id, db)).toBe(w.id);
    expect(R.wsPart(db, w.id, false).accounts.map(a => a.user)).toEqual(['ana']);
    // the client's only admin cannot be removed, even though Abzu Studio has admins too
    expect(() => R.inWs(db, w.id, true, d => R.deleteAccount(d, sup.id, cli.id))).toThrow(/al menos un admin/);
  });
  it("a workspace with data, or Abzu Studio's, cannot be deleted", () => {
    const { db, w } = two();
    expect(() => R.deleteWorkspace(db, R.WS_MAIN)).toThrow(/no se borra/);
    expect(() => R.deleteWorkspace(db, w.id)).toThrow(/tiene eventos/);
  });
  it('backgrounds: Abzu Studio picks which ones each workspace uses and which its tickets start with', () => {
    const { db, w, ev, p } = two();
    const issue = (bg?: string) => R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 1, bg }, rand, now))[0];
    expect(issue().bg).toBe('agua'); // nothing picked: all, starting with Agua
    R.updateWorkspace(db, w.id, { bgs: ['boricua', 'topo'], bg: 'boricua' });
    expect(R.bgsOf(w)).toEqual(['boricua', 'topo']);
    expect(issue().bg).toBe('boricua');
    expect(issue('topo').bg).toBe('topo');
    expect(() => issue('ondas')).toThrow(/no está disponible/);
    // the Agua ticket issued before keeps it, but it cannot get one that is not allowed
    const first = R.wsPart(db, w.id, false).tickets[0];
    expect(first.bg).toBe('agua');
    expect(() => R.inWs(db, w.id, false, d => R.updateTicket(d, first.code, { bg: 'anillos' }))).toThrow(/no está disponible/);
    R.inWs(db, w.id, false, d => R.updateTicket(d, first.code, { bg: 'agua' }));
    // removing the default falls back to the first one left; all = no restriction
    R.updateWorkspace(db, w.id, { bgs: ['topo'] });
    expect(R.bgOf(w)).toBe('topo');
    R.updateWorkspace(db, w.id, { bgs: [...R.bgsOf(R.findWs(db, R.WS_MAIN))] });
    expect(w.bgs).toBeNull();
    expect(() => R.updateWorkspace(db, w.id, { bgs: [] })).toThrow(/al menos un fondo/);
    expect(() => R.updateWorkspace(db, w.id, { bgs: ['topo'], bg: 'ondas' })).toThrow(/entre los elegidos/);
    expect(() => R.createWorkspace(db, { name: 'B', bgs: ['nada'] }, rand, now)).toThrow(/al menos un fondo/);
  });
  it('own identity: only reaches the workspace Abzu Studio gives it to, never through all', () => {
    const { db, w, ev, p } = two();
    const issue = (bg?: string) => R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 1, bg }, rand, now))[0];
    expect(R.bgsOf(w)).not.toContain('ejemplo');
    expect(() => issue('ejemplo')).toThrow(/no está disponible/);
    expect(() => R.updateWorkspace(db, w.id, { bg: 'ejemplo' })).toThrow(/entre los elegidos/);
    R.updateWorkspace(db, w.id, { bgs: [...R.bgsOf(w), 'ejemplo'], bg: 'ejemplo' });
    expect(issue().bg).toBe('ejemplo');
    expect(R.bgsOf(R.findWs(db, R.WS_MAIN))).not.toContain('ejemplo');
    expect(R.bgsOf(R.findWs(db, R.WS_MAIN))).not.toContain('muestra');
    // back to the ones for everyone: null again, and the default leaves with the identity
    R.updateWorkspace(db, w.id, { bgs: R.bgsOf(w).filter(b => b !== 'ejemplo') });
    expect(w.bgs).toBeNull();
    expect(R.bgOf(w)).toBe('agua');
  });
  it('page background: Abzu Studio sets it per workspace and its people and links see it', () => {
    const { db, w, ev, p } = two();
    const t = R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 1 }, rand, now))[0];
    expect(R.personView(db, p.id).theme).toBeNull();
    expect(() => R.updateWorkspace(db, w.id, { theme: 'nope' })).toThrow();
    R.updateWorkspace(db, w.id, { theme: 'umbral' });
    expect(R.personView(db, p.id).theme).toBe('umbral');
    expect(() => R.updateWorkspace(db, w.id, { theme: 'tablero' })).toThrow(); // the default is stored as null
    R.updateWorkspace(db, w.id, { theme: 'ejemplo' });
    expect(R.personView(db, p.id).theme).toBe('ejemplo');
    t.shareToken = 'S'.repeat(20);
    expect(R.shareView(db, t.shareToken).theme).toBe('ejemplo');
    expect(R.themeOf(db, R.WS_MAIN)).toBeNull();
    R.updateWorkspace(db, w.id, { theme: null });
    expect(R.personView(db, p.id).theme).toBeNull();
  });
  it('live scene: every ticket carries it, the workspace gives the default and it can change later', () => {
    const { db, w, ev, p } = two();
    const issue = (live?: unknown) => R.inWs(db, w.id, false, d => R.issueTickets(d, { personId: p.id, eventId: ev.id, receipt: 'R1', count: 1, bg: 'boricua', live }, rand, now))[0];
    expect(R.liveOf(w)).toBe(true);
    expect(issue().live).toBe(true);
    expect(issue(false).live).toBe(false);
    R.updateWorkspace(db, w.id, { live: false });
    expect(issue().live).toBe(false);
    expect(issue(true).live).toBe(true);
    expect(() => issue('sí')).toThrow(/sí o no/);
    const t = R.wsPart(db, w.id, false).tickets[0];
    R.inWs(db, w.id, false, d => R.updateTicket(d, t.code, { live: false }));
    expect(R.personView(db, p.id).tickets.find(x => x.code === t.code)?.live).toBe(false);
    // older tickets (without the field) show as live
    delete t.live;
    expect(R.personView(db, p.id).tickets.find(x => x.code === t.code)?.live).toBe(true);
    R.updateWorkspace(db, w.id, { live: null });
    expect(R.liveOf(w)).toBe(true);
  });
});

describe('message templates', () => {
  it('Bâb gives one per kind until the workspace saves its own, and there is always a default', () => {
    const db = emptyDb();
    expect(R.defaultTemplate(db, R.WS_MAIN, 'link').id).toBe('base-link');
    const a = R.createTemplate(db, { kind: 'link', name: 'Formal', body: 'Estimado {nombre}: {enlace}' }, rand, now);
    expect(a.isDefault).toBe(true);
    const b = R.createTemplate(db, { kind: 'link', name: 'Corta', body: '{enlace}', isDefault: true }, rand, now);
    expect(db.templates!.filter(t => t.isDefault).map(t => t.id)).toEqual([b.id]);
    R.deleteTemplate(db, b.id);
    expect(R.defaultTemplate(db, R.WS_MAIN, 'link').id).toBe(a.id);
  });
  it('the message needs its gap', () => {
    const db = emptyDb();
    expect(() => R.createTemplate(db, { kind: 'link', name: 'x', body: 'Hola' }, rand, now)).toThrow(/\{enlace\}/);
    expect(() => R.createTemplate(db, { kind: 'pin', name: 'x', body: 'Hola' }, rand, now)).toThrow(/\{pin\}/);
    expect(() => R.createTemplate(db, { kind: 'nada', name: 'x', body: '{enlace}' }, rand, now)).toThrow(/no existe/);
  });
});

describe('sharing and passing', () => {
  it('sharing gives a link that shows only that ticket and can be revoked', () => {
    const { db, pid, evId } = setup();
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R1', count: 1 }, rand, now);
    const tok = R.shareTicket(db, pid, t.code, true, rand).shareToken!;
    expect(R.shareView(db, tok)).toMatchObject({ from: 'Lucía', ticket: { code: t.code } });
    R.shareTicket(db, pid, t.code, false, rand);
    expect(() => R.shareView(db, tok)).toThrow(/no es válido/);
  });
  it('passing: the link does not show the code, works once and the ticket changes hands', () => {
    const { db, pid, evId } = setup();
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R1', count: 1 }, rand, now);
    const tok = R.passTicket(db, pid, t.code, true, rand).passToken!;
    expect(JSON.stringify(R.passView(db, tok))).not.toContain(t.code);
    expect(() => R.claimPass(db, tok, { name: 'Lucía Mora', pin: '4826' }, undefined, rand, hash, now)).toThrow(/apellido/);
    expect(() => R.claimPass(db, tok, { name: 'Pablo', pin: '1111' }, undefined, rand, hash, now)).toThrow(/fácil/);
    expect(() => R.claimPass(db, tok, {}, pid, rand, hash, now)).toThrow(/ya es tuyo/);
    const r = R.claimPass(db, tok, { name: 'Pablo Gil', pin: '4826' }, undefined, rand, hash, now);
    expect(t.personId).toBe(r.person.id);
    expect(R.checkPin(db, r.person.token, '4826', hash, now, equal).id).toBe(r.person.id);
    expect(() => R.claimPass(db, tok, { name: 'Otra Persona', pin: '4826' }, undefined, rand, hash, now)).toThrow(/ya se usó/);
  });
  it('can be added to the account already open', () => {
    const { db, pid, evId } = setup();
    const { person } = R.createPerson(db, { name: 'Pablo Gil' }, rand, hash, now);
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R1', count: 1 }, rand, now);
    const tok = R.passTicket(db, pid, t.code, true, rand).passToken!;
    expect(R.passView(db, tok, person.id).me).toBe('Pablo Gil');
    R.claimPass(db, tok, {}, person.id, rand, hash, now);
    expect(R.personView(db, person.id).tickets.map(x => x.code)).toEqual([t.code]);
  });
  it('a redeemed or voided ticket cannot be shared or passed', () => {
    const { db, pid, evId } = setup();
    const [t] = R.issueTickets(db, { personId: pid, eventId: evId, receipt: 'R1', count: 1 }, rand, now);
    const tok = R.passTicket(db, pid, t.code, true, rand).passToken!;
    R.redeem(db, t.code, now);
    expect(() => R.shareTicket(db, pid, t.code, true, rand)).toThrow(/canjeado/);
    expect(() => R.claimPass(db, tok, { name: 'Pablo Gil', pin: '4826' }, undefined, rand, hash, now)).toThrow(/canjeado/);
  });
});
