// Admin (/admin): events, people, issuing tickets from receipts, the ticket list, accounts, and a live
// preview of what each person sees. Redeeming at the door lives in the Panel de control (Door.tsx);
// /panel goes through the same sign-in here and is sent there.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError, copy, evAt, fDate, fWhen, getWs, hhmm, nightOf, pad4, poll, setWs, share } from './api';
import { bodyOf, fill, gapsOf, kindName, nameOf, own, TPL_KINDS, unfill, type Tpl, type TplKind, type Vals } from './msgs';
import { BACKGROUNDS, canMove, swatch } from './art';
import { IDS } from './identities';
import { Switches, Wordmark } from './brand';
import { Count, Gate, useDoor } from './Gate';
import { L } from './i18n';
import { GhostTicket, QrDots, QrSheet, Ticket } from './Ticket';
import { useToast } from './Toast';
import { Activity, Confirm, Door } from './Door';
import { isDown, loadDoor, saveDoor } from './offline';
import { BgMark, DateMark, Initials, Pick, PilotMark, type Opt } from './Pick';
import { setTheme, type Theme } from './theme';

type Ev = { id: string; name: string; date: string; time: string; place?: string; capacity?: number | null; allowOther?: boolean };
type Pp = { id: string; name: string; token: string; locked: boolean };
type Tk = { code: string; serial: number; personId: string; eventId: string; receipt: string; bg: string; live?: boolean; issuedAt: string; redeemedAt: string | null; redeemedBy?: string; voidedAt?: string | null };
type Role = 'admin' | 'editor' | 'puerta';
type Me = { id: string; user: string; name: string; role: Role; door?: string; super?: boolean };
type Acc = { id: string; user: string; name: string; role: Role; locked: boolean; super?: boolean };
/** The workspace this screen works in (one per client of Abzu Studio). */
type WsBase = { id: string; name: string; until: string | null; paused: boolean; open: boolean; maxEvents: number | null; maxTickets: number | null };
/** The workspace in use: the backgrounds it may use and the one new tickets start with. */
type WsInfo = WsBase & { bgs: string[]; bg: string; live: boolean; theme?: Theme };
/** Abzu Studio's list: bgs null = all of them. */
type WsRow = WsBase & { bgs: string[] | null; bg: string | null; live: boolean; theme?: Theme; createdAt: string; events: number; tickets: number; accounts: number };
type Device = { id: string; label: string; account: string; expiresAt: string };
type State = { rev: number; events: Ev[]; people: Pp[]; tickets: Tk[]; me: Me; accounts: Acc[]; devices?: Device[]; exportedAt?: string | null; ws: WsInfo; templates: Tpl[]; workspaces?: WsRow[] };
const roleName = (r: Role) => ({ admin: 'Admin', editor: L('Editor', 'Editor'), puerta: L('Puerta', 'Door') })[r];
const PANEL = () => L('Panel de control', 'Dashboard');
type Secret = { name: string; token: string; pin: string; pid: string };

const linkOf = (token: string) => `${location.origin}/t/${token}`;
const counted = (t: Tk) => !t.voidedAt; // anulados stay in the list but out of the numbers
/** A workspace's state in a few words: paused, ended, or until when. */
const wsState = (w: Pick<WsInfo, 'paused' | 'open' | 'until'>) => w.paused ? L('En pausa', 'Paused') : !w.open ? L(`Terminó el ${fDate(w.until!)}`, `Ended ${fDate(w.until!)}`) : w.until ? L(`Hasta el ${fDate(w.until)}`, `Until ${fDate(w.until)}`) : L('Abierto', 'Open');
const DAY = 86_400_000;
const bgLabel = (b: { name: string; en: string }) => L(b.name, b.en);
const bgName = (id: string) => { const b = BACKGROUNDS.find(x => x.id === id); return b ? bgLabel(b) : id; };
// what each picker shows: an event with its date plate, a person with their initials, a background drawn, a role with what it can do
const byWhen = (a: Ev, b: Ev) => (a.date + a.time).localeCompare(b.date + b.time);
const evOpts = (evs: Ev[]): Opt[] => [...evs].sort(byWhen).map(e => ({ value: e.id, label: e.name, detail: `${fDate(e.date)} · ${e.time}`, lead: <DateMark date={e.date} /> }));
const personOpts = (ps: { id: string; name: string }[], tks: Tk[]): Opt[] => ps.map(p => { const n = tks.filter(t => t.personId === p.id).length; return { value: p.id, label: p.name, detail: n === 1 ? L('1 ticket', '1 ticket') : L(`${n} tickets`, `${n} tickets`), lead: <Initials name={p.name} /> }; });
const bgOpts = (ids: string[]): Opt[] => BACKGROUNDS.filter(b => ids.includes(b.id)).map(b => ({ value: b.id, label: bgLabel(b), lead: <BgMark id={b.id} /> }));
const ALL_BGS = BACKGROUNDS.map(b => b.id);
/** The backgrounds for everyone (what «all» means), and the exclusive ones: a client's own identity, given only by Abzu Studio. */
const PUBLIC_BGS = BACKGROUNDS.filter(b => !b.own).map(b => b.id);
/** Bâb's own page backgrounds besides the default «Tablero», then the clients' own (only Abzu Studio sets one). */
const themeNames = (): Record<string, string> => ({ papel: L('Papel', 'Paper'), umbral: L('Umbral', 'Threshold'), ...Object.fromEntries(IDS.filter(i => i.theme).map(i => [i.id, i.name])) });
const sameSet = (a: string[], b: string[]) => a.length === b.length && b.every(x => a.includes(x));
const roleOpts = (): Opt[] => (['admin', 'editor', 'puerta'] as Role[]).map(r => ({ value: r, label: roleName(r), detail: { admin: L('Todo, cuentas incluidas', 'Everything, accounts too'), editor: L('Todo menos cuentas', 'Everything but accounts'), puerta: L('Solo canjear en el Panel', 'Only redeems in the Dashboard') }[r] }));

/** mode 'door' is the Panel de control (/panel); 'full' is the admin (/admin). A door account always gets the panel. */
export function Admin({ mode = 'full' }: { mode?: 'full' | 'door' }) {
  const [gate, setGate] = useState<'load' | 'setup' | 'login' | 'in'>('load');
  const [needCode, setNeedCode] = useState(false);
  const [pairErr, setPairErr] = useState('');
  const check = useCallback(() => api<{ setup: boolean; code?: boolean; me: Me | null }>('/api/admin/session')
    .then(r => { setNeedCode(!!r.code); setGate(r.me ? 'in' : r.setup ? 'setup' : 'login'); })
    // no server: a door that was signed in keeps working with the copy it has on this device
    .catch(e => setGate(isDown(e) && doorCopy(mode) ? 'in' : 'login')), [mode]);
  useEffect(() => {
    // «Preparar puerta»: the QR the admin showed opens /panel#par=CODE, which signs this phone in as that door
    const par = /[#&]par=([\w-]+)/.exec(location.hash)?.[1];
    if (!par) { check(); return; }
    history.replaceState(null, '', location.pathname);
    api('/api/admin/pair/use', { method: 'POST', body: { code: par } }).then(() => check()).catch((e: ApiError) => { setPairErr(e.message); check(); });
  }, [check]);
  if (gate === 'load') return <div className="center"><Wordmark height={30} boot /></div>;
  if (gate === 'setup') return <Setup needCode={needCode} onIn={() => setGate('in')} />;
  if (gate === 'login') return <Login label={mode === 'door' ? PANEL() : 'Admin'} onIn={() => setGate('in')} note={pairErr} />;
  return <Console mode={mode} onOut={() => { setGate('load'); check(); }} />;
}

/** The door's last copy, when this page may use it: the panel, or a door account's device. */
const doorCopy = (mode: 'full' | 'door') => { const c = loadDoor(); return c && (mode === 'door' || c.me.role === 'puerta') ? c : null; };

function Login({ label, onIn, note = '' }: { label: string; onIn: () => void; note?: string }) {
  const [opened, open] = useDoor(onIn);
  const [user, setUser] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(note);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/api/admin/login', { method: 'POST', body: { user, password: pw } }); open(); } catch (x) { setErr((x as ApiError).message); setPw(''); }
  };
  return (
    <Gate label={label} opened={opened}>
      <form className="form gate-form" onSubmit={go}>
        <label className="fld grow"><span>{L('Usuario', 'Username')}</span><input id="admin-user" value={user} onChange={e => setUser(e.target.value)} autoFocus autoComplete="username" autoCapitalize="none" /></label>
        <label className="fld grow"><span>{L('Contraseña', 'Password')}</span><input id="admin-pw" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" /></label>
        <button className="key go" type="submit"><span className="led" />{L('Entrar', 'Sign in')}</button>
      </form>
      {err && <div className="err" role="alert">{err}</div>}
    </Gate>
  );
}

