// Local server for Bâb: same API the production server will have, data in one JSON file.
// Local use only. The admin side uses accounts (admin / editor / puerta), like Adê.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, stat, mkdtemp, rm } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import * as R from '../core/rules';
import { walletLook, walletPass, walletStrings, zip, type WalletConf } from '../core/wallet';
import { emptyDb, TEMPLATE_KINDS, type Account, type Db } from '../core/types';
import { setIdentities } from '../core/identities';

const PORT = Number(process.env.PORT || 8787);
const DATA = resolve(process.env.BAB_DATA || 'data');
const DB_FILE = join(DATA, 'bab.json');
const DIST = resolve('dist');
// a client's own identities (core/identities.ts): each folder with an identity.json
const IDENTITIES = resolve(process.env.BAB_IDENTITIES || 'identities');
setIdentities(existsSync(IDENTITIES) ? readdirSync(IDENTITIES).filter(d => existsSync(join(IDENTITIES, d, 'identity.json')))
  .map(d => JSON.parse(readFileSync(join(IDENTITIES, d, 'identity.json'), 'utf8'))) : []);
const SETUP_CODE = (process.env.BAB_SETUP_CODE || '').trim().toUpperCase();
// Apple Wallet: the Pass Type ID certificate lives outside the repo (wallet.json, pass.pem, pass.key, wwdr.pem).
// Without it the button is not offered and the route answers 404 wallet_off.
const WALLET = resolve(process.env.BAB_WALLET || join(DATA, 'wallet'));
const walletConf = (): (WalletConf & { password?: string }) | null => {
  try {
    if (!['pass.pem', 'pass.key', 'wwdr.pem'].every(f => existsSync(join(WALLET, f)))) return null;
    const c = JSON.parse(readFileSync(join(WALLET, 'wallet.json'), 'utf8'));
    return typeof c.passTypeId === 'string' && typeof c.teamId === 'string' ? c : null;
  } catch { return null; }
};

const rand: R.Rand = n => new Uint8Array(randomBytes(n));
const hash: R.HashPin = (pin, salt) => scryptSync(pin, salt, 32).toString('hex');
const equal = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sha: R.Sha = s => createHash('sha256').update(s).digest('hex');

