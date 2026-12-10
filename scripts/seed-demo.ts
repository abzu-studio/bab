// Fills ./demo-data with example events, people and tickets, and prints each person's link and PIN.
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as R from '../src/core/rules';
import { emptyDb } from '../src/core/types';

const rand: R.Rand = n => new Uint8Array(randomBytes(n));
const hash: R.HashPin = (pin, salt) => scryptSync(pin, salt, 32).toString('hex');
const now = new Date();
const db = emptyDb();
const gala = R.createEvent(db, { name: 'Cena de gala', date: '2026-12-14', time: '20:30', place: 'Casa Abzu, San Juan', capacity: 120 }, rand, now);
const fiesta = R.createEvent(db, { name: 'Fiesta Noche boricua', date: '2026-12-14', time: '23:00', place: 'Casa Abzu, San Juan', capacity: 300, allowOther: true }, rand, now);
const taller = R.createEvent(db, { name: 'Taller de cerámica', date: '2026-11-21', time: '10:00', place: 'Taller Abzu' }, rand, now);
const port = process.env.PORT || '8788';
const out: string[] = [];
const people = [['Lucía Mora', [[gala, 'R-0412', 1, 'ondas'], [fiesta, 'R-0412', 2, 'boricua'], [taller, 'R-0415', 1, 'guilloche']]],
  ['Andrés Pita', [[gala, 'R-0413', 1, 'topo'], [fiesta, 'R-0413', 1, 'boricua']]],
  ['Carmen Ruiz', [[taller, 'R-0414', 2, 'estrellas']]]] as const;
for (const [name, lots] of people) {
  const { person, pin } = R.createPerson(db, { name }, rand, hash, now);
  for (const [ev, receipt, count, bg] of lots) R.issueTickets(db, { personId: person.id, eventId: ev.id, receipt, count, bg }, rand, now);
  out.push(`${name.padEnd(12)} PIN ${pin}  http://localhost:${port}/t/${person.token}`);
}
for (const i of [3, 4, 6]) R.redeem(db, db.tickets[i].code, new Date(now.getTime() - (7 - i) * 60_000));
R.voidTicket(db, db.tickets[7].code, true, now);
const admin = R.setupFirstAdmin(db, { user: 'admin', name: 'Admin', password: 'bab-demo-2026' }, rand, hash, now);
const { password: doorPass } = R.createAccount(db, { user: 'puerta', name: 'Puerta', role: 'puerta' }, rand, hash, now);
out.unshift(`Admin accounts (demo only): admin / bab-demo-2026 (admin) · puerta / ${doorPass} (door)`);
// a client of Abzu Studio, with its own workspace, limits, admin, message and a ticket being passed on
R.workspaces(db);
const cli = R.createWorkspace(db, { name: 'Casa Aurora', until: '2026-12-31', maxEvents: 3, maxTickets: 200 }, rand, now);
const aurora = R.inWs(db, cli.id, false, d => {
  const ev = R.createEvent(d, { name: 'Boda Aurora & Leo', date: '2026-12-05', time: '18:00', place: 'Hacienda Aurora, Cayey', capacity: 150 }, rand, now);
  const { person, pin } = R.createPerson(d, { name: 'Marta Vidal' }, rand, hash, now);
  const tk = R.issueTickets(d, { personId: person.id, eventId: ev.id, receipt: 'AU-0001', count: 4, bg: 'anillos' }, rand, now);
  R.shareTicket(d, person.id, tk[1].code, true, rand);
  R.passTicket(d, person.id, tk[2].code, true, rand);
  R.createTemplate(d, { kind: 'link', name: 'Boda', body: '¡Hola, {nombre}! Aquí tienes tus tickets para la boda de Aurora & Leo: {enlace}\n{eventos}' }, rand, now);
  const acc = R.createAccount(d, { user: 'aurora', name: 'Aurora', role: 'admin' }, rand, hash, now);
  return { person, pin, acc, tk };
});
out.push(`Casa Aurora: aurora / ${aurora.acc.password} (workspace admin) · Marta Vidal PIN ${aurora.pin}  http://localhost:${port}/t/${aurora.person.token}`);
out.push(`  shared: http://localhost:${port}/s/${aurora.tk[1].shareToken} · to collect: http://localhost:${port}/r/${aurora.tk[2].passToken}`);
void admin;
db.rev = 1;
mkdirSync('demo-data', { recursive: true });
writeFileSync('demo-data/bab.json', JSON.stringify(db, null, 1));
console.log(`Sample data in ./demo-data\nAdmin: http://localhost:${port}/admin\n${out.join('\n')}`);