/** The very first account. In production it needs the one-time setup code the install printed. */
function Setup({ needCode, onIn }: { needCode: boolean; onIn: () => void }) {
  const [opened, open] = useDoor(onIn);
  const [code, setCode] = useState('');
  const [user, setUser] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) { setErr(L('Las dos contraseñas no coinciden.', 'The two passwords do not match.')); return; }
    try { await api('/api/admin/setup', { method: 'POST', body: { code, user, name, password: pw } }); open(); } catch (x) { setErr((x as ApiError).message); }
  };
  return (
    <Gate label="Admin" title={L('Primera cuenta', 'First account')} opened={opened}>
      <form className="form gate-form" onSubmit={go}>
        {needCode && <label className="fld grow"><span>{L('Código de instalación', 'Setup code')}</span><input id="su-code" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="XXXXXX-XXXXXX-XXXXXX" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} autoFocus required /></label>}
        <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="su-name" value={name} onChange={e => setName(e.target.value)} autoFocus={!needCode} /></label>
        <label className="fld grow"><span>{L('Usuario', 'Username')}</span><input id="su-user" value={user} onChange={e => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" required /></label>
        <label className="fld grow"><span>{L('Contraseña', 'Password')}</span><input id="su-pw" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" required minLength={10} /></label>
        <label className="fld grow"><span>{L('Repítela', 'Repeat it')}</span><input id="su-pw2" type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" required /></label>
        <button className="key go" type="submit"><span className="led" />{L('Crear y entrar', 'Create and sign in')}</button>
      </form>
      {err && <div className="err" role="alert">{err}</div>}
    </Gate>
  );
}

function Mod({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return <section className="mod" aria-label={title}><div className="modhead"><h2>{title}</h2>{right}</div>{children}</section>;
}

function Console({ mode, onOut }: { mode: 'full' | 'door'; onOut: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [live, setLive] = useState(true);
  const [toast, show] = useToast();
  const rev = useRef(-1);
  const [sel, setSel] = useState<string>('');
  // the phone preview works like the person's page: a tap opens the big QR
  const [open, setOpen] = useState<{ code: string; el: HTMLElement } | null>(null);
  const closeQr = useCallback(() => setOpen(null), []);

  const load = useCallback(async () => {
    try {
      const r = await api<State & { same?: boolean }>(`/api/admin/state?rev=${rev.current}`);
      setLive(true);
      if (r.same) return;
      rev.current = r.rev;
      setS(r);
      // the client's own page background, for its admins and editors (the door keeps Bâb's)
      setTheme(mode === 'door' || r.me.role === 'puerta' ? null : r.ws.theme);
      if (mode === 'door' || r.me.role === 'puerta') saveDoor(r).catch(() => undefined);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onOut(); else setLive(false);
      // the server is down and nothing came yet: the door opens with its copy from this device
      if (isDown(e)) setS(cur => { if (cur) return cur; const c = doorCopy(mode); return c ? { ...c, rev: -1, accounts: [], me: { id: '', user: c.me.name, ...c.me } } as unknown as State : cur; });
      throw e;
    }
  }, [onOut, mode]);
  useEffect(() => poll(load, 3000), [load]);

  /** Runs a change on the server, then refreshes. Errors become a red toast. */
  const run = useCallback(async <T,>(path: string, method: string, body?: unknown, ok?: string): Promise<T | undefined> => {
    try {
      const r = await api<{ result: T }>(path, { method, body });
      if (ok) show(ok);
      await load().catch(() => undefined);
      return r.result;
    } catch (e) { show((e as ApiError).message, true); return undefined; }
  }, [load, show]);

  useEffect(() => { if (s && !sel && s.people[0]) setSel(s.people[0].id); }, [s, sel]);
  /** Abzu Studio moves to another client's workspace: everything below follows. */
  const pickWs = useCallback((id: string) => { setWs(id); rev.current = -1; setSel(''); setS(null); load().catch(() => undefined); }, [load]);
  if (!s) return <div className="center"><Wordmark height={30} boot /></div>;
  if (mode === 'door' || s.me.role === 'puerta') {
    if (location.pathname.replace(/\/+$/, '') !== '/panel' && location.pathname.replace(/\/+$/, '') !== '/dashboard') history.replaceState(null, '', '/panel');
    return <>{<Door s={s} live={live} run={run} refresh={() => load().catch(() => undefined)} onOut={onOut} />}{toast}</>;
  }

  const editor = true; // a door account never gets here: it is sent to the Panel de control
  const evOf = (id: string) => s.events.find(e => e.id === id);
  const selPerson = s.people.find(p => p.id === sel);
  const preview = s.tickets.filter(t => t.personId === sel)
    .map(t => ({ ...t, event: { name: evOf(t.eventId)?.name ?? '—', date: evOf(t.eventId)?.date ?? '', time: evOf(t.eventId)?.time ?? '' } }))
    .sort((a, b) => Number(!!a.redeemedAt) - Number(!!b.redeemedAt) || a.serial - b.serial);

  return (
    <div className="wrap enter">
      <header className="top">
        <div className="left"><Wordmark height={24} live={live} /><span className="ptitle">Admin</span>
          {s.me.super && s.workspaces && s.workspaces.length > 1
            ? <Pick className="sm wspick" label={L('Espacio', 'Workspace')} value={s.ws.id} onChange={pickWs} options={s.workspaces.map(w => ({ value: w.id, label: w.name, detail: wsState(w), lead: <PilotMark lit={w.open} /> }))} />
            : !s.me.super && <span className="tag">{s.ws.name}</span>}
          <span className="tag">{s.me.name} · {s.me.super ? 'Abzu Studio' : roleName(s.me.role)}</span></div>
        <div className="left">
          <Switches />
          <a className="key sm" href="/panel"><span className="led" />{PANEL()}</a>
          <button className="key sm" onClick={async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => undefined); onOut(); }}><span className="led" />{L('Salir', 'Sign out')}</button>
        </div>
      </header>
      {(!s.ws.open || (s.ws.until && Date.parse(s.ws.until) - Date.now() < 14 * DAY)) && <div className={`wsbar${s.ws.open ? '' : ' shut'}`} role="status">
        <span className="led" /><b>{s.ws.name}</b><span>{wsState(s.ws)}</span>{!s.ws.open && !s.me.super && <span>{L('Solo lectura', 'Read only')}</span>}
      </div>}
      <div className="screen" aria-label={L('Resumen', 'Summary')}>
        <div><span>{L('Emitidos', 'Issued')}</span><strong><Count n={s.tickets.filter(counted).length} /></strong></div>
        {/* the contract's cap counts every ticket issued, void ones too, like the server */}
        {s.ws.maxTickets ? <div><span>{L('Cupo', 'Quota')}</span><strong className={s.tickets.length >= s.ws.maxTickets ? 'v' : undefined}><Count n={s.tickets.length} /><i className="cap">/ {s.ws.maxTickets}</i></strong></div> : null}
        <div><span>{L('Canjeados', 'Redeemed')}</span><strong className="g"><Count n={s.tickets.filter(t => t.redeemedAt).length} /></strong></div>
        {s.tickets.some(t => t.voidedAt) && <div><span>{L('Anulados', 'Void')}</span><strong className="v"><Count n={s.tickets.filter(t => t.voidedAt).length} /></strong></div>}
        <div><span>{L('Eventos', 'Events')}</span><strong><Count n={s.events.length} />{s.ws.maxEvents ? <i className="cap">/ {s.ws.maxEvents}</i> : null}</strong></div>
        <div><span>{L('Personas', 'People')}</span><strong><Count n={s.people.length} /></strong></div>
        <div><span>{L('Recibos', 'Receipts')}</span><strong><Count n={new Set(s.tickets.map(t => t.receipt)).size} /></strong></div>
      </div>
      <div className="grid">
        <div className="col">
          {s.me.super && <Spaces s={s} run={run} show={show} pick={pickWs} />}
          {editor && <>
            <Events s={s} run={run} />
            <People s={s} run={run} sel={sel} setSel={setSel} show={show} />
            <Issue s={s} run={run} sel={sel} setSel={setSel} />
          </>}
          <Tickets s={s} run={run} sel={sel} setSel={setSel} editor={editor} />
          <Report s={s} />
          <Messages s={s} run={run} />
          {s.me.role === 'admin' && <Accounts s={s} run={run} show={show} />}
          {s.me.role === 'admin' && <Doors s={s} run={run} />}
          {s.me.role === 'admin' && <Log s={s} />}
          <MyPassword run={run} />
        </div>
        <aside className="phone" aria-label={L('Vista de la persona', 'What the person sees')}>
          <div className="phone-in">
            <div className="who"><b>{selPerson?.name.split(' ')[0] ?? '—'}</b></div>
            <div className="stack">{preview.length ? preview.map((t, k) => <Ticket key={t.code} k={k} t={t} onOpen={el => setOpen({ code: t.code, el })} />) : <GhostTicket />}</div>
          </div>
        </aside>
      </div>
      {open && (() => { const t = preview.find(x => x.code === open.code); return t ? <QrSheet t={t} from={open.el} onClose={closeQr} /> : null; })()}
      {toast}
    </div>
  );
}

type Run = <T>(path: string, method: string, body?: unknown, ok?: string) => Promise<T | undefined>;

/** Opens `root` full screen; Esc or leaving full screen calls onClose. */
function useFullscreen(root: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  useEffect(() => {
    root.current?.requestFullscreen?.().catch(() => undefined);
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) onClose(); };
    let entered = false; // close only when leaving a full screen we actually entered
    const fs = () => { if (document.fullscreenElement) entered = true; else if (entered) onClose(); };
    window.addEventListener('keydown', k);
    document.addEventListener('fullscreenchange', fs);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.removeEventListener('fullscreenchange', fs); document.body.style.overflow = ''; if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); };
  }, [root, onClose]);
}

