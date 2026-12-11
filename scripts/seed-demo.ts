// Fills ./demo-data with a fictional evening (every venue, person and organizer is made up) and prints
// each person's link and PIN. Dates follow today's date, so tonight's event is always tonight.
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as R from '../src/core/rules';
import { emptyDb } from '../src/core/types';

const rand: R.Rand = n => new Uint8Array(randomBytes(n));
const hash: R.HashPin = (pin, salt) => scryptSync(pin, salt, 32).toString('hex');
const now = new Date();
const day = (d: number) => { const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const port = process.env.PORT || '8788';
const out: string[] = [];
const db = emptyDb();

const jazz = R.createEvent(db, { name: 'Jazz on the Pier', date: day(0), time: '20:30', place: 'Pier 9 Hall, Port Wren', capacity: 120 }, rand, now);
const market = R.createEvent(db, { name: 'Winter Lantern Market', date: day(6), time: '18:00', place: 'Old Mill Square, Port Wren', capacity: 400, allowOther: true }, rand, now);
const clay = R.createEvent(db, { name: 'Clay & Coffee Workshop', date: day(-9), time: '10:00', place: 'Studio Nine' }, rand, now);
// [name, [event, receipt, count, background]...]
const people = [
  ['Maya Lindqvist', [[jazz, 'R-1041', 2, 'agua'], [market, 'R-1042', 1, 'marquesina'], [market, 'R-1042', 1, 'lamina'], [clay, 'R-0987', 1, 'lamina']]],
  ['Theo Hart', [[jazz, 'R-1043', 1, 'marquesina'], [market, 'R-1043', 2, 'agua']]],
  ['Priya Raman', [[jazz, 'R-1044', 3, 'lamina']]],
  ['Jonah Reyes', [[jazz, 'R-1045', 1, 'agua'], [clay, 'R-0988', 1, 'guilloche']]],
  ['Ines Okafor', [[jazz, 'R-1046', 2, 'marquesina']]],
  ['Sam Whitaker', [[jazz, 'R-1047', 1, 'agua'], [market, 'R-1048', 1, 'lamina']]],
  ['Lena Brooks', [[jazz, 'R-1049', 2, 'lamina']]],
  ['Oscar Nyberg', [[clay, 'R-0989', 2, 'agua'], [market, 'R-1050', 1, 'marquesina']]],
] as const;
for (const [name, lots] of people) {
  const { person, pin } = R.createPerson(db, { name }, rand, hash, now);
  for (const [ev, receipt, count, bg] of lots) R.issueTickets(db, { personId: person.id, eventId: ev.id, receipt, count, bg }, rand, now);
  out.push(`${name.padEnd(15)} PIN ${pin}  http://localhost:${port}/t/${person.token}`);
}
// tonight's door so far: two doors letting people in, one voided ticket; last month's workshop is over
const doors = ['North door', 'South door'];
db.tickets.filter(t => t.eventId === jazz.id).slice(1, 9).forEach((t, i) => R.redeem(db, t.code, ago(42 - i * 5), doors[i % 2]));
db.tickets.filter(t => t.eventId === clay.id).slice(0, 4).forEach((t, i) => R.redeem(db, t.code, new Date(`${clay.date}T10:0${i}:00`), doors[0]));
R.voidTicket(db, db.tickets.filter(t => t.eventId === jazz.id).at(-1)!.code, true, now);

R.setupFirstAdmin(db, { user: 'admin', name: 'Admin', password: 'bab-demo-2026' }, rand, hash, now);
const { password: doorPass } = R.createAccount(db, { user: 'puerta', name: 'Door', role: 'puerta' }, rand, hash, now);
out.unshift(`Admin accounts (demo only): admin / bab-demo-2026 (admin) · puerta / ${doorPass} (door)`);

// an organizer with its own workspace, limits, admin, message template and a ticket being passed on
R.workspaces(db);
const ws = R.createWorkspace(db, { name: 'Lantern Theatre Co.', until: day(60), maxEvents: 5, maxTickets: 300 }, rand, now);
const lantern = R.inWs(db, ws.id, false, d => {
  const ev = R.createEvent(d, { name: 'A Midsummer Night (Preview)', date: day(3), time: '19:00', place: 'Lantern Theatre, Port Wren', capacity: 180 }, rand, now);
  const { person, pin } = R.createPerson(d, { name: 'Ada Quinlan' }, rand, hash, now);
  const tk = R.issueTickets(d, { personId: person.id, eventId: ev.id, receipt: 'LT-0001', count: 4, bg: 'marquesina' }, rand, now);
  R.shareTicket(d, person.id, tk[1].code, true, rand);
  R.passTicket(d, person.id, tk[2].code, true, rand);
  R.createTemplate(d, { kind: 'link', name: 'Preview night', body: 'Hi {name}! Your tickets for the preview: {link}\n{events}' }, rand, now);
  const acc = R.createAccount(d, { user: 'lantern', name: 'Box office', role: 'admin' }, rand, hash, now);
  return { person, pin, acc, tk };
});
out.push(`Lantern Theatre Co.: lantern / ${lantern.acc.password} (workspace admin) · Ada Quinlan PIN ${lantern.pin}  http://localhost:${port}/t/${lantern.person.token}`);
out.push(`  shared: http://localhost:${port}/s/${lantern.tk[1].shareToken} · to collect: http://localhost:${port}/r/${lantern.tk[2].passToken}`);
db.rev = 1;
mkdirSync('demo-data', { recursive: true });
writeFileSync('demo-data/bab.json', JSON.stringify(db, null, 1));
console.log(`Sample data in ./demo-data\nAdmin: http://localhost:${port}/admin\n${out.join('\n')}`);