// ── storage: one file, atomic writes, one writer at a time ──
let db: Db = emptyDb();
async function load() {
  await mkdir(DATA, { recursive: true });
  if (existsSync(DB_FILE)) db = { ...emptyDb(), ...JSON.parse(await readFile(DB_FILE, 'utf8')) };
  R.workspaces(db); // a base from before workspaces: everything is Abzu Studio's
}
let queue: Promise<unknown> = Promise.resolve();
function mutate<T>(fn: (d: Db) => T): Promise<T> {
  const run = queue.then(async () => {
    const draft: Db = structuredClone(db);
    const out = fn(draft);
    draft.rev += 1;
    const tmp = `${DB_FILE}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(draft, null, 1));
    await rename(tmp, DB_FILE);
    db = draft;
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

// ── sessions (memory; people log in again after a restart) ──
// label: the name a door got with «Preparar puerta»; its redemptions carry it, and the admin can close it
type Session = { kind: 'admin'; accountId: string; stamp: string; label?: string } | { kind: 'person'; personId: string; token: string };
const sessions = new Map<string, Session & { exp: number }>();
const DAY = 86_400_000;
function newSession(s: Session, days: number) {
  const sid = randomBytes(24).toString('base64url');
  sessions.set(sid, { ...s, exp: Date.now() + days * DAY });
  return sid;
}
function cookies(req: IncomingMessage) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=').map(decodeURIComponent)).filter(p => p.length === 2)) as Record<string, string>;
}
function session(req: IncomingMessage, name: string) {
  const sid = cookies(req)[name];
  const s = sid && sessions.get(sid);
  if (!s || s.exp < Date.now()) return null;
  return s;
}
const setCookie = (res: ServerResponse, name: string, value: string, days: number, path: string) =>
  res.setHeader('Set-Cookie', `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${Math.round(days * 86400)}`);

// ── http helpers ──
function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) throw new R.BabError(413, 'too_big', 'Petición demasiado grande.'); }
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new R.BabError(400, 'json', 'Petición mal formada.'); }
}
function me(req: IncomingMessage): Account | null {
  const s = session(req, 'bab_admin');
  if (s?.kind !== 'admin') return null;
  const a = db.accounts.find(x => x.id === s.accountId);
  return a && a.stamp === s.stamp ? a : null;
}
const doorLabel = (req: IncomingMessage) => { const s = session(req, 'bab_admin'); return s?.kind === 'admin' ? s.label ?? '' : ''; };
const meView = (a: Account, label = '') => ({ id: a.id, user: a.user, name: a.name, role: a.role, super: R.isSuper(a), ...(label ? { door: label } : {}) });
const deviceId = (sid: string) => sha(sid).slice(0, 16);
/** The phones signed in as a door account: the admin sees them and can close any of them. */
const devices = (ws: string) => [...sessions.entries()].flatMap(([sid, s]) => {
  if (s.kind !== 'admin' || s.exp < Date.now()) return [];
  const a = db.accounts.find(x => x.id === s.accountId);
  return a?.role === 'puerta' && a.stamp === s.stamp && R.wsOfAccount(a, null, db) === ws ? [{ id: deviceId(sid), label: s.label ?? '', account: a.name || a.user, expiresAt: new Date(s.exp).toISOString() }] : [];
});
/** What every workspace holds, for Abzu Studio's list of clients. */
const wsUse = (w: ReturnType<typeof R.workspaces>[number], now: Date) => ({ ...w, bgs: w.bgs ?? null, bg: w.bg ?? null, live: R.liveOf(w), theme: w.theme ?? null, open: R.wsOpen(w, now),
  events: db.events.filter(e => (e.ws ?? R.WS_MAIN) === w.id).length, tickets: db.tickets.filter(t => (t.ws ?? R.WS_MAIN) === w.id).length,
  accounts: db.accounts.filter(a => !R.isSuper(a) && R.wsOfAccount(a, null, db) === w.id).length });
/** The templates a workspace can pick from: its own, and Bâb's for each kind it has none of. */
const templatesOf = (d: Db, ws: string) => [...(d.templates ?? []).filter(t => (t.ws ?? R.WS_MAIN) === ws).map(({ ws: _w, ...t }) => t),
  ...TEMPLATE_KINDS.filter(k => !(d.templates ?? []).some(t => (t.ws ?? R.WS_MAIN) === ws && t.kind === k)).map(k => R.defaultTemplate(d, ws, k))];

/** The pass's pictures (dist/wallet, from public/wallet), its languages, the manifest of SHA-1s and the detached
 *  CMS signature that Wallet checks against Apple's chain. */
async function pkpass(c: WalletConf & { password?: string }, pass: object, bg: string) {
  const enc = new TextEncoder(), look = walletLook(bg), art = join(DIST, 'wallet');
  const files: [string, Uint8Array][] = [['pass.json', enc.encode(JSON.stringify(pass))],
    ['es.lproj/pass.strings', enc.encode(walletStrings('es'))], ['en.lproj/pass.strings', enc.encode(walletStrings('en'))]];
  for (const f of ['icon.png', 'icon@2x.png', 'icon@3x.png', 'logo.png', 'logo@2x.png']) { const fp = join(art, look.art, f); if (existsSync(fp)) files.push([f, await readFile(fp)]); }
  for (const [f, src] of [['strip.png', `${bg}.png`], ['strip@2x.png', `${bg}@2x.png`]]) { const fp = join(art, 'strip', src); if (existsSync(fp)) files.push([f, await readFile(fp)]); }
  const manifest = enc.encode(JSON.stringify(Object.fromEntries(files.map(([n, d]) => [n, createHash('sha1').update(d).digest('hex')]))));
  const dir = await mkdtemp(join(tmpdir(), 'bab-pass-'));
  try {
    await writeFile(join(dir, 'manifest.json'), manifest);
    execFileSync('openssl', ['cms', '-sign', '-binary', '-outform', 'DER', '-in', join(dir, 'manifest.json'), '-out', join(dir, 'signature'),
      '-signer', join(WALLET, 'pass.pem'), '-inkey', join(WALLET, 'pass.key'), '-certfile', join(WALLET, 'wwdr.pem'), '-passin', `pass:${c.password ?? ''}`], { stdio: 'pipe' });
    return Buffer.from(zip([...files, ['manifest.json', manifest], ['signature', await readFile(join(dir, 'signature'))]]));
  } finally { await rm(dir, { recursive: true, force: true }); }
}

async function api(req: IncomingMessage, res: ServerResponse, path: string) {
  const method = req.method || 'GET';
  const now = new Date();
  if (method !== 'GET' && req.headers['x-bab'] !== '1') throw new R.BabError(403, 'csrf', 'Petición no permitida.');
  const m = (re: RegExp) => path.match(re);
  let g: RegExpMatchArray | null;
  // the outage alert asks this every few minutes: it answers only when the data can be read
  if (path === '/api/health' && method === 'GET') return send(res, 200, { ok: true });

  // ── person ──
  if ((g = m(/^\/api\/p\/link\/([\w-]+)$/)) && method === 'GET') {
    const p = db.people.find(x => x.token === g![1]);
    if (!p) throw new R.BabError(404, 'link_unknown', 'Este enlace no existe o ya no es válido.');
    const s = session(req, 'bab_p');
    return send(res, 200, { first: p.name.split(' ')[0], signedIn: s?.kind === 'person' && s.token === p.token });
  }
  if ((g = m(/^\/api\/p\/link\/([\w-]+)\/login$/)) && method === 'POST') {
    const { pin } = await body(req);
    // a wrong PIN still has to save the miss counter, so the error travels as a value
    const r = await mutate(d => {
      try { return { person: R.checkPin(d, g![1], pin, hash, now, equal) }; }
      catch (e) { if (e instanceof R.BabError && (e.code === 'pin_wrong' || e.code === 'locked')) return { error: e }; throw e; }
    });
    if ('error' in r) throw r.error;
    const person = r.person;
    setCookie(res, 'bab_p', newSession({ kind: 'person', personId: person.id, token: person.token }, 30), 30, '/');
    return send(res, 200, { ok: true });
  }
  if (path === '/api/p/me' && method === 'GET') {
    const s = session(req, 'bab_p');
    if (s?.kind !== 'person') throw new R.BabError(401, 'session', 'Abre tu enlace para entrar.');
    const p = db.people.find(x => x.id === s.personId);
    if (!p || p.token !== s.token) throw new R.BabError(401, 'session', 'Tu enlace cambió. Pide el nuevo.');
    const since = Number(new URL(req.url!, 'http://x').searchParams.get('rev'));
    if (since === db.rev) return send(res, 200, { same: true, rev: db.rev });
    return send(res, 200, { ...R.personView(db, p.id), wallet: !!walletConf() });
  }
  // Apple Wallet: one of this person's tickets as a signed .pkpass (a plain GET, so Safari hands it to Wallet)
  if ((g = m(/^\/api\/p\/tickets\/([\w-]+)\/wallet$/)) && method === 'GET') {
    const s = session(req, 'bab_p');
    const p = s?.kind === 'person' ? db.people.find(x => x.id === s.personId && x.token === s.token) : undefined;
    if (!p) throw new R.BabError(401, 'session', 'Abre tu enlace para entrar.');
    const c = walletConf();
    if (!c) throw new R.BabError(404, 'wallet_off', 'Apple Wallet aún no está listo.');
    const t = db.tickets.find(x => x.code === g![1].toUpperCase() && x.personId === p.id);
    if (!t) throw new R.BabError(404, 'ticket_missing', 'Ese ticket no existe.');
    const ev = db.events.find(e => e.id === t.eventId), w = R.workspaces(db).find(x => x.id === (p.ws ?? R.WS_MAIN));
    const pass = walletPass(c, { code: t.code, serial: t.serial, bg: t.bg, redeemedAt: t.redeemedAt, voidedAt: t.voidedAt ?? null, person: p.name, org: w?.name ?? 'Bâb',
      event: { name: ev?.name ?? '—', date: ev?.date ?? '', time: ev?.time ?? '', place: ev?.place ?? '' } }, `https://${req.headers.host ?? 'bab'}`);
    const file = await pkpass(c, pass, t.bg);
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.pkpass', 'Content-Disposition': `attachment; filename="bab-${String(t.serial).padStart(4, '0')}.pkpass"`, 'Cache-Control': 'no-store' });
    return res.end(file);
  }
  // «Compartir» / «Pasar»: the holder makes (or takes back) a link for one of their tickets
  if ((g = m(/^\/api\/p\/tickets\/([\w-]+)\/(share|pass)$/)) && method === 'POST') {
    const s = session(req, 'bab_p');
    const p = s?.kind === 'person' ? db.people.find(x => x.id === s.personId && x.token === s.token) : undefined;
    if (!p) throw new R.BabError(401, 'session', 'Abre tu enlace para entrar.');
    const b = await body(req), on = b.on !== false, kind = g[2];
    const t = await mutate(d => {
      const t = kind === 'share' ? R.shareTicket(d, p.id, g![1], on, rand) : R.passTicket(d, p.id, g![1], on, rand);
      d.log = [...(d.log ?? []), { at: now.toISOString(), who: p.name, action: `${kind}${on ? '' : '_off'}`, detail: `Nº ${String(t.serial).padStart(4, '0')}`, ws: p.ws ?? R.WS_MAIN }];
      return t;
    });
    return send(res, 200, { token: kind === 'share' ? t.shareToken : t.passToken });
  }
  // a shared ticket: only that ticket, live, no PIN (the link is the secret, and the holder can take it back)
  if ((g = m(/^\/api\/s\/([\w-]+)$/)) && method === 'GET') {
    const since = Number(new URL(req.url!, 'http://x').searchParams.get('rev'));
    const v = R.shareView(db, g[1]);
    return send(res, 200, since === db.rev ? { same: true, rev: db.rev } : v);
  }
  // a passed ticket, before it is taken
  if ((g = m(/^\/api\/r\/([\w-]+)$/)) && method === 'GET') {
    const s = session(req, 'bab_p');
    const viewer = s?.kind === 'person' && db.people.some(x => x.id === s.personId && x.token === s.token) ? s.personId : undefined;
    return send(res, 200, R.passView(db, g[1], viewer));
  }
  if ((g = m(/^\/api\/r\/([\w-]+)\/claim$/)) && method === 'POST') {
    const b = await body(req);
    const s = session(req, 'bab_p');
    const into = b.mine === true && s?.kind === 'person' && db.people.some(x => x.id === s.personId && x.token === s.token) ? s.personId : undefined;
    const r = await mutate(d => {
      const r = R.claimPass(d, g![1], b, into, rand, hash, now);
      d.log = [...(d.log ?? []), { at: now.toISOString(), who: r.person.name, action: 'pass_take', detail: `Nº ${String(r.ticket.serial).padStart(4, '0')} · ${r.from} → ${r.person.name}`, ws: r.ticket.ws ?? R.WS_MAIN }];
      return r;
    });
    setCookie(res, 'bab_p', newSession({ kind: 'person', personId: r.person.id, token: r.person.token }, 30), 30, '/');
    return send(res, 200, { token: r.person.token, name: r.person.name });
  }
  if (path === '/api/p/logout' && method === 'POST') {
    setCookie(res, 'bab_p', '', 0, '/');
    return send(res, 200, { ok: true });
  }

  // ── admin side: accounts ──
  if (path === '/api/admin/session' && method === 'GET') {
    const a = me(req);
    return send(res, 200, { setup: db.accounts.length === 0, code: !!SETUP_CODE, me: a ? meView(a, doorLabel(req)) : null });
  }
  if (path === '/api/admin/setup' && method === 'POST') {
    const b = await body(req);
    // like production: with BAB_SETUP_CODE set, the first account needs that code
    if (SETUP_CODE && (typeof b.code !== 'string' || !equal(b.code.trim().toUpperCase(), SETUP_CODE))) throw new R.BabError(403, 'setup_code', 'El código de instalación no es correcto.');
    const a = await mutate(d => R.setupFirstAdmin(d, b, rand, hash, now));
    setCookie(res, 'bab_admin', newSession({ kind: 'admin', accountId: a.id, stamp: a.stamp }, 30), 30, '/');
    return send(res, 200, { me: meView(a) });
  }
  if (path === '/api/admin/login' && method === 'POST') {
    const { user, password } = await body(req);
    const r = await mutate(d => {
      try { return { account: R.checkLogin(d, user, password, hash, now, equal) }; }
      catch (e) { if (e instanceof R.BabError && e.code === 'login_wrong') return { error: e }; throw e; }
    });
    if ('error' in r) { await new Promise(ok => setTimeout(ok, 400)); throw r.error; }
    setCookie(res, 'bab_admin', newSession({ kind: 'admin', accountId: r.account.id, stamp: r.account.stamp }, 30), 30, '/');
    return send(res, 200, { me: meView(r.account) });
  }
  // «Preparar puerta»: the phone opens /panel#par=CODE and signs in as that door, for one night
  if (path === '/api/admin/pair/use' && method === 'POST') {
    const b = await body(req);
    const r = await mutate(d => R.usePair(d, b.code, sha, now));
    const sid = newSession({ kind: 'admin', accountId: r.account.id, stamp: r.account.stamp, label: r.label }, R.PAIR_HOURS / 24);
    setCookie(res, 'bab_admin', sid, R.PAIR_HOURS / 24, '/');
    return send(res, 200, { me: meView(r.account, r.label) });
  }
  if (path === '/api/admin/logout' && method === 'POST') {
    const sid = cookies(req).bab_admin;
    if (sid) sessions.delete(sid);
    setCookie(res, 'bab_admin', '', 0, '/');
    return send(res, 200, { ok: true });
  }
  if (!path.startsWith('/api/admin/')) throw new R.BabError(404, 'route', 'Ruta desconocida.');
  const acct = me(req);
  if (!acct) throw new R.BabError(401, 'admin', 'Entra con tu cuenta.');
  // the workspace this request works in: the account's own, or the one Abzu Studio picked
  const sup = R.isSuper(acct);
  const ws = R.wsOfAccount(acct, req.headers['x-bab-ws'], db);
  const wsNow = R.findWs(db, ws);
  const need = (action: 'read' | 'redeem' | 'edit' | 'accounts') => {
    if (!R.can(acct.role, action)) throw new R.BabError(403, 'role', 'Tu cuenta no puede hacer esto.');
    // a closed workspace (paused or past its date): its admins and editors look, its doors keep letting people in
    if ((action === 'edit' || action === 'accounts') && !sup && !R.wsOpen(wsNow, now)) throw R.wsClosedError(wsNow);
  };
  const superOnly = () => { if (!sup) throw new R.BabError(403, 'role', 'Tu cuenta no puede hacer esto.'); };

  if (path === '/api/admin/state' && method === 'GET') {
    const since = Number(new URL(req.url!, 'http://x').searchParams.get('rev'));
    if (since === db.rev) return send(res, 200, { same: true, rev: db.rev });
    const d = R.wsPart(db, ws, sup);
    // the door gets only what it needs to let people in: no receipts, backgrounds, links or accounts
    if (!R.can(acct.role, 'edit')) return send(res, 200, { ...R.doorView(d), me: meView(acct, doorLabel(req)), accounts: [], ws: { id: wsNow.id, name: wsNow.name } });
    const admin = R.can(acct.role, 'accounts');
    const wsInfo = { id: wsNow.id, name: wsNow.name, until: wsNow.until, paused: wsNow.paused, open: R.wsOpen(wsNow, now), maxEvents: wsNow.maxEvents, maxTickets: wsNow.maxTickets, bgs: R.bgsOf(wsNow), bg: R.bgOf(wsNow), live: R.liveOf(wsNow), theme: wsNow.theme ?? null };
    return send(res, 200, { ...R.adminView(d, now), me: meView(acct), ws: wsInfo, templates: templatesOf(db, ws),
      accounts: admin ? d.accounts.map(a => ({ ...R.accountView(a, now), super: R.isSuper(a) })) : [], devices: admin ? devices(ws) : [],
      ...(sup ? { exportedAt: db.exportedAt ?? null, workspaces: R.workspaces(db).map(w => wsUse(w, now)) } : {}) });
  }
  const who = acct.name || acct.user;
  /** One change inside this workspace, and (when it says what it did) one line in its change log, in the same write. */
  const done = async <T>(fn: (d: Db) => T, log?: (r: T, d: Db) => [string, string] | null) => send(res, 200, {
    result: await mutate(d => R.inWs(d, ws, sup, sd => { const r = fn(sd); const l = log?.(r, sd); if (l) R.addLog(sd, who, l[0], l[1], now); return r; })), rev: db.rev,
  });
  const nº = (d: Db, code: string) => { const t = d.tickets.find(x => x.code === code.toUpperCase()); return t ? `Nº ${String(t.serial).padStart(4, '0')} · ${d.people.find(p => p.id === t.personId)?.name ?? ''}` : code; };
  if (path === '/api/admin/password' && method === 'POST') {
    const b = await body(req);
    const a = await mutate(d => R.changeOwnPassword(d, acct.id, b.current, b.next, rand, hash, equal));
    setCookie(res, 'bab_admin', newSession({ kind: 'admin', accountId: a.id, stamp: a.stamp }, 30), 30, '/');
    return send(res, 200, { ok: true });
  }
  // ── workspaces: Abzu Studio's clients (only Abzu Studio's accounts) ──
  if (path === '/api/admin/workspaces' && method === 'POST') {
    superOnly();
    const b = await body(req);
    const adm = (b.admin ?? null) as { user?: unknown; name?: unknown } | null;
    if (adm && db.accounts.some(a => a.user === String(adm.user ?? '').trim().toLowerCase())) throw new R.BabError(409, 'user_exists', 'Ya hay una cuenta con ese usuario.');
    const r = await mutate(d => {
      const w = R.createWorkspace(d, b, rand, now);
      const first = adm ? R.inWs(d, w.id, false, sd => R.createAccount(sd, { ...adm, role: 'admin' }, rand, hash, now)) : null;
      R.inWs(d, w.id, false, sd => R.addLog(sd, who, 'ws_new', w.name, now));
      return { ws: { ...w, live: R.liveOf(w) }, admin: first ? { ...R.accountView(first.account, now), password: first.password } : null };
    });
    return send(res, 200, { result: r, rev: db.rev });
  }
  if ((g = m(/^\/api\/admin\/workspaces\/([\w-]+)$/))) {
    superOnly();
    if (method === 'PATCH') { const b = await body(req); return send(res, 200, { result: await mutate(d => { const w = R.updateWorkspace(d, g![1], b); return { ...w, live: R.liveOf(w) }; }), rev: db.rev }); }
    if (method === 'DELETE') return send(res, 200, { result: await mutate(d => R.deleteWorkspace(d, g![1])), rev: db.rev });
  }
  // ── messages: this workspace's templates ──
  if (path === '/api/admin/templates' && method === 'POST') { need('edit'); const b = await body(req); return done(d => R.createTemplate(d, b, rand, now), r => ['tpl_new', r.name]); }
  if ((g = m(/^\/api\/admin\/templates\/([\w-]+)$/))) {
    need('edit');
    if (method === 'PATCH') { const b = await body(req); return done(d => R.updateTemplate(d, g![1], b), r => ['tpl_edit', r.name]); }
    if (method === 'DELETE') { const n = db.templates?.find(t => t.id === g![1])?.name ?? ''; return done(d => R.deleteTemplate(d, g![1]), () => ['tpl_delete', n]); }
  }
  const by = doorLabel(req) || who; // a prepared door signs with its own name (Puerta norte)
  if ((g = m(/^\/api\/admin\/tickets\/([\w-]+)\/redeem$/)) && method === 'POST') {
    need('redeem');
    // the door gets back only what it sees anyway: no receipt, background or issue date
    return done(d => { const { code, serial, personId, eventId, redeemedAt, redeemedBy } = R.redeem(d, g![1], now, by); return { code, serial, personId, eventId, redeemedAt, redeemedBy }; });
  }
  // what a door let in without the server: tickets another door got first go in the log, so the admin sees them too
  if (path === '/api/admin/redeem-sync' && method === 'POST') { need('redeem'); const b = await body(req); return done(d => R.syncRedeems(d, b.items, now, by), (r, d) => { const c = r.filter(x => x.r !== 'done'); return c.length ? ['clash', c.map(x => `${nº(d, x.code)} · ${x.r === 'taken' ? x.redeemedBy ?? '' : x.r}`).join(' / ')] : null; }); }
  if (path === '/api/admin/redeem-many' && method === 'POST') { need('redeem'); const b = await body(req); return done(d => R.redeemMany(d, b.codes, now, by)); }
  if ((g = m(/^\/api\/admin\/tickets\/([\w-]+)\/unredeem$/)) && method === 'POST') { need('redeem'); return done(d => R.unredeem(d, g![1]), (_r, d) => ['unredeem', nº(d, g![1])]); }
  if (path === '/api/admin/pair' && method === 'POST') {
    need('accounts');
    const b = await body(req);
    return done(d => R.createPair(d, b.accountId, b.label, rand, sha, now), (r, d) => ['pair', `${r.label} · ${d.accounts.find(a => a.id === b.accountId)?.user ?? ''}`]);
  }
  if ((g = m(/^\/api\/admin\/devices\/([\w-]+)$/)) && method === 'DELETE') {
    need('accounts');
    const mine = new Set(devices(ws).map(x => x.id));
    const hit = [...sessions.keys()].find(sid => deviceId(sid) === g![1] && mine.has(g![1]));
    const s = hit ? sessions.get(hit) : undefined;
    if (hit) sessions.delete(hit);
    return done(() => null, () => ['device_out', s?.kind === 'admin' ? s.label || '—' : '—']);
  }
  if (path === '/api/admin/log' && method === 'GET') { need('read'); if (!R.can(acct.role, 'accounts')) throw new R.BabError(403, 'role', 'Tu cuenta no puede hacer esto.'); return send(res, 200, { log: (R.wsPart(db, ws, sup).log ?? []).slice(-300).reverse() }); }
  // the whole base for a copy kept off the server (sessions and attempts are not part of it)
  if (path === '/api/admin/export' && method === 'GET') {
    if (!R.can(acct.role, 'accounts')) throw new R.BabError(403, 'role', 'Tu cuenta no puede hacer esto.');
    // Abzu Studio copies the whole base; a client copies only its own workspace
    if (sup) await mutate(d => { d.exportedAt = now.toISOString(); });
    const part = R.wsPart(db, ws, false);
    const { pairs: _p, ...copy } = sup ? db : { workspace: wsNow, events: part.events, tickets: part.tickets, templates: part.templates, log: part.log,
      people: part.people.map(({ pinHash: _h, pinSalt: _s, ...p }) => p), accounts: part.accounts.map(a => R.accountView(a, now)) } as unknown as Db;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="bab-${now.toISOString().slice(0, 10)}.json"` });
    return res.end(JSON.stringify({ kind: 'bab-backup', at: now.toISOString(), ...copy }));
  }
  if (path.startsWith('/api/admin/accounts')) {
    need('accounts');
    if (path === '/api/admin/accounts' && method === 'POST') {
      const b = await body(req);
      // users are unique across every workspace; only Abzu Studio makes accounts that see every workspace
      if (b.super === true) superOnly();
      return done(d => {
        if (db.accounts.some(a => a.user === String(b.user ?? '').trim().toLowerCase())) throw new R.BabError(409, 'user_exists', 'Ya hay una cuenta con ese usuario.');
        const { account, password } = R.createAccount(d, b.super === true ? { ...b, role: 'admin' } : b, rand, hash, now);
        if (b.super === true) account.ws = null;
        return { ...R.accountView(account, now), password, super: b.super === true };
      }, r => ['account_new', `${r.user} · ${r.super ? 'Abzu Studio' : r.role}`]);
    }
    if ((g = m(/^\/api\/admin\/accounts\/([\w-]+)\/reset$/)) && method === 'POST') return done(d => { const { account, password } = R.resetAccountPassword(d, acct.id, g![1], rand, hash); return { ...R.accountView(account, now), password }; }, r => ['account_reset', r.user]);
    if ((g = m(/^\/api\/admin\/accounts\/([\w-]+)$/))) {
      if (method === 'PATCH') { const b = await body(req); return done(d => R.accountView(R.updateAccount(d, acct.id, g![1], b), now), r => ['account_edit', `${r.user} · ${r.role}`]); }
      if (method === 'DELETE') { const u = db.accounts.find(a => a.id === g![1])?.user ?? ''; return done(d => R.deleteAccount(d, acct.id, g![1]), () => ['account_delete', u]); }
    }
    throw new R.BabError(404, 'route', 'Ruta desconocida.');
  }
  need('edit');
  const evLine = (e: { name: string; date: string; time: string }) => `${e.name} · ${e.date} ${e.time}`;
  // the contract's caps bind the client; Abzu Studio can go past them
  const cap = (adding: { events?: number; tickets?: number }) => { if (!sup) R.checkWsLimits(db, wsNow, adding); };
  if (path === '/api/admin/events' && method === 'POST') { const b = await body(req); return done(d => { cap({ events: 1 }); return R.createEvent(d, b, rand, now); }, r => ['event_new', evLine(r)]); }
  if ((g = m(/^\/api\/admin\/events\/([\w-]+)$/))) {
    if (method === 'PATCH') { const b = await body(req); const was = db.events.find(e => e.id === g![1]); const before = was ? evLine(was) : ''; return done(d => R.updateEvent(d, g![1], b), r => ['event_edit', before === evLine(r) ? evLine(r) : `${before} → ${evLine(r)}`]); }
    if (method === 'DELETE') { const was = db.events.find(e => e.id === g![1]); return done(d => R.deleteEvent(d, g![1]), () => ['event_delete', was ? evLine(was) : g![1]]); }
  }
  if (path === '/api/admin/people' && method === 'POST') {
    const b = await body(req);
    return done(d => { const { person, pin } = R.createPerson(d, b, rand, hash, now); return { id: person.id, token: person.token, pin, name: person.name }; }, r => ['person_new', r.name]);
  }
  if ((g = m(/^\/api\/admin\/people\/([\w-]+)\/reset$/)) && method === 'POST') {
    const b = await body(req);
    return done(d => { const { person, pin } = R.resetAccess(d, g![1], !!b.link, rand, hash); return { id: person.id, token: person.token, pin, name: person.name }; }, r => [b.link ? 'person_link' : 'person_pin', r.name]);
  }
  if ((g = m(/^\/api\/admin\/people\/([\w-]+)$/)) && method === 'DELETE') { const n = db.people.find(p => p.id === g![1])?.name ?? ''; return done(d => R.deletePerson(d, g![1]), () => ['person_delete', n]); }
  if (path === '/api/admin/issue' && method === 'POST') {
    const b = await body(req);
    return done(d => { cap({ tickets: Math.max(1, Math.floor(Number(b.count) || 1)) }); return R.issueTickets(d, b, rand, now); }, (r, d) => r.length ? ['issue', `${r.length} · ${d.people.find(p => p.id === r[0].personId)?.name ?? ''} · ${d.events.find(e => e.id === r[0].eventId)?.name ?? ''} · ${r[0].receipt} · Nº ${String(r[0].serial).padStart(4, '0')}${r.length > 1 ? `–${String(r[r.length - 1].serial).padStart(4, '0')}` : ''}`] : null);
  }
  if ((g = m(/^\/api\/admin\/tickets\/([\w-]+)\/void$/)) && method === 'POST') {
    const b = await body(req);
    return done(d => R.voidTicket(d, g![1], b.on !== false, now), (r, d) => [r.voidedAt ? 'void' : 'unvoid', nº(d, r.code)]);
  }
  if ((g = m(/^\/api\/admin\/tickets\/([\w-]+)$/))) {
    if (method === 'PATCH') {
      const b = await body(req);
      const t0 = db.tickets.find(t => t.code === g![1].toUpperCase());
      const live0 = t0 ? t0.live !== false : true;
      return done(d => R.updateTicket(d, g![1], b), (r, d) => {
        const ch: string[] = [];
        if (t0 && b.personId !== undefined && t0.personId !== r.personId) ch.push(`${d.people.find(p => p.id === t0.personId)?.name ?? ''} → ${d.people.find(p => p.id === r.personId)?.name ?? ''}`);
        if (t0 && b.eventId !== undefined && t0.eventId !== r.eventId) ch.push(`${d.events.find(e => e.id === t0.eventId)?.name ?? ''} → ${d.events.find(e => e.id === r.eventId)?.name ?? ''}`);
        if (t0 && b.bg !== undefined && t0.bg !== r.bg) ch.push(`${t0.bg} → ${r.bg}`);
        if (b.live !== undefined && live0 !== (r.live !== false)) ch.push(r.live !== false ? 'escena viva' : 'escena quieta');
        return ch.length ? ['move', `Nº ${String(r.serial).padStart(4, '0')} · ${ch.join(' · ')}`] : null;
      });
    }
    if (method === 'DELETE') { const line = nº(db, g![1]); return done(d => R.deleteTicket(d, g![1]), () => ['delete', line]); }
  }
  throw new R.BabError(404, 'route', 'Ruta desconocida.');
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
async function serveStatic(res: ServerResponse, path: string) {
  let file = join(DIST, path);
  if (!file.startsWith(DIST)) file = join(DIST, 'index.html');
  try { if (!(await stat(file)).isFile()) throw 0; } catch { file = join(DIST, 'index.html'); }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Falta la compilación: ejecuta npm run build.');
  }
}

await load();
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
  try {
    if (path.startsWith('/api/')) await api(req, res, path);
    else await serveStatic(res, path);
  } catch (e) {
    if (e instanceof R.BabError) send(res, e.status, { ...e.extra, error: e.code, message: e.message });
    else { console.error(e); send(res, 500, { error: 'server', message: 'Algo falló en el servidor. Vuelve a intentarlo.' }); }
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Bâb en http://localhost:${PORT}  (datos: ${DB_FILE})`));