/** Full screen activity: the same wall the door has (Activity), with the event filter and the big count. */
function Wall({ s, onClose }: { s: State; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  useFullscreen(root, onClose);
  const [ev, setEv] = useState('all');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 15000); return () => clearInterval(t); }, []); // keeps "hace 2 min" fresh
  const evs = [...s.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const pool = s.tickets.filter(t => ev === 'all' || t.eventId === ev);
  const used = pool.filter(t => t.redeemedAt).length;
  const name = (id: string) => s.people.find(p => p.id === id)?.name ?? '—';
  const evName = (id: string) => s.events.find(e => e.id === id)?.name ?? '—';
  return (
    <div className="kiosk act" ref={root} role="dialog" aria-label={L('Actividad a pantalla completa', 'Full screen activity')}>
      <header className="kbar">
        <Wordmark height={26} live />
        <Pick className="kev" tone="screen" label={L('Evento', 'Event')} value={ev} onChange={setEv}
          options={[{ value: 'all', label: L('Todos los eventos', 'All events'), lead: <PilotMark lit /> }, ...evOpts(evs)]} />
        <div className="kcount"><b><Count n={used} /></b><span>/ {pool.length}</span></div>
        <button className="key sm" onClick={onClose}><span className="led" />{L('Cerrar', 'Close')}</button>
      </header>
      <Activity s={{ tickets: pool }} evs={ev === 'all' ? evs : evs.filter(e => e.id === ev)} current={ev} name={name} evName={evName} />
    </div>
  );
}

function Accounts({ s, run, show }: { s: State; run: Run; show: (m: string, bad?: boolean) => void }) {
  const [user, setUser] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('puerta');
  const [all, setAll] = useState(false); // Abzu Studio's own: sees every workspace
  const [secret, setSecret] = useState<{ user: string; password: string } | null>(null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run<{ user: string; password: string }>('/api/admin/accounts', 'POST', { user, name, role, ...(all ? { super: true } : {}) }, L(`${user} · creada`, `${user} · created`));
    if (r) { setSecret({ user: r.user, password: r.password }); setUser(''); setName(''); setAll(false); }
  };
  const reset = async (a: Acc) => {
    const r = await run<{ user: string; password: string }>(`/api/admin/accounts/${a.id}/reset`, 'POST', undefined, L('Contraseña temporal nueva', 'New temporary password'));
    if (r) setSecret({ user: r.user, password: r.password });
  };
  const admins = s.accounts.filter(a => a.role === 'admin' && !!a.super === !!s.me.super).length;
  return (
    <Mod title={L('Cuentas', 'Accounts')} right={admins === 1 && <span className="hint warn"><span className="led" />{L('Un solo admin · crea otro de respaldo', 'One admin only · add a backup one')}</span>}>
      <div className="people">
        {s.accounts.map(a => (
          <div key={a.id} className="prow">
            <div className="nm"><b>{a.name}</b><small>{a.user}{a.super ? ' · Abzu Studio' : ''}{a.locked ? L(' · bloqueada', ' · locked') : ''}{a.id === s.me.id ? L(' · tú', ' · you') : ''}</small></div>
            <div className="acts cell">
              <Pick className="sm" label={L(`Rol de ${a.user}`, `Role of ${a.user}`)} value={a.role} disabled={a.id === s.me.id} options={roleOpts()} onChange={v => run(`/api/admin/accounts/${a.id}`, 'PATCH', { role: v }, L('Rol cambiado', 'Role changed'))} />
              {a.id !== s.me.id && <Confirm label={L('↻ Contraseña', '↻ Password')} onYes={() => reset(a)} />}
              {a.id !== s.me.id && <Confirm label={L('Borrar', 'Delete')} onYes={() => run(`/api/admin/accounts/${a.id}`, 'DELETE', undefined, L('Cuenta borrada', 'Account deleted'))} />}
            </div>
          </div>
        ))}
      </div>
      <form className="form" onSubmit={add} autoComplete="off" style={{ marginTop: 14 }}>
        <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="ac-name" value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="fld"><span>{L('Usuario', 'Username')}</span><input id="ac-user" required value={user} onChange={e => setUser(e.target.value)} autoCapitalize="none" /></label>
        {!all && <div className="fld"><span>{L('Rol', 'Role')}</span><Pick id="ac-role" label={L('Rol', 'Role')} value={role} options={roleOpts()} onChange={v => setRole(v as Role)} /></div>}
        {s.me.super && <div className="fld"><span>{L('Espacios', 'Workspaces')}</span><button type="button" id="ac-all" className="key toggle" aria-pressed={all} onClick={() => setAll(!all)}><span className={`led${all ? ' on' : ''}`} />{all ? L('Todos · Abzu Studio', 'All · Abzu Studio') : s.ws.name}</button></div>}
        <button className="key go" type="submit"><span className="led" />{L('Añadir cuenta', 'Add account')}</button>
      </form>
      {secret && (
        <div className="secret" role="status">
          <div className="row">
            <div><span>{L('Usuario', 'Username')}</span><code>{secret.user}</code></div>
            <div style={{ flex: '1 1 260px' }}><span>{L('Contraseña temporal', 'Temporary password')}</span><div className="pin pw">{secret.password}</div></div>
          </div>
          <div className="row">
            <button className="key go sm" onClick={async () => { const done = await copy(signIn(secret.user, secret.password, s.accounts.find(a => a.user === secret.user)?.role === 'puerta' ? '/panel' : '/admin')); show(done ? L('Copiado', 'Copied') : L('No se pudo copiar', 'Could not copy'), !done); }}><span className="led" />{L('Copiar', 'Copy')}</button>
            <button className="key sm" onClick={() => setSecret(null)}><span className="led" />{L('Ocultar', 'Hide')}</button>
          </div>
        </div>
      )}
    </Mod>
  );
}

const signIn = (user: string, password: string, where: string) => L(`Bâb · ${location.origin}${where}\nUsuario: ${user}\nContraseña: ${password}`, `Bâb · ${location.origin}${where}\nUsername: ${user}\nPassword: ${password}`);

function MyPassword({ run }: { run: Run }) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (await run('/api/admin/password', 'POST', { current: cur, next }, L('Contraseña cambiada', 'Password changed')) !== undefined) { setCur(''); setNext(''); setOpen(false); }
  };
  return (
    <Mod title={L('Mi contraseña', 'My password')} right={!open && <button className="key sm" onClick={() => setOpen(true)}><span className="led" />{L('Cambiar', 'Change')}</button>}>
      {open && <form className="form" onSubmit={go}>
        <label className="fld grow"><span>{L('Actual', 'Current')}</span><input id="me-cur" type="password" value={cur} onChange={e => setCur(e.target.value)} autoComplete="current-password" required /></label>
        <label className="fld grow"><span>{L('Nueva', 'New')}</span><input id="me-next" type="password" value={next} onChange={e => setNext(e.target.value)} autoComplete="new-password" minLength={10} required /></label>
        <button className="key go" type="submit"><span className="led" />{L('Guardar', 'Save')}</button>
        <button className="key" type="button" onClick={() => setOpen(false)}><span className="led" />{L('Cancelar', 'Cancel')}</button>
      </form>}
    </Mod>
  );
}

function Events({ s, run }: { s: State; run: Run }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('20:00');
  const [place, setPlace] = useState('');
  const [cap, setCap] = useState('');
  const [other, setOther] = useState(false);
  const [edit, setEdit] = useState<string>('');
  const sorted = [...s.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const clear = () => { setEdit(''); setName(''); setPlace(''); setCap(''); setOther(false); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name, date, time, place, capacity: cap.trim() === '' ? null : cap.trim(), allowOther: other };
    if (edit) { if (await run(`/api/admin/events/${edit}`, 'PATCH', body, L('Evento guardado', 'Event saved')) !== undefined) clear(); }
    else if (await run('/api/admin/events', 'POST', body, L(`${name} · creado`, `${name} · created`)) !== undefined) clear();
  };
  return (
    <Mod title={L('Eventos', 'Events')}>
      {sorted.length > 0 && <div className="evs">
        {sorted.map(ev => {
          const tk = s.tickets.filter(t => t.eventId === ev.id && counted(t));
          const [, , d] = ev.date.split('-');
          const over = !!ev.capacity && tk.length > ev.capacity;
          return (
            <button key={ev.id} className="ev" aria-pressed={edit === ev.id} onClick={() => { if (edit === ev.id) clear(); else { setEdit(ev.id); setName(ev.name); setDate(ev.date); setTime(ev.time); setPlace(ev.place ?? ''); setCap(ev.capacity ? String(ev.capacity) : ''); setOther(!!ev.allowOther); } }}>
              <b>{ev.name}</b>
              <span className="when"><em>{d}</em>{fDate(ev.date).split(' ').slice(1).join(' ')} · {ev.time}</span>
              {ev.place && <span className="where">{ev.place}</span>}
              <span className={`cnt${over ? ' over' : ''}`}>{tk.length}{ev.capacity ? ` / ${ev.capacity}` : ''} tickets · <i>{tk.filter(t => t.redeemedAt).length} {L('canjeados', 'redeemed')}</i></span>
            </button>
          );
        })}
      </div>}
      <form className="form" onSubmit={submit} autoComplete="off">
        <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="ev-name" required value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="fld"><span>{L('Día', 'Day')}</span><input id="ev-date" type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
        <label className="fld"><span>{L('Hora', 'Time')}</span><input id="ev-time" type="time" required value={time} onChange={e => setTime(e.target.value)} /></label>
        <label className="fld grow"><span>{L('Lugar', 'Place')}</span><input id="ev-place" value={place} onChange={e => setPlace(e.target.value)} placeholder={L('Dirección', 'Address')} /></label>
        <label className="fld num"><span>{L('Aforo', 'Capacity')}</span><input id="ev-cap" type="number" min={1} inputMode="numeric" value={cap} onChange={e => setCap(e.target.value)} placeholder="—" /></label>
        <div className="fld"><span>{L('Tickets de otro evento', 'Other events\' tickets')}</span><button type="button" id="ev-other" className="key toggle" aria-pressed={other} onClick={() => setOther(!other)}><span className={`led${other ? ' on' : ''}`} />{other ? L('La puerta puede dejarlos pasar', 'The door may let them in') : L('No entran', 'Turned away')}</button></div>
        <button className="key go" type="submit"><span className="led" />{edit ? L('Guardar', 'Save') : L('Crear evento', 'Create event')}</button>
        {edit && <Confirm sm={false} label={L('Borrar', 'Delete')} onYes={async () => { if (await run(`/api/admin/events/${edit}`, 'DELETE', undefined, L('Evento borrado', 'Event deleted')) !== undefined) clear(); }} />}
      </form>
    </Mod>
  );
}

