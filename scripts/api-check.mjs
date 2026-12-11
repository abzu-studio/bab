// API contract check: runs the same flow against any EMPTY Bâb server (local Node or PHP + MySQL).
// Usage: node scripts/api-check.mjs http://127.0.0.1:8790 <setup code>   (creates data: never point it at production)
const [base, code] = process.argv.slice(2);
const fails = []; let n = 0;
const ok = (c, m) => { n++; if (!c) fails.push(m); };
function client(ws) {
  const jar = {};
  const call = async (path, method = 'GET', body) => {
    const r = await fetch(base + path, { method, headers: { ...(ws ? { 'X-Bab-Ws': ws } : {}), ...(method !== 'GET' ? { 'X-Bab': '1', 'Content-Type': 'application/json' } : {}), cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const [k, v] = kv.split('='); if (v) jar[k] = v; else delete jar[k]; }
    const j = await r.json().catch(() => ({}));
    return { s: r.status, j, h: r.headers };
  };
  call.cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  return call;
}
const A = client(), P = client(), D = client(), X = client();
let r = await X('/api/health'); ok(r.s === 200 && JSON.stringify(r.j) === '{"ok":true}', 'health ' + JSON.stringify(r.j));
r = await A('/api/admin/session'); ok(r.s === 200 && r.j.setup === true && r.j.me === null, 'session setup');
r = await X('/api/admin/events', 'POST', { name: 'x' }); ok(r.s === 401 && r.j.error === 'admin', 'no session 401');
r = await fetch(base + '/api/admin/login', { method: 'POST', body: '{}' }); ok(r.status === 403, 'csrf');
{ r = await A('/api/admin/setup', 'POST', { code: 'NOPE', user: 'admin', password: 'abcdefghijk' }); ok(r.s === 403 && r.j.error === 'setup_code', 'setup wrong code ' + JSON.stringify(r)); }
r = await A('/api/admin/setup', 'POST', { code, user: 'admin', name: 'Admin', password: 'short' }); ok(r.s === 400 && r.j.error === 'password_short', 'short pw');
r = await A('/api/admin/setup', 'POST', { code, user: 'Admin', name: 'Admin', password: 'bab-demo-2026' }); ok(r.s === 200 && r.j.me.role === 'admin' && r.j.me.user === 'admin', 'setup ' + JSON.stringify(r));
r = await X('/api/admin/setup', 'POST', { code, user: 'z', password: 'bab-demo-2026' }); ok(r.s === 403 || r.s === 409, 'setup twice ' + r.s);
r = await A('/api/admin/session'); ok(r.j.setup === false && r.j.me.user === 'admin', 'session me');
r = await A('/api/admin/events', 'POST', { name: '  Cena   de gala ', date: '2026-12-14', time: '20:30' }); ok(r.s === 200 && r.j.result.name === 'Cena de gala' && /Z$/.test(r.j.result.createdAt), 'event ' + JSON.stringify(r.j));
const ev = r.j.result.id;
r = await A('/api/admin/events', 'POST', { name: 'Bad', date: '2026-02-30', time: '20:30' }); ok(r.j.error === 'event_date', 'bad date');
r = await A('/api/admin/events', 'POST', { name: 'Bad', date: '2026-02-03', time: '24:00' }); ok(r.j.error === 'event_time', 'bad time');
r = await A('/api/admin/events', 'POST', { name: 'Taller', date: '2026-11-21', time: '10:00' }); const ev2 = r.j.result.id;
r = await A(`/api/admin/events/${ev2}`, 'PATCH', { name: 'Taller de cerámica' }); ok(r.j.result.name === 'Taller de cerámica' && r.j.result.date === '2026-11-21', 'patch event');
r = await A('/api/admin/people', 'POST', { name: 'Lucía Mora' }); ok(r.s === 200 && /^\d{4}$/.test(r.j.result.pin) && r.j.result.token.length === 32, 'person');
const lu = r.j.result;
r = await A('/api/admin/people', 'POST', { name: 'lucía mora' }); ok(r.s === 409 && r.j.error === 'person_exists', 'dup person');
r = await A('/api/admin/issue', 'POST', { personId: lu.id, eventId: ev, receipt: 'R-1', count: 3, bg: 'boricua' }); ok(r.s === 200 && r.j.result.length === 3 && r.j.result[2].serial === 3 && /^BB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(r.j.result[0].code), 'issue');
const tks = r.j.result;
r = await A('/api/admin/issue', 'POST', { personId: lu.id, eventId: ev2, receipt: 'R-2', count: 1, bg: 'nope' }); ok(r.j.result[0].bg === 'agua' && r.j.result[0].serial === 4, 'issue default bg');
const other = r.j.result[0];
r = await A('/api/admin/issue', 'POST', { personId: lu.id, eventId: ev, receipt: 'R-1', count: 51 }); ok(r.j.error === 'count', 'count');
r = await A(`/api/admin/events/${ev}`, 'DELETE'); ok(r.s === 409 && r.j.error === 'event_has_tickets', 'del event with tickets');
// person
r = await P(`/api/p/link/${lu.token}`); ok(r.j.first === 'Lucía' && r.j.signedIn === false, 'link');
r = await P('/api/p/link/nope/login', 'POST', { pin: '1111' }); ok(r.s === 404 && r.j.error === 'link_unknown', 'unknown link');
const wrong = lu.pin === '0000' ? '0001' : '0000';
for (let i = 0; i < 4; i++) { r = await P(`/api/p/link/${lu.token}/login`, 'POST', { pin: wrong }); ok(r.s === 401 && r.j.error === 'pin_wrong' && r.j.left === 4 - i, 'pin wrong ' + i + ' ' + JSON.stringify(r.j)); }
r = await P(`/api/p/link/${lu.token}/login`, 'POST', { pin: lu.pin }); ok(r.s === 200, 'pin ok');
r = await P(`/api/p/link/${lu.token}`); ok(r.j.signedIn === true, 'signedIn');
r = await P('/api/p/me'); ok(r.j.name === 'Lucía Mora' && r.j.tickets.length === 4 && r.j.tickets[0].event.name === 'Cena de gala' && !('personId' in r.j.tickets[0]), 'me ' + JSON.stringify(r.j).slice(0, 200));
const rev = r.j.rev;
r = await P(`/api/p/me?rev=${rev}`); ok(r.j.same === true, 'me same');
// door account
r = await A('/api/admin/accounts', 'POST', { user: 'puerta', name: 'Puerta', role: 'puerta' }); ok(r.s === 200 && /^[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(r.j.result.password), 'account');
const doorPw = r.j.result.password, doorId = r.j.result.id;
r = await D('/api/admin/login', 'POST', { user: 'puerta', password: 'wrong-pass' }); ok(r.s === 401 && r.j.error === 'login_wrong', 'login wrong');
r = await D('/api/admin/login', 'POST', { user: 'PUERTA', password: doorPw }); ok(r.s === 200 && r.j.me.role === 'puerta', 'door login');
r = await D('/api/admin/state'); const t0 = r.j.tickets[0];
ok(r.s === 200 && !('receipt' in t0) && !('bg' in t0) && !('issuedAt' in t0) && !('token' in r.j.people[0]) && r.j.accounts.length === 0 && !('createdAt' in r.j.events[0]), 'door view minimal ' + JSON.stringify(r.j).slice(0, 300));
r = await D('/api/admin/events', 'POST', { name: 'x', date: '2026-01-01', time: '10:00' }); ok(r.s === 403 && r.j.error === 'role', 'door cannot edit');
r = await D('/api/admin/accounts', 'POST', { user: 'x', role: 'admin' }); ok(r.s === 403, 'door no accounts');
r = await D(`/api/admin/tickets/${tks[0].code.toLowerCase()}/redeem`, 'POST'); ok(r.s === 200 && r.j.result.redeemedBy === 'Puerta' && /Z$/.test(r.j.result.redeemedAt) && !('receipt' in r.j.result), 'redeem ' + JSON.stringify(r.j));
r = await D(`/api/admin/tickets/${tks[0].code}/redeem`, 'POST'); ok(r.s === 409 && r.j.error === 'already_redeemed', 'redeem twice');
r = await D('/api/admin/tickets/BB-AAAA-AAAA/redeem', 'POST'); ok(r.s === 404 && r.j.error === 'ticket_missing', 'redeem missing');
r = await D('/api/admin/redeem-many', 'POST', { codes: [tks[0].code, tks[1].code, tks[2].code, 'BB-XXXX-XXXX'] }); ok(r.j.result.done.length === 2 && r.j.result.skipped.length === 2, 'redeem many ' + JSON.stringify(r.j));
r = await D('/api/admin/redeem-many', 'POST', { codes: [] }); ok(r.j.error === 'codes', 'redeem many empty');
r = await D(`/api/admin/tickets/${tks[1].code}/unredeem`, 'POST'); ok(r.s === 200 && r.j.result.redeemedAt === null, 'unredeem');
r = await P(`/api/p/me?rev=${rev}`); ok(!r.j.same && r.j.tickets.filter(t => t.redeemedAt).length === 2, 'person sees redeem');
// Apple Wallet: WALLET=1 when the server has a (test) Pass Type ID certificate, WALLET_CA the CA that signed it
{ const on = process.env.WALLET === '1';
  ok(r.j.wallet === on, 'me wallet flag ' + r.j.wallet);
  const raw = async (cl, path) => { const res = await fetch(base + path, { headers: { cookie: cl === P ? P.cookie() : '' } }); return { s: res.status, h: res.headers, b: new Uint8Array(await res.arrayBuffer()) }; };
  const unzip = b => { const v = new DataView(b.buffer), files = {}; let o = 0;
    while (v.getUint32(o, true) === 0x04034b50) { const sz = v.getUint32(o + 18, true), nl = v.getUint16(o + 26, true), xl = v.getUint16(o + 28, true);
      const name = new TextDecoder().decode(b.slice(o + 30, o + 30 + nl)); files[name] = b.slice(o + 30 + nl + xl, o + 30 + nl + xl + sz); o += 30 + nl + xl + sz; }
    return files; };
  let w = await raw(X, `/api/p/tickets/${tks[1].code}/wallet`); ok(w.s === 401, 'wallet needs the person ' + w.s);
  w = await raw(P, `/api/p/tickets/BB-AAAA-AAAA/wallet`); ok(w.s === 404, 'wallet unknown ticket ' + w.s);
  if (!on) { w = await P(`/api/p/tickets/${tks[1].code}/wallet`); ok(w.s === 404 && w.j.error === 'wallet_off', 'wallet off ' + JSON.stringify(w.j)); }
  else {
    const { createHash } = await import('node:crypto'), { execFileSync } = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os'), pt = await import('node:path');
    w = await raw(P, `/api/p/tickets/${tks[1].code.toLowerCase()}/wallet`);
    ok(w.s === 200 && w.h.get('content-type') === 'application/vnd.apple.pkpass', 'wallet pkpass ' + w.s + ' ' + w.h.get('content-type'));
    const f = unzip(w.b), pass = JSON.parse(new TextDecoder().decode(f['pass.json'] ?? new Uint8Array()) || '{}');
    ok(['pass.json', 'manifest.json', 'signature', 'icon.png', 'icon@2x.png', 'logo.png', 'strip@2x.png', 'es.lproj/pass.strings', 'en.lproj/pass.strings'].every(k => k in f), 'wallet files ' + Object.keys(f));
    ok(pass.serialNumber === tks[1].code && pass.eventTicket?.primaryFields[0].value === 'Cena de gala' && pass.relevantDate === '2026-12-14T20:30:00-04:00'
      && pass.expirationDate === '2026-12-15T06:00:00-04:00' && pass.barcodes[0].message === tks[1].code && !pass.voided && pass.organizationName === 'Abzu Studio'
      && pass.eventTicket.headerFields[0].value === '0002' && pass.eventTicket.auxiliaryFields[0].value === 'Lucía Mora', 'wallet pass ' + JSON.stringify(pass).slice(0, 300));
    const txt = new TextDecoder().decode(f['pass.json']); ok(!txt.includes(lu.token) && !txt.includes(lu.pin) && !txt.includes('R-1'), 'wallet carries no link, PIN or receipt');
    const man = JSON.parse(new TextDecoder().decode(f['manifest.json']));
    ok(Object.keys(f).filter(k => k !== 'manifest.json' && k !== 'signature').every(k => man[k] === createHash('sha1').update(f[k]).digest('hex')), 'wallet manifest');
    const dir = fs.mkdtempSync(pt.join(os.tmpdir(), 'wcheck-')); fs.writeFileSync(pt.join(dir, 'm'), f['manifest.json']); fs.writeFileSync(pt.join(dir, 's'), f['signature']);
    let good = false; try { execFileSync('openssl', ['cms', '-verify', '-binary', '-inform', 'DER', '-in', pt.join(dir, 's'), '-content', pt.join(dir, 'm'), '-CAfile', process.env.WALLET_CA, '-purpose', 'any', '-out', '/dev/null'], { stdio: 'pipe' }); good = true; } catch (e) { console.log(String(e.stderr)); }
    ok(good, 'wallet signature verifies');
    w = await raw(P, `/api/p/tickets/${tks[0].code}/wallet`); { const p0 = JSON.parse(new TextDecoder().decode(unzip(w.b)['pass.json'])); ok(p0.voided === true && p0.eventTicket.auxiliaryFields[1].value === 'REDEEMED', 'wallet redeemed pass is void'); }
  }
}
r = await A('/api/admin/state'); ok(r.j.tickets.find(t => t.code === tks[0].code).redeemedBy === 'Puerta' && !('redeemedBy' in r.j.tickets.find(t => t.code === tks[1].code)) && r.j.accounts.length === 2 && r.j.people[0].token === lu.token, 'admin view');
// a door that had no server sends what it let in, each with its own time; what another door got first comes back as taken
{ const at = new Date(Date.now() - 60000).toISOString();
  r = await D('/api/admin/redeem-sync', 'POST', { items: [{ code: tks[0].code, at }, { code: tks[1].code.toLowerCase(), at }, { code: 'BB-XXXX-XXXX', at }] });
  ok(r.s === 200 && r.j.result.map(x => x.r).join() === 'taken,done,missing' && r.j.result[0].redeemedBy === 'Puerta' && r.j.result[1].redeemedAt === at && r.j.result[1].redeemedBy === 'Puerta', 'redeem sync ' + JSON.stringify(r.j));
  r = await D('/api/admin/redeem-sync', 'POST', { items: [] }); ok(r.s === 400 && r.j.error === 'items', 'redeem sync empty');
  r = await X('/api/admin/redeem-sync', 'POST', { items: [{ code: tks[1].code }] }); ok(r.s === 401, 'redeem sync no session');
  r = await D(`/api/admin/tickets/${tks[1].code}/unredeem`, 'POST'); ok(r.s === 200, 'unredeem after sync'); }
r = await A(`/api/admin/tickets/${other.code}`, 'PATCH', { eventId: ev, bg: 'topo' }); ok(r.j.result.eventId === ev && r.j.result.bg === 'topo', 'patch ticket');
r = await A(`/api/admin/tickets/${other.code}`, 'PATCH', { bg: 'nope' }); ok(r.j.error === 'bg', 'patch bad bg');
r = await A(`/api/admin/tickets/${other.code}`, 'DELETE'); ok(r.s === 200, 'delete ticket');
r = await A('/api/admin/issue', 'POST', { personId: lu.id, eventId: ev, receipt: 'R-3', count: 1 }); ok(r.j.result[0].serial === 5, 'serial never reused');
// accounts rules
const me = (await A('/api/admin/session')).j.me;
r = await A(`/api/admin/accounts/${me.id}/reset`, 'POST'); ok(r.j.error === 'reset_self', 'reset self');
r = await A(`/api/admin/accounts/${me.id}`, 'PATCH', { role: 'editor' }); ok(r.j.error === 'last_admin' || r.j.error === 'self_role', 'last admin');
r = await A(`/api/admin/accounts/${me.id}`, 'DELETE'); ok(r.j.error === 'self_delete', 'self delete');
r = await A(`/api/admin/accounts/${doorId}/reset`, 'POST'); ok(r.s === 200 && r.j.result.password !== doorPw, 'reset door');
r = await D('/api/admin/state'); ok(r.s === 401, 'door session ended after reset ' + r.s);
r = await A(`/api/admin/accounts/${doorId}`, 'PATCH', { role: 'editor', name: 'Editora' }); ok(r.j.result.role === 'editor' && r.j.result.name === 'Editora', 'patch account');
r = await A('/api/admin/password', 'POST', { current: 'nope', next: 'bab-demo-2027' }); ok(r.j.error === 'password_wrong', 'pw wrong');
r = await A('/api/admin/password', 'POST', { current: 'bab-demo-2026', next: 'bab-demo-2027' }); ok(r.s === 200, 'pw change');
r = await A('/api/admin/state'); ok(r.s === 200, 'still in after own pw change');
// person link reset ends person session
r = await A(`/api/admin/people/${lu.id}/reset`, 'POST', { link: true }); ok(r.j.result.token !== lu.token, 'new link');
r = await P('/api/p/me'); ok(r.s === 401 && r.j.error === 'session', 'person session ended');
r = await P(`/api/p/link/${lu.token}`); ok(r.s === 404, 'old link dead');
// lock after 5 misses
const nl = (await A('/api/admin/state')).j.people[0].token; const np = (await A(`/api/admin/people/${lu.id}/reset`, 'POST', { link: false })).j.result.pin;
const w2 = np === '0000' ? '0001' : '0000';
for (let i = 0; i < 5; i++) r = await P(`/api/p/link/${nl}/login`, 'POST', { pin: w2 });
r = await P(`/api/p/link/${nl}/login`, 'POST', { pin: np }); ok(r.s === 429 && r.j.error === 'locked', 'locked after 5');
r = await A('/api/admin/state'); ok(r.j.people[0].locked === true, 'admin sees locked');
// ── hardening: event place/capacity, void, door pairing, sync by Nº, log, export ──
{ r = await A('/api/admin/events', 'POST', { name: 'Fiesta', date: '2026-12-15', time: '23:00', place: ' Casa  Abzu ', capacity: 2, allowOther: true });
  ok(r.s === 200 && r.j.result.place === 'Casa Abzu' && r.j.result.capacity === 2 && r.j.result.allowOther === true, 'event extras ' + JSON.stringify(r.j));
  const ev3 = r.j.result.id;
  r = await A('/api/admin/events', 'POST', { name: 'Mal', date: '2026-12-15', time: '23:00', capacity: -5 }); ok(r.s === 400 && r.j.error === 'capacity', 'bad capacity ' + JSON.stringify(r.j));
  r = await A(`/api/admin/events/${ev3}`, 'PATCH', { capacity: null, allowOther: false }); ok(r.j.result.capacity === null && r.j.result.allowOther === false && r.j.result.place === 'Casa Abzu', 'patch extras ' + JSON.stringify(r.j));
  r = await A('/api/admin/issue', 'POST', { personId: lu.id, eventId: ev3, receipt: 'R-9', count: 3 }); const vt = r.j.result;
  r = await A(`/api/admin/tickets/${vt[0].code}/void`, 'POST', { on: true }); ok(r.s === 200 && /Z$/.test(r.j.result.voidedAt), 'void ' + JSON.stringify(r.j));
  r = await A('/api/admin/accounts', 'POST', { user: 'puerta2', name: 'Puerta dos', role: 'puerta' }); const p2 = r.j.result;
  r = await A('/api/admin/pair', 'POST', { accountId: me.id, label: 'Norte' }); ok(r.s === 400 && r.j.error === 'pair_role', 'pair needs door account ' + JSON.stringify(r.j));
  r = await A('/api/admin/pair', 'POST', { accountId: p2.id, label: '  ' }); ok(r.s === 400 && r.j.error === 'pair_label', 'pair needs label ' + JSON.stringify(r.j));
  r = await A('/api/admin/pair', 'POST', { accountId: p2.id, label: 'Puerta  norte' }); ok(r.s === 200 && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(r.j.result.code) && r.j.result.label === 'Puerta norte', 'pair ' + JSON.stringify(r.j));
  const pc = r.j.result.code;
  const Q = client(), Q2 = client();
  r = await Q('/api/admin/pair/use', 'POST', { code: 'ZZZZ-ZZZZ' }); ok(r.s === 403 && r.j.error === 'pair_code', 'pair wrong code');
  r = await Q('/api/admin/pair/use', 'POST', { code: pc.toLowerCase().replace('-', '') }); ok(r.s === 200 && r.j.me.role === 'puerta' && r.j.me.door === 'Puerta norte', 'pair use ' + JSON.stringify(r.j));
  r = await Q2('/api/admin/pair/use', 'POST', { code: pc }); ok(r.s === 403 && r.j.error === 'pair_code', 'pair code one use');
  r = await Q('/api/admin/session'); ok(r.j.me?.door === 'Puerta norte', 'pair session label ' + JSON.stringify(r.j));
  r = await Q('/api/admin/state'); ok(r.s === 200 && r.j.tickets.find(t => t.code === vt[0].code)?.voidedAt && r.j.events.find(e => e.id === ev3)?.allowOther === false && !('place' in r.j.events[0]) && !('devices' in r.j && r.j.devices.length), 'door state with void ' + JSON.stringify(r.j).slice(0, 200));
  r = await Q(`/api/admin/tickets/${vt[0].code}/redeem`, 'POST'); ok(r.s === 409 && r.j.error === 'voided', 'redeem void ' + JSON.stringify(r.j));
  r = await Q(`/api/admin/tickets/${vt[1].code}/redeem`, 'POST'); ok(r.s === 200 && r.j.result.redeemedBy === 'Puerta norte', 'redeemedBy door label ' + JSON.stringify(r.j));
  r = await A(`/api/admin/tickets/${vt[1].code}/void`, 'POST', { on: true }); ok(r.s === 409 && r.j.error === 'void_used', 'void used');
  r = await Q('/api/admin/redeem-many', 'POST', { codes: [vt[0].code] }); ok(r.j.result.done.length === 0 && r.j.result.skipped.length === 1, 'many skips void ' + JSON.stringify(r.j));
  const at = new Date(Date.now() - 120000).toISOString();
  r = await Q('/api/admin/redeem-sync', 'POST', { items: [{ serial: vt[2].serial, at }, { serial: vt[0].serial, at }, { serial: 99999, at }] });
  ok(r.s === 200 && r.j.result.map(x => x.r).join() === 'done,void,missing' && r.j.result[0].redeemedAt === at && r.j.result[0].redeemedBy === 'Puerta norte' && r.j.result[0].serial === vt[2].serial, 'sync by Nº ' + JSON.stringify(r.j));
  r = await Q('/api/admin/log'); ok(r.s === 403, 'door no log');
  r = await A('/api/admin/state'); const dv = (r.j.devices || []).find(d => d.label === 'Puerta norte');
  ok(dv && dv.account === 'Puerta dos' && /Z$/.test(dv.expiresAt) && r.j.exportedAt === null, 'devices ' + JSON.stringify(r.j.devices) + ' ' + r.j.exportedAt);
  r = await A(`/api/admin/devices/${dv?.id}`, 'DELETE'); ok(r.s === 200, 'close device');
  r = await Q('/api/admin/state'); ok(r.s === 401, 'closed device is out ' + r.s);
  r = await A(`/api/admin/tickets/${vt[0].code}/void`, 'POST', { on: false }); ok(r.s === 200 && !r.j.result.voidedAt, 'unvoid');
  r = await A('/api/admin/log'); const acts = (r.j.log || []).map(x => x.action);
  ok(r.s === 200 && ['void', 'unvoid', 'pair', 'device_out', 'event_new', 'event_edit', 'issue', 'clash', 'account_new'].every(a => acts.includes(a)) && r.j.log[0].action === 'unvoid' && r.j.log[0].who === 'Admin', 'log ' + JSON.stringify(r.j.log?.slice(0, 3)) + ' ' + acts.join());
  r = await A('/api/admin/export'); ok(r.s === 200 && /attachment/.test(r.h.get('content-disposition') || ''), 'export ' + r.s + ' ' + r.h.get('content-disposition'));
  r = await A('/api/admin/state'); ok(/Z$/.test(r.j.exportedAt || ''), 'exportedAt ' + r.j.exportedAt);
  r = await D('/api/admin/export'); ok(r.s === 401 || r.s === 403, 'export needs admin'); }
// ── workspaces, limits, templates, share and pass ──
{ r = await A('/api/admin/state'); ok(r.j.me.super === true && r.j.ws.id === 'abzu' && r.j.ws.open === true && r.j.workspaces?.[0]?.name === 'Abzu Studio' && r.j.workspaces[0].events >= 3 && r.j.templates.length === 4 && r.j.accounts.find(a => a.user === 'admin')?.super === true, 'super state ' + JSON.stringify({ me: r.j.me, ws: r.j.ws, w: r.j.workspaces, t: r.j.templates?.length }));
  r = await A('/api/admin/workspaces', 'POST', { name: 'Cliente A', maxEvents: 1, maxTickets: 2, admin: { user: 'puerta', name: 'X' } }); ok(r.s === 409 && r.j.error === 'user_exists', 'ws admin user taken ' + JSON.stringify(r.j));
  r = await A('/api/admin/workspaces', 'POST', { name: 'Cliente A', maxEvents: 1, maxTickets: 2, until: '2026-02-30' }); ok(r.s === 400 && r.j.error === 'ws_until', 'ws bad until');
  r = await A('/api/admin/workspaces', 'POST', { name: '  Cliente   A ', maxEvents: 1, maxTickets: 2, admin: { user: 'Ana', name: 'Ana Ruiz' } });
  ok(r.s === 200 && r.j.result.ws.name === 'Cliente A' && r.j.result.ws.maxTickets === 2 && /^[A-Z0-9]{6}-[A-Z0-9]{6}-[A-Z0-9]{6}$/.test(r.j.result.admin?.password) && r.j.result.admin.role === 'admin', 'ws new ' + JSON.stringify(r.j));
  const wa = r.j.result.ws.id, anaPw = r.j.result.admin.password;
  r = await A('/api/admin/workspaces', 'POST', { name: 'cliente a' }); ok(r.s === 409 && r.j.error === 'ws_exists', 'ws dup name');
  const C = client('abzu');
  r = await C('/api/admin/login', 'POST', { user: 'ana', password: anaPw }); ok(r.s === 200 && r.j.me.super === false, 'client login ' + JSON.stringify(r.j));
  r = await C('/api/admin/state'); ok(r.j.ws.name === 'Cliente A' && r.j.events.length === 0 && r.j.tickets.length === 0 && !('workspaces' in r.j) && !('exportedAt' in r.j) && r.j.accounts.map(a => a.user).join() === 'ana', 'client sees only its workspace (header ignored) ' + JSON.stringify(r.j).slice(0, 300));
  r = await C('/api/admin/workspaces', 'POST', { name: 'Otro' }); ok(r.s === 403, 'client cannot make workspaces');
  r = await C(`/api/admin/workspaces/${wa}`, 'PATCH', { maxTickets: 99 }); ok(r.s === 403, 'client cannot lift its limits');
  r = await C('/api/admin/accounts', 'POST', { user: 'super2', role: 'admin', super: true }); ok(r.s === 403, 'client cannot make super accounts');
  r = await C('/api/admin/accounts', 'POST', { user: 'admin', role: 'editor' }); ok(r.s === 409 && r.j.error === 'user_exists', 'users unique across workspaces');
  r = await C(`/api/admin/events/${ev}`, 'PATCH', { name: 'Hack' }); ok(r.s === 404, 'client cannot touch Abzu events ' + r.s);
  r = await C(`/api/admin/tickets/${tks[1].code}/redeem`, 'POST'); ok(r.s === 404, 'client cannot redeem Abzu tickets ' + r.s);
  r = await C(`/api/admin/accounts/${me.id}`, 'DELETE'); ok(r.s === 404, 'client cannot touch Abzu accounts ' + r.s);
  r = await C('/api/admin/events', 'POST', { name: 'Gala A', date: '2026-12-20', time: '21:00' }); ok(r.s === 200, 'client event');
  const eva = r.j.result.id;
  r = await C('/api/admin/events', 'POST', { name: 'Otra', date: '2026-12-21', time: '21:00' }); ok(r.s === 403 && r.j.error === 'ws_events', 'max events ' + JSON.stringify(r.j));
  r = await C('/api/admin/people', 'POST', { name: 'Lucía Mora' }); ok(r.s === 200, 'same name in another workspace');
  const la = r.j.result;
  r = await C('/api/admin/issue', 'POST', { personId: lu.id, eventId: eva, receipt: 'A-1', count: 1 }); ok(r.s === 400 && r.j.error === 'person_missing', 'client cannot use Abzu people');
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-1', count: 3 }); ok(r.s === 403 && r.j.error === 'ws_tickets', 'max tickets ' + JSON.stringify(r.j));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-1', count: 2 }); ok(r.s === 200 && r.j.result.map(t => t.serial).join() === '1,2', 'own Nº per workspace ' + JSON.stringify(r.j));
  const ta = r.j.result;
  const AW = client(wa); r = await AW('/api/admin/login', 'POST', { user: 'admin', password: 'bab-demo-2027' }); ok(r.s === 200, 'super login again ' + JSON.stringify(r.j));
  r = await AW('/api/admin/state'); ok(r.j.ws?.id === wa && r.j.events.length === 1 && r.j.accounts.some(a => a.user === 'ana') && r.j.accounts.some(a => a.user === 'admin'), 'super picks a workspace ' + JSON.stringify(r.j).slice(0, 200));
  r = await AW('/api/admin/events', 'POST', { name: 'Extra', date: '2026-12-22', time: '21:00' }); ok(r.s === 200, 'super goes past limits ' + JSON.stringify(r.j));
  if (r.j.result) { r = await AW(`/api/admin/events/${r.j.result.id}`, 'DELETE'); ok(r.s === 200, 'super deletes in workspace'); }
  // templates
  r = await C('/api/admin/templates', 'POST', { kind: 'link', name: 'Formal', body: 'Hola {nombre}' }); ok(r.s === 400 && r.j.error === 'tpl_slot', 'tpl slot');
  r = await C('/api/admin/templates', 'POST', { kind: 'nope', name: 'x', body: '{enlace}' }); ok(r.s === 400 && r.j.error === 'tpl_kind', 'tpl kind');
  r = await C('/api/admin/templates', 'POST', { kind: 'link', name: 'Formal', body: 'Estimado {nombre}:\r\n{enlace}' }); ok(r.s === 200 && r.j.result.isDefault === true && r.j.result.body === 'Estimado {nombre}:\n{enlace}', 'tpl new ' + JSON.stringify(r.j));
  const tp1 = r.j.result.id;
  r = await C('/api/admin/templates', 'POST', { kind: 'link', name: 'Corta', body: '{enlace}', isDefault: true }); const tp2 = r.j.result.id;
  r = await C('/api/admin/templates', 'POST', { kind: 'share', name: 'Compartir', body: '{de} → {evento}: {enlace}' }); ok(r.s === 200, 'tpl share');
  r = await C('/api/admin/state'); const ts = r.j.templates;
  ok(ts.length === 5 && ts.filter(t => t.kind === 'link' && t.isDefault).map(t => t.id).join() === tp2 && ts.some(t => t.id === 'base-pin') && !ts.some(t => t.id === 'base-share'), 'tpl state ' + JSON.stringify(ts));
  r = await C(`/api/admin/templates/${tp2}`, 'DELETE'); r = await C('/api/admin/state'); ok(r.j.templates.find(t => t.id === tp1)?.isDefault === true, 'tpl default moves on delete');
  r = await A(`/api/admin/templates/${tp1}`, 'PATCH', { name: 'x' }); ok(r.s === 404, 'tpl scoped');
  r = await A('/api/admin/state'); ok(r.j.templates.every(t => t.id.startsWith('base-')), 'abzu keeps base templates');
  // share and pass
  const PA = client(), N = client(), N2 = client();
  r = await PA(`/api/p/link/${la.token}/login`, 'POST', { pin: la.pin }); ok(r.s === 200, 'client person login');
  r = await PA('/api/p/me'); ok(r.j.tickets.length === 2 && r.j.tickets[0].shareToken === null && r.j.msgs?.share === '{de} → {evento}: {enlace}' && /\{enlace\}/.test(r.j.msgs?.pass), 'person msgs ' + JSON.stringify(r.j.msgs));
  r = await P(`/api/p/tickets/${ta[0].code}/share`, 'POST', { on: true }); ok(r.s === 404 || r.s === 401, 'cannot share someone else\'s ticket ' + r.s);
  r = await PA(`/api/p/tickets/${ta[0].code}/share`, 'POST', { on: true }); ok(r.s === 200 && r.j.token.length === 32, 'share ' + JSON.stringify(r.j));
  const st = r.j.token;
  r = await PA(`/api/p/tickets/${ta[0].code}/share`, 'POST', { on: true }); ok(r.j.token === st, 'share keeps its link');
  r = await X(`/api/s/${st}`); ok(r.s === 200 && r.j.from === 'Lucía' && r.j.ticket.code === ta[0].code && r.j.ticket.event.name === 'Gala A' && !('receipt' in r.j.ticket), 'share view ' + JSON.stringify(r.j));
  r = await X(`/api/s/${st}?rev=${r.j.rev}`); ok(r.j.same === true, 'share view same');
  r = await PA(`/api/p/tickets/${ta[0].code}/share`, 'POST', { on: false }); r = await X(`/api/s/${st}`); ok(r.s === 404 && r.j.error === 'link_unknown', 'share off');
  r = await PA(`/api/p/tickets/${ta[1].code}/pass`, 'POST', { on: true }); const pt = r.j.token;
  r = await N(`/api/r/${pt}`); ok(r.s === 200 && r.j.from === 'Lucía' && r.j.serial === 2 && !JSON.stringify(r.j).includes(ta[1].code) && r.j.mine === false && r.j.me === null, 'pass view ' + JSON.stringify(r.j));
  r = await PA(`/api/r/${pt}`); ok(r.j.mine === true, 'pass view mine');
  r = await PA(`/api/r/${pt}/claim`, 'POST', { mine: true }); ok(r.s === 400 && r.j.error === 'pass_self', 'pass self');
  r = await N(`/api/r/${pt}/claim`, 'POST', { name: 'Lucía Mora', pin: '4826' }); ok(r.s === 409 && r.j.error === 'person_exists', 'pass name taken');
  r = await N(`/api/r/${pt}/claim`, 'POST', { name: 'Pablo Gil', pin: '1111' }); ok(r.s === 400 && r.j.error === 'pin_easy', 'pass easy pin');
  r = await N(`/api/r/${pt}/claim`, 'POST', { name: 'Pablo Gil', pin: '48' }); ok(r.s === 400 && r.j.error === 'pin_format', 'pass pin format');
  r = await N(`/api/r/${pt}/claim`, 'POST', { name: 'Pablo Gil', pin: '4826' }); ok(r.s === 200 && r.j.name === 'Pablo Gil' && r.j.token.length === 32, 'pass claim ' + JSON.stringify(r.j));
  const pablo = r.j.token;
  r = await N('/api/p/me'); ok(r.j.name === 'Pablo Gil' && r.j.tickets.length === 1 && r.j.tickets[0].code === ta[1].code, 'claimed ticket is theirs ' + JSON.stringify(r.j).slice(0, 200));
  r = await PA('/api/p/me'); ok(r.j.tickets.length === 1, 'holder no longer has it');
  r = await N(`/api/p/tickets/${ta[0].code}/share`, 'POST', { on: true }); ok(r.s === 404, 'cannot share someone else\'s ticket (signed in) ' + r.s);
  r = await N2(`/api/r/${pt}/claim`, 'POST', { name: 'Otra Persona', pin: '4826' }); ok(r.s === 404 && r.j.error === 'link_unknown', 'pass one use');
  const N3 = client(); r = await N3(`/api/p/link/${pablo}/login`, 'POST', { pin: '4826' }); ok(r.s === 200, 'claimer PIN works on their link');
  r = await PA(`/api/p/tickets/${ta[0].code}/pass`, 'POST', { on: true }); const pt2 = r.j.token;
  r = await N(`/api/r/${pt2}`); ok(r.j.me === 'Pablo Gil', 'pass view knows the open account');
  r = await N(`/api/r/${pt2}/claim`, 'POST', { mine: true }); ok(r.s === 200 && r.j.name === 'Pablo Gil', 'pass into open account');
  r = await N('/api/p/me'); ok(r.j.tickets.length === 2, 'both tickets now Pablo\'s');
  r = await P(`/api/r/${pt2}`); ok(r.s === 404, 'used pass link gone');
  // a closed workspace: admins look, doors still let people in
  r = await C('/api/admin/accounts', 'POST', { user: 'puerta-a', name: 'Puerta A', role: 'puerta' }); const E = client(); await E('/api/admin/login', 'POST', { user: 'puerta-a', password: r.j.result.password });
  r = await E('/api/admin/state'); ok(r.j.ws?.name === 'Cliente A' && r.j.tickets.length === 2 && !('templates' in r.j), 'client door state ' + JSON.stringify(r.j).slice(0, 200));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { paused: true }); ok(r.s === 200 && r.j.result.paused === true, 'pause');
  r = await C('/api/admin/people', 'POST', { name: 'Nadie' }); ok(r.s === 403 && r.j.error === 'ws_closed' && /pausa/.test(r.j.message), 'paused = read only ' + JSON.stringify(r.j));
  r = await C('/api/admin/state'); ok(r.s === 200 && r.j.ws.open === false && r.j.ws.paused === true, 'paused state');
  r = await E(`/api/admin/tickets/${ta[1].code}/redeem`, 'POST'); ok(r.s === 200 && r.j.result.redeemedBy === 'Puerta A', 'door works while paused ' + JSON.stringify(r.j));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { paused: false, until: '2020-01-31' });
  r = await C(`/api/admin/tickets/${ta[0].code}/void`, 'POST', { on: true }); ok(r.s === 403 && r.j.error === 'ws_closed' && /2020-01-31/.test(r.j.message), 'past date = read only ' + JSON.stringify(r.j));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { until: null, maxEvents: null }); ok(r.j.result.until === null && r.j.result.maxEvents === null, 'renew');
  r = await C('/api/admin/events', 'POST', { name: 'Otra', date: '2026-12-21', time: '21:00' }); ok(r.s === 200, 'renewed workspace works again');
  r = await C('/api/admin/log'); const la2 = (r.j.log || []).map(x => x.action);
  ok(['share', 'share_off', 'pass', 'pass_take', 'tpl_new', 'event_new', 'issue'].every(a => la2.includes(a)) && !la2.includes('void'), 'client log ' + la2.join());
  r = await A('/api/admin/log'); ok(!(r.j.log || []).some(x => x.action === 'pass_take' || x.action === 'tpl_new'), 'abzu log stays its own');
  r = await C('/api/admin/export'); ok(r.s === 200 && r.j.workspace?.id === wa && r.j.tickets.length === 2 && !JSON.stringify(r.j).match(/pin_?[hH]ash|pass_?[hH]ash/) && !JSON.stringify(r.j).includes(tks[0].code), 'client export ' + JSON.stringify(r.j).slice(0, 200));
  r = await A(`/api/admin/workspaces/${wa}`, 'DELETE'); ok(r.s === 409 && r.j.error === 'ws_has_data', 'ws with data stays');
  r = await A('/api/admin/workspaces/abzu', 'DELETE'); ok(r.s === 400 && r.j.error === 'ws_main', 'abzu stays');
  r = await A('/api/admin/workspaces', 'POST', { name: 'Vacío', admin: { user: 'vacio' } }); const wv = r.j.result.ws.id;
  r = await A(`/api/admin/workspaces/${wv}`, 'DELETE'); ok(r.s === 200, 'delete empty ws');
  r = await A('/api/admin/state'); ok(!r.j.workspaces.some(w => w.id === wv) && r.j.workspaces.find(w => w.id === wa)?.tickets === 2 && r.j.workspaces.find(w => w.id === wa)?.accounts === 2, 'ws list ' + JSON.stringify(r.j.workspaces));
  // backgrounds each workspace may use
  r = await C('/api/admin/state'); ok(r.j.ws.bgs?.length === 10 && r.j.ws.bg === 'agua', 'all backgrounds by default ' + JSON.stringify(r.j.ws));
  r = await C(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo'] }); ok(r.s === 403, 'client cannot pick its backgrounds');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: [] }); ok(r.s === 400 && r.j.error === 'ws_bgs', 'at least one background');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'nope'] }); ok(r.s === 400 && r.j.error === 'ws_bgs', 'unknown background');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua'], bg: 'ondas' }); ok(r.s === 400 && r.j.error === 'ws_bg', 'default among chosen');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua'], bg: 'boricua', maxTickets: null }); ok(r.s === 200 && r.j.result.bgs?.join() === 'boricua,topo' && r.j.result.bg === 'boricua', 'pick backgrounds ' + JSON.stringify(r.j));
  r = await C('/api/admin/state'); ok(r.j.ws.bgs.join() === 'boricua,topo' && r.j.ws.bg === 'boricua', 'client sees its backgrounds ' + JSON.stringify(r.j.ws));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-2', count: 1 }); ok(r.s === 200 && r.j.result[0].bg === 'boricua', 'issue uses the default ' + JSON.stringify(r.j));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-3', count: 1, bg: 'ondas' }); ok(r.s === 400 && r.j.error === 'bg_off', 'background not allowed ' + JSON.stringify(r.j));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-3', count: 1, bg: 'topo' }); ok(r.s === 200 && r.j.result[0].bg === 'topo', 'allowed background');
  // a client's own identity: never through «all», only when Abzu Studio gives it, and the client cannot give it to itself
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-3b', count: 1, bg: 'ejemplo' }); ok(r.s === 400 && r.j.error === 'bg_off', 'own identity not given ' + JSON.stringify(r.j));
  r = await C(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua', 'ejemplo'] }); ok(r.s === 403, 'client cannot give itself an identity');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua', 'ejemplo'], bg: 'ejemplo' }); ok(r.s === 200 && r.j.result.bgs?.join() === 'boricua,topo,ejemplo' && r.j.result.bg === 'ejemplo', 'abzu gives the identity ' + JSON.stringify(r.j.result));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-3c', count: 1 }); ok(r.s === 200 && r.j.result[0].bg === 'ejemplo', 'issued with the identity');
  r = await A('/api/admin/state'); ok(!r.j.ws.bgs.includes('ejemplo'), 'abzu does not get it through all ' + JSON.stringify(r.j.ws.bgs));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua'], bg: 'boricua' }); ok(r.s === 200 && r.j.result.bg === 'boricua', 'identity taken back');
  // a client's own page background: only Abzu Studio sets it; its people and its admins see it, Abzu Studio's own workspace does not
  r = await C(`/api/admin/workspaces/${wa}`, 'PATCH', { theme: 'ejemplo' }); ok(r.s === 403, 'client cannot set its page background');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { theme: 'nope' }); ok(r.s === 400 && r.j.error === 'ws_theme', 'unknown page background');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { theme: 'papel' }); ok(r.s === 200 && r.j.result.theme === 'papel', 'abzu picks one of Bâb\'s page backgrounds ' + JSON.stringify(r.j.result));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { theme: 'ejemplo' }); ok(r.s === 200 && r.j.result.theme === 'ejemplo', 'abzu sets the page background ' + JSON.stringify(r.j.result));
  r = await C('/api/admin/state'); ok(r.j.ws.theme === 'ejemplo', 'client admin sees it ' + JSON.stringify(r.j.ws));
  r = await PA('/api/p/me'); ok(r.j.theme === 'ejemplo', 'its person sees it ' + JSON.stringify(r.j.theme));
  r = await A('/api/admin/state'); ok(!r.j.ws.theme && r.j.workspaces.find(w => w.id === wa)?.theme === 'ejemplo', 'abzu keeps its own ' + JSON.stringify(r.j.ws.theme));
  r = await P('/api/p/me'); ok(r.s !== 200 || !r.j.theme, 'other workspace person keeps Bâb\'s');
  // a second identity (MUESTRA): its ticket and its page background, given the same way and never through «all»
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'muestra'], bg: 'muestra', theme: 'muestra' }); ok(r.s === 200 && r.j.result.bgs?.join() === 'topo,muestra' && r.j.result.theme === 'muestra', 'abzu gives MUESTRA ' + JSON.stringify(r.j.result));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-3d', count: 1 }); ok(r.s === 200 && r.j.result[0].bg === 'muestra', 'issued with MUESTRA');
  r = await A('/api/admin/state'); ok(!r.j.ws.bgs.includes('muestra'), 'abzu does not get MUESTRA through all');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo', 'boricua'], bg: 'boricua', theme: 'ejemplo' }); ok(r.s === 200 && r.j.result.theme === 'ejemplo', 'back to the EJEMPLO page');
  // «Escena viva»: on unless the ticket or its workspace says no; changed later per ticket
  r = await C('/api/admin/state'); ok(r.j.ws.live === true, 'live scene on by default ' + JSON.stringify(r.j.ws));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-4', count: 1, bg: 'boricua' }); ok(r.s === 200 && r.j.result[0].live === true, 'issued live ' + JSON.stringify(r.j));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-5', count: 1, bg: 'boricua', live: false }); ok(r.s === 200 && r.j.result[0].live === false, 'issued still');
  const still = r.j.result?.[0]?.code;
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-6', count: 1, live: 'sí' }); ok(r.s === 400 && r.j.error === 'live', 'live is yes or no ' + JSON.stringify(r.j));
  r = await C(`/api/admin/tickets/${still}`, 'PATCH', { live: true }); ok(r.s === 200 && r.j.result.live === true, 'live changed later ' + JSON.stringify(r.j));
  r = await C('/api/admin/state'); ok(r.j.tickets.find(t => t.code === still)?.live === true, 'state carries live');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { live: false }); ok(r.s === 200 && r.j.result.live === false, 'workspace default still ' + JSON.stringify(r.j.result));
  r = await C('/api/admin/issue', 'POST', { personId: la.id, eventId: eva, receipt: 'A-7', count: 1, bg: 'boricua' }); ok(r.s === 200 && r.j.result[0].live === false, 'issue follows the workspace');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { live: null }); ok(r.s === 200 && r.j.result.live === true, 'workspace default back on');
  r = await C(`/api/admin/tickets/${ta[0].code}`, 'PATCH', { bg: 'agua' }); ok(r.s === 200 && r.j.result.bg === 'agua', 'issued ticket keeps its background ' + JSON.stringify(r.j));
  r = await C(`/api/admin/tickets/${ta[0].code}`, 'PATCH', { bg: 'anillos' }); ok(r.s === 400 && r.j.error === 'bg_off', 'cannot move to a background not allowed');
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: ['topo'] }); ok(r.s === 200 && r.j.result.bg === null, 'default leaves with its background');
  r = await C('/api/admin/state'); ok(r.j.ws.bgs.join() === 'topo' && r.j.ws.bg === 'topo', 'one background ' + JSON.stringify(r.j.ws));
  r = await A(`/api/admin/workspaces/${wa}`, 'PATCH', { bgs: null }); ok(r.s === 200 && r.j.result.bgs === null, 'all backgrounds again');
  r = await A('/api/admin/state'); ok(r.j.ws.bgs.length === 10 && r.j.workspaces.find(w => w.id === wa)?.bgs === null, 'abzu keeps all backgrounds');
  r = await A('/api/admin/workspaces', 'POST', { name: 'Fondos', bgs: ['anillos'], bg: 'anillos' }); ok(r.s === 200 && r.j.result.ws.bgs?.join() === 'anillos' && r.j.result.ws.bg === 'anillos', 'new workspace with backgrounds ' + JSON.stringify(r.j));
  if (r.j.result) await A(`/api/admin/workspaces/${r.j.result.ws.id}`, 'DELETE');
  r = await A('/api/admin/accounts', 'POST', { user: 'socio', name: 'Socio', role: 'editor', super: true }); ok(r.s === 200 && r.j.result.role === 'admin', 'super account ' + JSON.stringify(r.j));
  r = await AW('/api/admin/state'); ok(r.j.accounts?.some(a => a.user === 'socio' && a.super), 'super account listed in every workspace ' + r.s); }
r = await A('/api/admin/logout', 'POST'); r = await A('/api/admin/state'); ok(r.s === 401, 'logout');
r = await A('/api/admin/nope'); ok(r.s === 401, 'unknown admin route needs session');
console.log(`${n - fails.length}/${n} ok`); if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