function People({ s, run, sel, setSel, show }: { s: State; run: Run; sel: string; setSel: (id: string) => void; show: (m: string, bad?: boolean) => void }) {
  const [name, setName] = useState('');
  const [secret, setSecret] = useState<Secret | null>(null);
  const [compose, setCompose] = useState<Compose | null>(null);
  const add = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run<{ id: string; token: string; pin: string }>('/api/admin/people', 'POST', { name }, L(`${name} · creada`, `${name} · added`));
    if (r) { setSecret({ name, token: r.token, pin: r.pin, pid: r.id }); setSel(r.id); setName(''); setCompose(null); }
  };
  const reset = async (p: Pp, link: boolean) => {
    const r = await run<{ token: string; pin: string }>(`/api/admin/people/${p.id}/reset`, 'POST', { link }, link ? L('Enlace y PIN nuevos', 'New link and PIN') : L('PIN nuevo', 'New PIN'));
    if (r) { setSecret({ name: p.name, token: r.token, pin: r.pin, pid: p.id }); setSel(p.id); setCompose(null); }
  };
  const doCopy = async (text: string, ok: string) => { const done = await copy(text); show(done ? ok : L('No se pudo copiar. Selecciona el texto a mano.', 'Could not copy. Select the text by hand.'), !done); };
  return (
    <Mod title={L('Personas', 'People')}>
      {s.people.length > 0 && <div className="people">
        {s.people.map(p => {
          const tk = s.tickets.filter(t => t.personId === p.id);
          return (
            <div key={p.id} className="prow" aria-current={sel === p.id}>
              <button className="nm" onClick={() => setSel(p.id)}><b>{p.name}</b><small>{tk.length} tickets · {tk.filter(t => t.redeemedAt).length} {L('canjeados', 'redeemed')}{p.locked ? L(' · bloqueado', ' · locked') : ''}</small></button>
              <div className="acts">
                <button className="key sm" aria-pressed={compose?.pid === p.id && compose.kind === 'link'} onClick={() => setCompose({ kind: 'link', pid: p.id, name: p.name, token: p.token })}><span className="led" />{L('Enviar enlace', 'Send link')}</button>
                <button className="key sm" onClick={() => reset(p, false)}><span className="led" />{L('PIN nuevo', 'New PIN')}</button>
                <Confirm label={L('Enlace nuevo', 'New link')} onYes={() => reset(p, true)} />
                {tk.length === 0 && <Confirm label={L('Borrar', 'Delete')} onYes={() => run(`/api/admin/people/${p.id}`, 'DELETE', undefined, L('Persona borrada', 'Person deleted'))} />}
              </div>
            </div>
          );
        })}
      </div>}
      <form className="form" onSubmit={add} autoComplete="off" style={{ marginTop: s.people.length ? 14 : 0 }}>
        <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="pp-name" required value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="key go" type="submit"><span className="led" />{L('Añadir persona', 'Add person')}</button>
      </form>
      {secret && (
        <div className="secret" role="status">
          <div className="row">
            <div style={{ flex: '1 1 220px', minWidth: 0 }}><span>{secret.name} · {L('enlace', 'link')}</span><code>{linkOf(secret.token)}</code></div>
            <div><span>PIN</span><div className="pin">{secret.pin}</div></div>
          </div>
          <div className="row">
            <button className="key go sm" onClick={() => setCompose({ kind: 'link', pid: secret.pid, name: secret.name, token: secret.token })}><span className="led" />{L('1 · Enviar enlace', '1 · Send link')}</button>
            <button className="key go sm" onClick={() => setCompose({ kind: 'pin', pid: secret.pid, name: secret.name, token: secret.token, pin: secret.pin })}><span className="led" />{L('2 · Enviar PIN', '2 · Send PIN')}</button>
            <button className="key sm" onClick={() => doCopy(linkOf(secret.token), L('Enlace copiado', 'Link copied'))}><span className="led" />{L('Copiar enlace', 'Copy link')}</button>
            <a className="key sm" href={linkOf(secret.token)} target="_blank" rel="noreferrer"><span className="led" />{L('Abrir', 'Open')}</a>
            <button className="key sm" onClick={() => { setSecret(null); setCompose(null); }}><span className="led" />{L('Ocultar', 'Hide')}</button>
          </div>
        </div>
      )}
      {compose && <Composer key={`${compose.pid}-${compose.kind}-${compose.token}`} s={s} run={run} show={show} c={compose} onClose={() => setCompose(null)} />}
    </Mod>
  );
}

type Compose = { kind: 'link' | 'pin'; pid: string; name: string; token: string; pin?: string };
/** What fills a message to one person: their name, link, PIN and the events they have tickets for. */
function valsFor(s: State, c: Compose): Vals {
  const evs = [...new Set(s.tickets.filter(t => t.personId === c.pid && counted(t) && !t.redeemedAt).map(t => t.eventId))]
    .map(id => s.events.find(e => e.id === id)).filter((e): e is Ev => !!e).sort(byWhen);
  return { nombre: c.name.split(' ')[0], enlace: linkOf(c.token), pin: c.pin, eventos: evs.map(e => `${e.name} · ${fDate(e.date)} · ${e.time}`).join('\n') };
}
/** The message before it goes: from a saved template, edited here, and kept as a new template if it is worth it. */
function Composer({ s, run, show, c, onClose }: { s: State; run: Run; show: (m: string, bad?: boolean) => void; c: Compose; onClose: () => void }) {
  const list = s.templates.filter(t => t.kind === c.kind);
  const [tid, setTid] = useState(() => (list.find(t => t.isDefault) ?? list[0])?.id ?? '');
  const t = list.find(x => x.id === tid) ?? list[0];
  const vals = valsFor(s, c);
  const [text, setText] = useState(() => (t ? fill(bodyOf(t), vals) : ''));
  const [saving, setSaving] = useState<string | null>(null);
  const pick = (id: string) => { setTid(id); const n = list.find(x => x.id === id); if (n) setText(fill(bodyOf(n), vals)); };
  const send = async () => { const r = await share(text); if (r === 'copied') show(L('Copiado', 'Copied')); else if (r === 'no') show(L('No se pudo copiar. Selecciona el texto a mano.', 'Could not copy. Select the text by hand.'), true); };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run<Tpl>('/api/admin/templates', 'POST', { kind: c.kind, name: saving, body: unfill(text, vals) }, L(`${saving} · guardada`, `${saving} · saved`));
    if (r) { setTid(r.id); setSaving(null); }
  };
  return (
    <div className="compose" role="group" aria-label={`${c.name} · ${kindName(c.kind)}`}>
      <div className="row">
        <b>{c.name} · {kindName(c.kind)}</b>
        {list.length > 1 && <Pick className="sm" id="cp-tpl" label={L('Plantilla', 'Template')} value={t?.id ?? ''} onChange={pick} options={list.map(x => ({ value: x.id, label: nameOf(x), detail: x.isDefault ? L('Por defecto', 'Default') : undefined, lead: <PilotMark lit={x.isDefault} /> }))} />}
      </div>
      <textarea id="cp-text" aria-label={L('Mensaje', 'Message')} value={text} onChange={e => setText(e.target.value)} rows={Math.min(8, Math.max(3, text.split('\n').length + 1))} />
      <div className="row">
        <button className="key go sm" onClick={send}><span className="led" />{L('Enviar', 'Send')}</button>
        <button className="key sm" onClick={async () => { const ok = await copy(text); show(ok ? L('Copiado', 'Copied') : L('No se pudo copiar', 'Could not copy'), !ok); }}><span className="led" />{L('Copiar', 'Copy')}</button>
        {saving === null
          ? <button className="key sm" onClick={() => setSaving('')}><span className="led" />{L('Guardar como plantilla', 'Save as template')}</button>
          : <form className="inl" onSubmit={save}><input id="cp-name" required maxLength={60} autoFocus value={saving} onChange={e => setSaving(e.target.value)} placeholder={L('Nombre de la plantilla', 'Template name')} /><button className="key go sm" type="submit"><span className="led" />{L('Guardar', 'Save')}</button></form>}
        <button className="key sm ghost" onClick={onClose}>{L('Cerrar', 'Close')}</button>
      </div>
    </div>
  );
}

/** «Escena viva»: the ticket's art moves (only backgrounds that have motion, like Noche Boricua). */
function LiveKey({ on, set, id, sm }: { on: boolean; set: (v: boolean) => void; id?: string; sm?: boolean }) {
  return <button id={id} type="button" className={`key${sm ? ' sm' : ''} livekey`} aria-pressed={on} onClick={() => set(!on)} title={on ? L('La escena se mueve en el ticket', 'The scene moves on the ticket') : L('La escena queda quieta', 'The scene stays still')}>
    <span className={`led${on ? ' on' : ''}`} />{L('Escena viva', 'Live scene')}
  </button>;
}

function Issue({ s, run, sel, setSel }: { s: State; run: Run; sel: string; setSel: (id: string) => void }) {
  const [receipt, setReceipt] = useState('');
  const [eventId, setEventId] = useState('');
  const [count, setCount] = useState(1);
  const [bgPick, setBg] = useState('');
  const bg = s.ws.bgs.includes(bgPick) ? bgPick : s.ws.bg;
  const [livePick, setLive] = useState<boolean | null>(null);
  const live = livePick ?? s.ws.live;
  const [warn, setWarn] = useState<string[] | null>(null);
  const ev = eventId || s.events[0]?.id || '';
  useEffect(() => setWarn(null), [receipt, ev, count, sel]);
  /** Before issuing: the same receipt used before, or more tickets than the event has room for. */
  const doubts = () => {
    const out: string[] = [];
    const rc = receipt.trim().toLowerCase();
    const same = s.tickets.filter(t => t.receipt.toLowerCase() === rc);
    if (same.length) {
      const who = [...new Set(same.map(t => s.people.find(p => p.id === t.personId)?.name ?? '—'))].join(', ');
      out.push(L(`${receipt.trim()} ya emitió ${same.length} ticket${same.length > 1 ? 's' : ''} · ${who}`, `${receipt.trim()} already issued ${same.length} ticket${same.length > 1 ? 's' : ''} · ${who}`));
    }
    const e = s.events.find(x => x.id === ev);
    const n = s.tickets.filter(t => t.eventId === ev && counted(t)).length;
    if (e?.capacity && n + count > e.capacity) out.push(L(`${e.name}: ${n + count} de ${e.capacity} plazas`, `${e.name}: ${n + count} of ${e.capacity} places`));
    return out;
  };
  const issue = async () => {
    const who = s.people.find(p => p.id === sel)?.name.split(' ')[0];
    const r = await run<unknown[]>('/api/admin/issue', 'POST', { personId: sel, eventId: ev, receipt, count, bg, ...(canMove(bg) ? { live } : {}) }, `${count} ticket${count > 1 ? 's' : ''} · ${who}`);
    setWarn(null);
    if (r) { const m = /(\d+)$/.exec(receipt); if (m) setReceipt(receipt.replace(/\d+$/, String(+m[1] + 1).padStart(m[1].length, '0'))); }
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    const d = doubts();
    if (d.length) setWarn(d); else await issue();
  };
  const ready = s.people.length > 0 && s.events.length > 0;
  return (
    <Mod title={L('Emitir tickets', 'Issue tickets')}>
      <form className="form" onSubmit={go} autoComplete="off">
        <label className="fld"><span>{L('Recibo', 'Receipt')}</span><input id="tk-rc" required value={receipt} onChange={e => setReceipt(e.target.value)} placeholder="R-0001" /></label>
        <div className="fld grow"><span>{L('Persona', 'Person')}</span><Pick id="tk-who" label={L('Persona', 'Person')} value={sel} onChange={setSel} disabled={!s.people.length} options={personOpts(s.people, s.tickets)} /></div>
        <div className="fld grow"><span>{L('Evento', 'Event')}</span><Pick id="tk-ev" label={L('Evento', 'Event')} value={ev} onChange={setEventId} disabled={!s.events.length} options={evOpts(s.events)} /></div>
        <label className="fld num"><span>{L('Cantidad', 'Amount')}</span><input id="tk-n" type="number" min={1} max={50} value={count} onChange={e => setCount(Math.max(1, Math.min(50, +e.target.value || 1)))} /></label>
        {s.ws.bgs.length > 1 && <div className="fld"><span>{L('Fondo', 'Background')}</span><Pick id="tk-bg" label={L('Fondo', 'Background')} value={bg} onChange={setBg} options={bgOpts(s.ws.bgs)} /></div>}
        {canMove(bg) && <div className="fld"><span>{L('Movimiento', 'Motion')}</span><LiveKey id="tk-live" on={live} set={setLive} /></div>}
        <button className="key go" type="submit" disabled={!ready || !!warn}><span className="led" />{L('Emitir', 'Issue')}</button>
      </form>
      {warn && <div className="warnbox" role="alert">
        <ul>{warn.map(w => <li key={w}><span className="led" />{w}</li>)}</ul>
        <div className="row">
          <button className="key go sm" onClick={issue}><span className="led" />{L('Emitir igual', 'Issue anyway')}</button>
          <button className="key sm" onClick={() => setWarn(null)}><span className="led" />{L('Cancelar', 'Cancel')}</button>
        </div>
      </div>}
    </Mod>
  );
}

function Tickets({ s, run, sel, setSel, editor }: { s: State; run: Run; sel: string; setSel: (id: string) => void; editor: boolean }) {
  const [state, setState] = useState<'all' | 'ok' | 'used' | 'void'>('all');
  const [ev, setEv] = useState('all');
  const [who, setWho] = useState('all');
  const [q, setQ] = useState('');
  const [wall, setWall] = useState(false);
  const closeWall = useCallback(() => setWall(false), []);
  const rows = useMemo(() => {
    const qq = q.trim().toUpperCase();
    return s.tickets.filter(t =>
      (state === 'all' || (state === 'void' ? !!t.voidedAt : !t.voidedAt && (state === 'used') === !!t.redeemedAt)) && (ev === 'all' || t.eventId === ev) && (who === 'all' || t.personId === who) &&
      (!qq || t.code.includes(qq) || t.receipt.toUpperCase().includes(qq) || String(t.serial).includes(qq))).sort((a, b) => b.serial - a.serial);
  }, [s.tickets, state, ev, who, q]);
  const evs = [...s.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const personName = (id: string) => s.people.find(p => p.id === id)?.name ?? '—';
  return (
    <Mod title="Tickets" right={<div className="filters" role="group" aria-label={L('Estado', 'Status')}>
      <button className="key sm" onClick={() => setWall(true)}><span className="led" />{L('Pantalla completa', 'Full screen')}</button>
      {([['all', L('Todos', 'All')], ['ok', L('Sin canjear', 'Not redeemed')], ['used', L('Canjeados', 'Redeemed')], ...(s.tickets.some(t => t.voidedAt) ? [['void', L('Anulados', 'Void')]] as const : [])] as const).map(([k, l]) => <button key={k} className="chip" aria-pressed={state === k} onClick={() => setState(k)}>{l}</button>)}
    </div>}>
      <div className="tblbar">
        <div className="filters" role="group" aria-label={L('Evento', 'Event')}>
          <button className="chip" aria-pressed={ev === 'all'} onClick={() => setEv('all')}>{L('Todos los eventos', 'All events')}</button>
          {evs.map(e => <button key={e.id} className="chip" aria-pressed={ev === e.id} onClick={() => setEv(e.id)}>{e.name}</button>)}
        </div>
        <div className="form">
          <div className="fld grow"><span>{L('Persona', 'Person')}</span><Pick id="f-who" label={L('Persona', 'Person')} value={who} onChange={setWho} options={[{ value: 'all', label: L('Todas', 'Everyone'), lead: <PilotMark lit /> }, ...personOpts(s.people, s.tickets)]} /></div>
          <label className="fld search"><span>{L('Buscar', 'Search')}</span><input id="f-q" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Código, recibo o Nº', 'Code, receipt or Nº')} /></label>
        </div>
      </div>
      {/* every ticket is a row of stub: its fields wrap to the width there is, so nothing ever scrolls sideways */}
      <ol className="tlist">
        {rows.map(t => {
          const e = s.events.find(x => x.id === t.eventId);
          const when = e ? `${fDate(e.date)} · ${e.time}` : '—';
          return (
            <li key={t.code} className={`trow${t.personId === sel ? ' sel' : ''}${t.redeemedAt ? ' used' : ''}${t.voidedAt ? ' void' : ''}`} onClick={() => setSel(t.personId)}>
              <div className="t-id"><em style={{ background: swatch(t.code) }} /><b>{pad4(t.serial)}</b><code>{t.code}</code></div>
              <div className="t-who">
                <small>{L('Persona', 'Person')}</small>
                {!editor ? <span>{personName(t.personId)}</span> : <Pick className="sm" label={L(`Persona de ${t.code}`, `Person for ${t.code}`)} value={t.personId} options={personOpts(s.people, s.tickets)} onChange={v => run(`/api/admin/tickets/${t.code}`, 'PATCH', { personId: v }, L('Ticket reasignado', 'Ticket reassigned'))} />}
              </div>
              <div className="t-ev">
                <small>{when}</small>
                {!editor ? <span>{e?.name ?? '—'}</span> : <Pick className="sm" label={L(`Evento de ${t.code}`, `Event for ${t.code}`)} value={t.eventId} options={evOpts(evs)} onChange={v => run(`/api/admin/tickets/${t.code}`, 'PATCH', { eventId: v }, L('Evento cambiado', 'Event changed'))} />}
              </div>
              <div className="t-rc"><small>{L('Recibo', 'Receipt')}</small><span>{t.receipt}</span></div>
              <div className="t-bg">
                <small>{L('Fondo', 'Background')}</small>
                {!editor ? <span>{bgName(t.bg)}</span> : <Pick className="sm" label={L(`Fondo de ${t.code}`, `Background for ${t.code}`)} value={t.bg} options={bgOpts([...s.ws.bgs, t.bg])} onChange={v => run(`/api/admin/tickets/${t.code}`, 'PATCH', { bg: v }, `${L('Fondo', 'Background')} · ${bgName(v)}`)} />}
                {canMove(t.bg) && (editor
                  ? <LiveKey sm on={t.live !== false} set={v => run(`/api/admin/tickets/${t.code}`, 'PATCH', { live: v }, `Nº ${pad4(t.serial)} · ${v ? L('escena viva', 'live scene') : L('escena quieta', 'still scene')}`)} />
                  : <span className="live-note">{t.live !== false ? L('Escena viva', 'Live scene') : L('Escena quieta', 'Still scene')}</span>)}
              </div>
              <div className="t-st"><span className={`pill ${t.voidedAt ? 'void' : t.redeemedAt ? 'used' : 'ok'}`} title={t.voidedAt ? fWhen(t.voidedAt) : t.redeemedAt ? `${fWhen(t.redeemedAt)}${t.redeemedBy ? ` · ${t.redeemedBy}` : ''}` : undefined}>{t.voidedAt ? L('Anulado', 'Void') : t.redeemedAt ? `${L('Canjeado', 'Redeemed')} ${hhmm(t.redeemedAt)}` : L('Válido', 'Valid')}</span></div>
              <div className="t-acts" onClick={x => x.stopPropagation()}>
                {/* redeeming is the door's job (Panel de control); here only a mistake can be undone */}
                {t.redeemedAt && <button className="key sm undo" onClick={() => run(`/api/admin/tickets/${t.code}/unredeem`, 'POST', undefined, L(`${t.code} · válido otra vez`, `${t.code} · valid again`))}><span className="led" />{L('Deshacer', 'Undo')}</button>}
                {/* a refund or cancellation: the ticket stays, the door turns it away */}
                {!t.redeemedAt && (t.voidedAt
                  ? <button className="key sm" onClick={() => run(`/api/admin/tickets/${t.code}/void`, 'POST', { on: false }, L(`Nº ${pad4(t.serial)} · válido otra vez`, `Nº ${pad4(t.serial)} · valid again`))}><span className="led" />{L('Reactivar', 'Restore')}</button>
                  : <Confirm label={L('Anular', 'Void')} onYes={() => run(`/api/admin/tickets/${t.code}/void`, 'POST', { on: true }, L(`Nº ${pad4(t.serial)} · anulado`, `Nº ${pad4(t.serial)} · void`))} />)}
                {editor && <Confirm label={L('Borrar', 'Delete')} onYes={() => run(`/api/admin/tickets/${t.code}`, 'DELETE', undefined, L('Ticket borrado', 'Ticket deleted'))} />}
              </div>
            </li>
          );
        })}
      </ol>
      {!rows.length && <div className="empty">0</div>}
      {wall && <Wall s={s} onClose={closeWall} />}
    </Mod>
  );
}

/** Abzu Studio's clients: one workspace each, with the contract's limits. A closed workspace (paused or past
 *  its date) is read only for its admins and editors; its doors and its people's tickets keep working. */
function Spaces({ s, run, show, pick }: { s: State; run: Run; show: (m: string, bad?: boolean) => void; pick: (id: string) => void }) {
  const ws = s.workspaces ?? [];
  const [edit, setEdit] = useState('');
  const blank = { name: '', until: '', maxEvents: '', maxTickets: '', user: '', admin: '', bgs: PUBLIC_BGS, bg: PUBLIC_BGS[0], live: true, theme: '' };
  const [f, setF] = useState(blank);
  const [secret, setSecret] = useState<{ ws: string; user: string; password: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const clear = () => { setEdit(''); setF(blank); };
  const open = (w: WsRow) => {
    if (edit === w.id) { clear(); return; }
    const bgs = w.bgs ?? PUBLIC_BGS;
    setEdit(w.id);
    setF({ name: w.name, until: w.until ?? '', maxEvents: w.maxEvents ? String(w.maxEvents) : '', maxTickets: w.maxTickets ? String(w.maxTickets) : '', user: '', admin: '', bgs, bg: w.bg && bgs.includes(w.bg) ? w.bg : bgs[0], live: w.live, theme: w.theme ?? '' });
  };
  /** At least one background stays; taking out the default moves it to the first one left. */
  const toggleBg = (id: string) => {
    const bgs = f.bgs.includes(id) ? f.bgs.filter(b => b !== id) : ALL_BGS.filter(b => b === id || f.bgs.includes(b));
    if (bgs.length) setF({ ...f, bgs, bg: bgs.includes(f.bg) ? f.bg : bgs[0] });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { name: f.name, until: f.until || null, maxEvents: f.maxEvents.trim() || null, maxTickets: f.maxTickets.trim() || null, bgs: sameSet(f.bgs, PUBLIC_BGS) ? null : f.bgs, bg: f.bg, live: f.live, theme: f.theme || null };
    if (edit) { if (await run(`/api/admin/workspaces/${edit}`, 'PATCH', body, L('Espacio guardado', 'Workspace saved')) !== undefined) clear(); return; }
    const r = await run<{ ws: WsRow; admin: { user: string; password: string } | null }>('/api/admin/workspaces', 'POST', { ...body, ...(f.user.trim() ? { admin: { user: f.user, name: f.admin } } : {}) }, L(`${f.name} · creado`, `${f.name} · created`));
    if (r) { if (r.admin) setSecret({ ws: r.ws.name, user: r.admin.user, password: r.admin.password }); clear(); }
  };
  const used = (n: number, max: number | null) => (max ? `${n} / ${max}` : String(n));
  return (
    <Mod title={L('Espacios', 'Workspaces')}>
      <div className="people spaces">
        {ws.map(w => (
          <div key={w.id} className={`prow${w.open ? '' : ' shut'}`} aria-current={w.id === s.ws.id}>
            <button className="nm" onClick={() => open(w)} aria-pressed={edit === w.id}>
              <b>{w.name}</b>
              <small>{L('Eventos', 'Events')} {used(w.events, w.maxEvents)} · Tickets {used(w.tickets, w.maxTickets)} · {L('Cuentas', 'Accounts')} {w.accounts}{w.bgs && !sameSet(w.bgs.filter(b => PUBLIC_BGS.includes(b)), PUBLIC_BGS) ? ` · ${L('Fondos', 'Backgrounds')}\u00a0${w.bgs.filter(b => PUBLIC_BGS.includes(b)).length}/${PUBLIC_BGS.length}` : ''}{(w.bgs ?? []).filter(b => !PUBLIC_BGS.includes(b)).map(b => ` · ◆\u00a0${bgName(b)}`).join('')}{w.theme ? ` · ◆\u00a0${L('Página', 'Page')}\u00a0${themeNames()[w.theme] ?? w.theme}` : ''}</small>
            </button>
            <span className={`pill ${w.open ? 'ok' : 'void'}`}>{wsState(w)}</span>
            <div className="acts">
              {w.id !== s.ws.id && <button className="key sm go" onClick={() => pick(w.id)}><span className="led" />{L('Entrar', 'Open')}</button>}
              {w.id !== 'abzu' && <button className="key sm" onClick={() => run(`/api/admin/workspaces/${w.id}`, 'PATCH', { paused: !w.paused }, w.paused ? L(`${w.name} · reanudado`, `${w.name} · resumed`) : L(`${w.name} · en pausa`, `${w.name} · paused`))}><span className={`led${w.paused ? '' : ' on'}`} />{w.paused ? L('Reanudar', 'Resume') : L('Pausar', 'Pause')}</button>}
            </div>
          </div>
        ))}
      </div>
      <form className="form" onSubmit={submit} autoComplete="off" style={{ marginTop: 14 }}>
        <label className="fld grow"><span>{L('Cliente', 'Client')}</span><input id="ws-name" required value={f.name} onChange={set('name')} /></label>
        <label className="fld"><span>{L('Acceso hasta', 'Access until')}</span><input id="ws-until" type="date" value={f.until} onChange={set('until')} /></label>
        <label className="fld num"><span>{L('Eventos', 'Events')}</span><input id="ws-ev" type="number" min={1} inputMode="numeric" value={f.maxEvents} onChange={set('maxEvents')} placeholder="∞" /></label>
        <label className="fld num"><span>Tickets</span><input id="ws-tk" type="number" min={1} inputMode="numeric" value={f.maxTickets} onChange={set('maxTickets')} placeholder="∞" /></label>
        <div className="fld bgset"><span>{L('Fondos', 'Backgrounds')} · {f.bgs.filter(b => PUBLIC_BGS.includes(b)).length} / {PUBLIC_BGS.length}</span>
          <div className="bgtiles">
            {BACKGROUNDS.filter(b => !b.own).map(b => {
              const on = f.bgs.includes(b.id);
              return <button key={b.id} type="button" className="bgtile" aria-pressed={on} disabled={on && f.bgs.length === 1} onClick={() => toggleBg(b.id)}>
                <BgMark id={b.id} /><span>{bgLabel(b)}</span><span className={`led${on ? ' on' : ''}`} />
              </button>;
            })}
          </div>
        </div>
        {/* a client's own identity: only Abzu Studio gives it, and only to the workspaces it picks here */}
        {IDS.length > 0 && <div className="fld bgset own"><span>{L('Identidad propia · solo la asigna Abzu Studio', 'Own identity · only Abzu Studio assigns it')}</span>
          <div className="bgtiles">
            {BACKGROUNDS.filter(b => b.own).map(b => {
              const on = f.bgs.includes(b.id);
              const elsewhere = ws.filter(w => w.id !== edit && w.bgs?.includes(b.id)).map(w => w.name);
              return <button key={b.id} type="button" className="bgtile own" aria-pressed={on} disabled={on && f.bgs.length === 1} onClick={() => toggleBg(b.id)}>
                <BgMark id={b.id} /><span>{bgLabel(b)}{elsewhere.length > 0 && <small>{L('También en', 'Also in')} {elsewhere.join(', ')}</small>}</span><span className={`led${on ? ' on' : ''}`} />
              </button>;
            })}
          </div>
        </div>}
        <div className="fld"><span>{L('Fondo de página', 'Page background')}</span><Pick id="ws-theme" label={L('Fondo de página', 'Page background')} value={f.theme} onChange={v => setF({ ...f, theme: v })} options={[{ value: '', label: L('Tablero', 'Board') }, ...Object.entries(themeNames()).map(([value, label]) => ({ value, label }))]} /></div>
        {f.bgs.length > 1 && <div className="fld"><span>{L('Por defecto', 'Default')}</span><Pick id="ws-bg" label={L('Fondo por defecto', 'Default background')} value={f.bg} onChange={v => setF({ ...f, bg: v })} options={bgOpts(f.bgs)} /></div>}
        {f.bgs.some(canMove) && <div className="fld"><span>{L('Tickets nuevos', 'New tickets')}</span><LiveKey id="ws-live" on={f.live} set={v => setF({ ...f, live: v })} /></div>}
        {!edit && <>
          <label className="fld"><span>{L('Su admin · usuario', 'Their admin · username')}</span><input id="ws-user" value={f.user} onChange={set('user')} autoCapitalize="none" /></label>
          <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="ws-admin" value={f.admin} onChange={set('admin')} /></label>
        </>}
        <button className="key go" type="submit"><span className="led" />{edit ? L('Guardar', 'Save') : L('Crear espacio', 'Create workspace')}</button>
        {edit && edit !== 'abzu' && !ws.find(w => w.id === edit)?.events && !ws.find(w => w.id === edit)?.tickets && <Confirm sm={false} label={L('Borrar', 'Delete')} onYes={async () => { if (await run(`/api/admin/workspaces/${edit}`, 'DELETE', undefined, L('Espacio borrado', 'Workspace deleted')) !== undefined) { if (getWs() === edit) pick('abzu'); clear(); } }} />}
        {edit && <button className="key" type="button" onClick={clear}><span className="led" />{L('Cancelar', 'Cancel')}</button>}
      </form>
      {secret && (
        <div className="secret" role="status">
          <div className="row">
            <div><span>{secret.ws} · {L('usuario', 'username')}</span><code>{secret.user}</code></div>
            <div style={{ flex: '1 1 260px' }}><span>{L('Contraseña temporal', 'Temporary password')}</span><div className="pin pw">{secret.password}</div></div>
          </div>
          <div className="row">
            <button className="key go sm" onClick={async () => { const ok = await copy(signIn(secret.user, secret.password, '/admin')); show(ok ? L('Copiado', 'Copied') : L('No se pudo copiar', 'Could not copy'), !ok); }}><span className="led" />{L('Copiar', 'Copy')}</button>
            <button className="key sm" onClick={() => setSecret(null)}><span className="led" />{L('Ocultar', 'Hide')}</button>
          </div>
        </div>
      )}
    </Mod>
  );
}

/** The messages that go with each link: Bâb's own until the workspace saves its own, one of each kind by default. */
function Messages({ s, run }: { s: State; run: Run }) {
  const [kind, setKind] = useState<TplKind>('link');
  const [edit, setEdit] = useState<string>(''); // a template's id, 'new', or ''
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [def, setDef] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = s.templates.filter(t => t.kind === kind);
  const start = (t?: Tpl) => {
    // Bâb's own is not changed: editing it starts a copy of it
    if (t && own(t)) { setEdit(t.id); setName(t.name); setBody(t.body); setDef(t.isDefault); }
    else { setEdit('new'); setName(''); setBody(t ? bodyOf(t) : ''); setDef(true); }
  };
  const clear = () => { setEdit(''); setName(''); setBody(''); };
  const gap = (g: string) => {
    const el = box.current, a = el?.selectionStart ?? body.length, b = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, a) + g + body.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + g.length, a + g.length); });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = edit === 'new'
      ? await run('/api/admin/templates', 'POST', { kind, name, body, isDefault: def }, L(`${name} · guardada`, `${name} · saved`))
      : await run(`/api/admin/templates/${edit}`, 'PATCH', { name, body, ...(def ? { isDefault: true } : {}) }, L('Plantilla guardada', 'Template saved'));
    if (ok !== undefined) clear();
  };
  return (
    <Mod title={L('Mensajes', 'Messages')} right={<div className="filters" role="group" aria-label={L('Tipo', 'Kind')}>
      {TPL_KINDS.map(k => <button key={k} className="chip" aria-pressed={kind === k} onClick={() => { setKind(k); clear(); }}>{kindName(k)}</button>)}
    </div>}>
      <div className="people tpls">
        {list.map(t => (
          <div key={t.id} className="prow">
            <button className="nm" onClick={() => (edit === t.id ? clear() : start(t))} aria-pressed={edit === t.id}><b>{nameOf(t)}{t.isDefault && <span className="led on" />}</b><small>{bodyOf(t).split('\n')[0]}</small></button>
            <div className="acts">
              {own(t) && !t.isDefault && <button className="key sm" onClick={() => run(`/api/admin/templates/${t.id}`, 'PATCH', { isDefault: true }, L('Por defecto', 'Default'))}><span className="led" />{L('Por defecto', 'Make default')}</button>}
              {own(t) && <Confirm label={L('Borrar', 'Delete')} onYes={() => run(`/api/admin/templates/${t.id}`, 'DELETE', undefined, L('Plantilla borrada', 'Template deleted'))} />}
            </div>
          </div>
        ))}
      </div>
      {edit ? <form className="form tplform" onSubmit={submit} autoComplete="off">
        <label className="fld grow"><span>{L('Nombre', 'Name')}</span><input id="tp-name" required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
        <div className="fld"><span>{L('Por defecto', 'Default')}</span><button type="button" id="tp-def" className="key toggle" aria-pressed={def} onClick={() => setDef(!def)}><span className={`led${def ? ' on' : ''}`} />{def ? L('Sí', 'Yes') : L('No', 'No')}</button></div>
        <label className="fld wide"><span>{kindName(kind)}</span><textarea id="tp-body" ref={box} required maxLength={1000} rows={4} value={body} onChange={e => setBody(e.target.value)} /></label>
        <div className="gaps" role="group" aria-label={L('Huecos', 'Gaps')}>{gapsOf(kind).map(g => <button key={g} type="button" className="chip" onClick={() => gap(g)}>{g}</button>)}</div>
        <button className="key go" type="submit"><span className="led" />{L('Guardar', 'Save')}</button>
        <button className="key" type="button" onClick={clear}><span className="led" />{L('Cancelar', 'Cancel')}</button>
      </form> : <div className="form" style={{ marginTop: 14 }}><button className="key go" onClick={() => start(list.find(t => !own(t)))}><span className="led" />{L('Nueva plantilla', 'New template')}</button></div>}
    </Mod>
  );
}

const csvCell = (v: string) => (/[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Hands the browser a file to save (CSV report, backup). */
function download(name: string, text: string, type = 'text/csv;charset=utf-8') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** After (or during) an event: who came and who did not, when they arrived, which door, and a CSV of it all. */
function Report({ s }: { s: State }) {
  const evs = [...s.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  // the latest event that has started, else the first
  const [ev, setEv] = useState(() => [...evs].reverse().find(e => evAt(e) <= Date.now())?.id ?? evs[0]?.id ?? '');
  const e = s.events.find(x => x.id === ev);
  if (!e) return null;
  const all = s.tickets.filter(t => t.eventId === e.id);
  const tk = all.filter(counted), inside = tk.filter(t => t.redeemedAt), voids = all.length - tk.length;
  const name = (id: string) => s.people.find(p => p.id === id)?.name ?? '—';
  // until its night is over, those not in yet are still to come
  const past = nightOf(evAt(e)) < nightOf(Date.now());
  const notIn = past ? L('No vinieron', 'Did not come') : L('Por entrar', 'Still to come');
  // arrivals in 15-minute slots, from the first to the last
  const SLOT = 15 * 60_000;
  const times = inside.map(t => Date.parse(t.redeemedAt!)).sort((a, b) => a - b);
  const slots: { at: number; n: number }[] = [];
  if (times.length) for (let x = Math.floor(times[0] / SLOT) * SLOT; x <= times[times.length - 1]; x += SLOT) slots.push({ at: x, n: times.filter(v => v >= x && v < x + SLOT).length });
  const top = Math.max(1, ...slots.map(x => x.n));
  const doors = [...new Set(inside.map(t => t.redeemedBy ?? '—'))].map(d => [d, inside.filter(t => (t.redeemedBy ?? '—') === d).length] as const).sort((a, b) => b[1] - a[1]);
  const missing = [...new Set(tk.filter(t => !t.redeemedAt).map(t => t.personId))].map(pid => ({ pid, n: tk.filter(t => t.personId === pid && !t.redeemedAt).length })).sort((a, b) => name(a.pid).localeCompare(name(b.pid)));
  const csv = () => {
    const head = [L('Nº', 'No.'), L('Código', 'Code'), L('Persona', 'Person'), L('Evento', 'Event'), L('Fecha', 'Date'), L('Hora', 'Time'), L('Recibo', 'Receipt'), L('Estado', 'Status'), L('Canjeado', 'Redeemed'), L('Puerta', 'Door')];
    const rows = all.sort((a, b) => a.serial - b.serial).map(t => [pad4(t.serial), t.code, name(t.personId), e.name, e.date, e.time, t.receipt,
      t.voidedAt ? L('Anulado', 'Void') : t.redeemedAt ? L('Dentro', 'In') : past ? L('No vino', 'Did not come') : L('Por entrar', 'Still to come'), t.redeemedAt ? fWhen(t.redeemedAt) : '', t.redeemedBy ?? '']);
    download(`bab-${e.date}-${e.name.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.csv`, [head, ...rows].map(r => r.map(csvCell).join(';')).join('\n'));
  };
  return (
    <Mod title={L('Informe', 'Report')} right={<button className="key sm" onClick={csv}><span className="led" />CSV</button>}>
      <div className="form"><div className="fld grow"><span>{L('Evento', 'Event')}</span><Pick id="rp-ev" label={L('Evento', 'Event')} value={ev} onChange={setEv} options={evOpts(evs)} /></div></div>
      <div className="rnums">
        <div><span>{L('Dentro', 'In')}</span><b className="g">{inside.length}</b></div>
        <div><span>{notIn}</span><b>{tk.length - inside.length}</b></div>
        <div><span>{L('Tickets', 'Tickets')}</span><b className={e.capacity && tk.length > e.capacity ? 'over' : undefined}>{tk.length}{e.capacity ? <i>/ {e.capacity}</i> : null}</b></div>
        {voids > 0 && <div><span>{L('Anulados', 'Void')}</span><b className="v">{voids}</b></div>}
      </div>
      {slots.length > 0 && <div className="rslots" aria-label={L('Llegadas cada 15 minutos', 'Arrivals every 15 minutes')}>
        {slots.map(x => <div key={x.at} title={`${hhmm(new Date(x.at).toISOString())} · ${x.n}`}><i style={{ height: `${(x.n / top) * 100}%` }} /><small>{new Date(x.at).getMinutes() === 0 ? hhmm(new Date(x.at).toISOString()) : ''}</small></div>)}
      </div>}
      {doors.length > 0 && <div className="rdoors">{doors.map(([d, n]) => <span key={d}><b>{n}</b>{d}</span>)}</div>}
      {missing.length > 0 && <details className="rmiss"><summary>{`${notIn} · ${missing.length} ${L(missing.length === 1 ? 'persona' : 'personas', missing.length === 1 ? 'person' : 'people')}`}</summary>
        <ol>{missing.map(m => <li key={m.pid}><b>{name(m.pid)}</b><span>{m.n} ticket{m.n > 1 ? 's' : ''}</span></li>)}</ol>
      </details>}
    </Mod>
  );
}

/** «Preparar puerta»: a phone signs in as a door account by scanning a code, with its own name, for one
 *  night. The phones signed in as doors are listed, and any of them can be closed from here. */
function Doors({ s, run }: { s: State; run: Run }) {
  const doors = s.accounts.filter(a => a.role === 'puerta');
  const [acc, setAcc] = useState('');
  const [label, setLabel] = useState('');
  const [pair, setPair] = useState<{ code: string; label: string; expiresAt: string } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (!pair) return; const t = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(t); }, [pair]);
  const id = acc || doors[0]?.id || '';
  if (!doors.length && !s.devices?.length) return null;
  const left = pair ? Math.max(0, Date.parse(pair.expiresAt) - Date.now()) : 0;
  const url = pair ? `${location.origin}/panel#par=${pair.code}` : '';
  const make = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run<{ code: string; label: string; expiresAt: string }>('/api/admin/pair', 'POST', { accountId: id, label });
    if (r) { setPair(r); setLabel(''); }
  };
  return (
    <Mod title={L('Puertas', 'Doors')}>
      {doors.length > 0 && <form className="form" onSubmit={make} autoComplete="off">
        <label className="fld grow"><span>{L('Nombre de esta puerta', 'Name of this door')}</span><input id="pr-label" required maxLength={40} value={label} onChange={e => setLabel(e.target.value)} placeholder={L('Puerta norte', 'North door')} /></label>
        {doors.length > 1 && <div className="fld"><span>{L('Cuenta', 'Account')}</span><Pick id="pr-acc" label={L('Cuenta', 'Account')} value={id} onChange={setAcc} options={doors.map(a => ({ value: a.id, label: a.name, detail: a.user, lead: <Initials name={a.name} /> }))} /></div>}
        <button className="key go" type="submit"><span className="led" />{L('Preparar puerta', 'Set up door')}</button>
      </form>}
      {pair && left > 0 && <div className="secret pair" role="status">
        <div className="row">
          <a className="pairqr" href={url} aria-label={L('Abrir el panel con este código', 'Open the panel with this code')}><QrDots code={url} className="pq" /></a>
          <div className="pairtx">
            <span>{pair.label} · {L('escanéalo con el teléfono de la puerta', 'scan it with the door\'s phone')}</span>
            <div className="pin">{pair.code}</div>
            <span>{L(`Caduca en ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')} · un solo uso · la sesión dura esta noche`, `Expires in ${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')} · one use · the session lasts tonight`)}</span>
          </div>
        </div>
        <div className="row"><button className="key sm" onClick={() => setPair(null)}><span className="led" />{L('Ocultar', 'Hide')}</button></div>
      </div>}
      {(s.devices?.length ?? 0) > 0 && <div className="people devs">
        {s.devices!.map(d => (
          <div key={d.id} className="prow">
            <div className="nm"><b>{d.label || d.account}</b><small>{d.label ? `${d.account} · ` : ''}{L('hasta', 'until')} {fWhen(d.expiresAt)}</small></div>
            <div className="acts"><Confirm label={L('Cerrar', 'Close')} onYes={() => run(`/api/admin/devices/${d.id}`, 'DELETE', undefined, L(`${d.label || d.account} · cerrada`, `${d.label || d.account} · closed`))} /></div>
          </div>
        ))}
      </div>}
    </Mod>
  );
}

const ACTIONS: Record<string, [string, string]> = {
  issue: ['Emitió', 'Issued'], move: ['Movió', 'Moved'], void: ['Anuló', 'Voided'], unvoid: ['Reactivó', 'Restored'], unredeem: ['Deshizo un canje', 'Undid a redemption'],
  delete: ['Borró un ticket', 'Deleted a ticket'], clash: ['Choque al subir canjes', 'Clash when syncing'], event_new: ['Creó un evento', 'Created an event'],
  event_edit: ['Cambió un evento', 'Changed an event'], event_delete: ['Borró un evento', 'Deleted an event'], person_new: ['Añadió a', 'Added'],
  person_pin: ['PIN nuevo para', 'New PIN for'], person_link: ['Enlace nuevo para', 'New link for'], person_delete: ['Borró a', 'Deleted'],
  account_new: ['Creó la cuenta', 'Created account'], account_reset: ['Contraseña temporal para', 'Temporary password for'], account_edit: ['Cambió la cuenta', 'Changed account'],
  account_delete: ['Borró la cuenta', 'Deleted account'], pair: ['Preparó la puerta', 'Set up door'], device_out: ['Cerró la puerta', 'Closed door'],
  share: ['Compartió', 'Shared'], share_off: ['Quitó el enlace de', 'Took back the link of'], pass: ['Va a pasar', 'Is passing'], pass_off: ['Canceló el pase de', 'Cancelled passing'],
  pass_take: ['Recogió', 'Picked up'], tpl_new: ['Creó la plantilla', 'Created template'], tpl_edit: ['Cambió la plantilla', 'Changed template'], tpl_delete: ['Borró la plantilla', 'Deleted template'], ws_new: ['Creó el espacio', 'Created workspace'],
};
const WEEK = 7 * 86_400_000;

/** Who did what (admin only), and the copy of the whole base kept off the server, with a nudge after a week. */
function Log({ s }: { s: State }) {
  const [log, setLog] = useState<{ at: string; who: string; action: string; detail: string }[] | null>(null);
  const [q, setQ] = useState('');
  const load = () => api<{ log: NonNullable<typeof log> }>('/api/admin/log').then(r => setLog(r.log)).catch(() => setLog([]));
  useEffect(() => { if (log) load(); /* keeps up while open */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.rev]);
  // the week's nudge is Abzu Studio's (the whole base); a client downloads its own workspace when it wants
  const old = !!s.me.super && (!s.exportedAt || Date.now() - Date.parse(s.exportedAt) > WEEK);
  const rows = (log ?? []).filter(r => !q.trim() || `${r.who} ${r.detail} ${L(...(ACTIONS[r.action] ?? [r.action, r.action]))}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Mod title={L('Registro y copia', 'Log and backup')} right={!log && <button className="key sm" onClick={load}><span className="led" />{L('Ver registro', 'Show log')}</button>}>
      <div className={`backup${old ? ' old' : ''}`}>
        <span className="led" />
        <span>{!s.me.super ? s.ws.name : s.exportedAt ? L(`Última copia descargada: ${fWhen(s.exportedAt)}`, `Last backup downloaded: ${fWhen(s.exportedAt)}`) : L('Aún no has descargado ninguna copia', 'No backup downloaded yet')}{old ? L(' · descarga una esta semana', ' · download one this week') : ''}</span>
        <a className="key sm go" href="/api/admin/export" download><span className="led" />{L('Descargar copia', 'Download backup')}</a>
      </div>
      {log && <>
        <label className="fld search"><span>{L('Buscar', 'Search')}</span><input id="lg-q" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Nombre, Nº, cuenta', 'Name, Nº, account')} /></label>
        <ol className="loglist">
          {rows.map((r, i) => <li key={i}><time>{fWhen(r.at)}</time><b>{r.who}</b><span>{L(...(ACTIONS[r.action] ?? [r.action, r.action]))}</span><small>{r.detail}</small></li>)}
          {!rows.length && <li className="dnone">0</li>}
        </ol>
      </>}
    </Mod>
  );
}
