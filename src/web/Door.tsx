// Panel de control (Dashboard): the door, on its own. Once the admin has created the events,
// people and tickets, the door can run the whole night without anyone in /admin:
//  · the event follows the clock (Auto), so a panel left open moves on to the next event by itself;
//  · Canjear: camera (with light where the phone has one), the answer in big, the code by hand;
//  · Lista: the guest list for the event, by person, pending first, with «all» for a group;
//  · Actividad: how the night is going, every event, and who let whom in.
// Several doors can work at once: every redemption carries the door that did it (its own name when it
// was set up with «Preparar puerta»).
// The phone stays awake while the camera is on, every answer flashes the whole screen and buzzes its
// own way, and «Comprobar» runs the one-minute check before the doors open.
// Only what the door needs: no receipts, backgrounds, links, PINs or accounts (the server does not
// even send them to a door account).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, evAt, fDate, hhmm, nightOf, pad4 } from './api';
import { Switches, Wordmark } from './brand';
import { Count } from './Gate';
import { L } from './i18n';
import { Scanner } from './Scan';
import { DateMark, Pick, PilotMark } from './Pick';
import { autoEvent, nameMatch } from './door-rules';
import { BUZZ, redeemCode, redeemTicket, type Outcome, type Tk as Ticket } from './redeem';
import { playNo, playOk } from './sound';
import { clearClashes, dequeue, enqueue, forgetDoor, isDown, loadDoor, settle, useClashes, useQueue, withQueue, type Clash, type Queued } from './offline';

type Ev = { id: string; name: string; date: string; time: string; allowOther?: boolean };
type Tk = Ticket & { queued?: boolean };
export type DoorState = {
  events: Ev[];
  people: { id: string; name: string }[];
  tickets: Tk[];
  me: { name: string; role: 'admin' | 'editor' | 'puerta'; door?: string };
  salt?: string; // set when the panel opened from this device's copy (fingerprints, no codes)
};
type Run = <T>(path: string, method: string, body?: unknown, ok?: string) => Promise<T | undefined>;

/** A destructive key: the first press arms it, the second within 3 s does it. */
export function Confirm({ label, onYes, sm = true }: { label: string; onYes: () => void; sm?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  // armed: a fuse burns down under the key for the 3 seconds it stays armed
  return <button className={`key warn${sm ? ' sm' : ''}${armed ? ' armed' : ''}`} onClick={() => (armed ? (setArmed(false), onYes()) : setArmed(true))}><span className="led" />{armed ? L('¿Seguro?', 'Sure?') : label}</button>;
}

const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const EV_KEY = 'bab-door-ev', CAM_KEY = 'bab-door-cam', TAB_KEY = 'bab-door-tab', CHECK_KEY = 'bab-door-check';
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* no storage */ } } };
const at = evAt;

/** Keeps the screen on (the camera stops when a phone locks itself). Taken again when the page comes back. */
function useAwake(on: boolean) {
  useEffect(() => {
    const W = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!on || !W) return;
    let lock: { release: () => Promise<void> } | null = null, gone = false;
    const take = () => { if (document.visibilityState === 'visible') W.request('screen').then(l => { if (gone) l.release(); else lock = l; }).catch(() => undefined); };
    take();
    document.addEventListener('visibilitychange', take);
    return () => { gone = true; document.removeEventListener('visibilitychange', take); lock?.release().catch(() => undefined); };
  }, [on]);
}

type Battery = { level: number; charging: boolean };
/** The phone's battery, where the browser tells (Chrome on Android; not Safari). */
function useBattery(): Battery | null {
  const [b, setB] = useState<Battery | null>(null);
  useEffect(() => {
    const get = (navigator as Navigator & { getBattery?: () => Promise<EventTarget & Battery> }).getBattery;
    if (!get) return;
    let bat: (EventTarget & Battery) | null = null;
    const up = () => bat && setB({ level: bat.level, charging: bat.charging });
    get.call(navigator).then(x => { bat = x; up(); x.addEventListener('levelchange', up); x.addEventListener('chargingchange', up); }).catch(() => undefined);
    return () => { bat?.removeEventListener('levelchange', up); bat?.removeEventListener('chargingchange', up); };
  }, []);
  return b;
}

type Tab = 'scan' | 'list' | 'act';
const TABS: Tab[] = ['scan', 'list', 'act'];

export function Door({ s: server, live, run, refresh, onOut }: { s: DoorState; live: boolean; run: Run; refresh: () => void; onOut: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  // what the door works with: the server's list plus the redemptions this device still has to send
  const queue = useQueue();
  const clashes = useClashes();
  const s = useMemo(() => withQueue(server, queue), [server, queue]);
  const me = s.me.door || s.me.name || (s.me as { user?: string }).user || '';

  // the server is back: the queue goes up in one write, and anything another door got first is shown
  const syncing = useRef(false);
  useEffect(() => {
    if (!live || !queue.length || syncing.current) return;
    syncing.current = true;
    const items: Queued[] = queue.slice(0, 500);
    api<{ result: { code: string; serial?: number; r: 'done' | 'taken' | 'missing' | 'void'; redeemedAt?: string | null; redeemedBy?: string }[] }>('/api/admin/redeem-sync', { method: 'POST', body: { items } })
      .then(r => {
        const clash: Clash[] = r.result.filter(x => x.r === 'missing' || x.r === 'void' || (x.r === 'taken' && x.redeemedBy !== me)).map(x => {
          const t = server.tickets.find(y => (x.serial ? y.serial === x.serial : y.code === x.code));
          return { code: x.code, serial: x.serial ?? t?.serial ?? 0, who: server.people.find(p => p.id === t?.personId)?.name ?? '', r: x.r as Clash['r'], redeemedAt: x.redeemedAt, redeemedBy: x.redeemedBy };
        });
        settle(items, clash);
        if (clash.length) playNo();
        refresh();
      })
      .catch(() => undefined) // still down: it stays on the device and goes up on the next answer
      .finally(() => { syncing.current = false; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, queue, server]);
  const evs = useMemo(() => [...s.events].sort((a, b) => at(a) - at(b)), [s.events]);
  // 'auto' follows the clock; re-checked every minute so a panel left open moves on by itself
  const [pick, setPickRaw] = useState(() => { const v = store.get(EV_KEY); return v && (v === 'auto' || v === 'all' || s.events.some(e => e.id === v)) ? v : 'auto'; });
  const setPick = (v: string) => { setPickRaw(v); store.set(EV_KEY, v); };
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(x => x + 1), 30000); return () => clearInterval(t); }, []);
  const autoId = autoEvent(evs);
  const ev = pick === 'auto' ? autoId : pick;

  const [tab, setTabRaw] = useState<Tab>(() => (store.get(TAB_KEY) as Tab) || 'scan');
  const dir = useRef(0); // the next pane slides in from the side of the tab that was pressed
  const setTab = (t: Tab) => { dir.current = TABS.indexOf(t) - TABS.indexOf(tab); setTabRaw(t); store.set(TAB_KEY, t); };
  const [cam, setCamRaw] = useState(() => store.get(CAM_KEY) !== '0');
  const setCam = (v: boolean) => { setCamRaw(v); store.set(CAM_KEY, v ? '1' : '0'); };
  const [res, setRes] = useState<Outcome | null>(null);
  const busy = useRef(false);
  useAwake(cam && tab === 'scan');
  const battery = useBattery();
  const low = !!battery && !battery.charging && battery.level <= 0.2;
  // the one-minute check: on its own the first time this device opens the panel each night
  const [check, setCheck] = useState(() => store.get(CHECK_KEY) !== nightOf(Date.now()));
  const closeCheck = () => { store.set(CHECK_KEY, nightOf(Date.now())); setCheck(false); };

  const name = (id: string) => s.people.find(p => p.id === id)?.name ?? '—';
  const evName = (id: string) => s.events.find(e => e.id === id)?.name ?? '—';
  // anulados stay out of the counts and the list (scanning one still says «Anulado»)
  const pool = s.tickets.filter(t => !t.voidedAt && (ev === 'all' || t.eventId === ev));
  const done = pool.filter(t => t.redeemedAt).length;
  const pct = pool.length ? (done / pool.length) * 100 : 0;
  const recent = pool.filter(t => t.redeemedAt).sort((a, b) => b.redeemedAt!.localeCompare(a.redeemedAt!));
  const down = !live || !!server.salt;

  const go = useCallback(async (raw: string) => {
    if (!raw.trim() || busy.current) return;
    busy.current = true;
    const r = await redeemCode(raw, s, ev, down);
    busy.current = false;
    setRes(r);
    refresh();
  }, [s, ev, down, refresh]);
  /** A tap on a Nº in the list, or «Dejar pasar igual» (force) for a ticket of another event. */
  const goTicket = useCallback(async (t: Tk, force = false) => {
    if (busy.current) return;
    busy.current = true;
    const r = await redeemTicket(t, t.code, s, ev, down, force);
    busy.current = false;
    setRes(r);
    refresh();
  }, [s, ev, down, refresh]);

  /** A group arriving together: the tickets picked from one person, in one go. */
  const goMany = useCallback(async (tks: Tk[]) => {
    if (busy.current || !tks.length) return;
    busy.current = true;
    const who = name(tks[0].personId);
    const detail = `${who} · ${tks.map(t => `Nº ${pad4(t.serial)}`).join(' · ')}`;
    // no server: the group goes in on this device's word, and up later
    const keep = () => { enqueue(tks); playOk(); setRes({ kind: 'ok', code: '', title: L(`${tks.length} dentro`, `${tks.length} in`), detail, at: Date.now(), saved: true, group: tks }); };
    if (down || tks.some(t => !t.code)) keep();
    else try {
      const r = await api<{ result: { done: string[]; skipped: string[] } }>('/api/admin/redeem-many', { method: 'POST', body: { codes: tks.map(t => t.code) }, wait: 4000 });
      const n = r.result.done.length;
      if (n) playOk(); else { playNo(); navigator.vibrate?.(BUZZ.again); }
      setRes({ kind: n ? 'ok' : 'again', code: tks.map(t => pad4(t.serial)).join(' · '), title: n ? L(`${n} dentro`, `${n} in`) : L('Ya canjeado', 'Already redeemed'), detail, at: Date.now(), group: tks.filter(t => r.result.done.includes(t.code)) });
    } catch (e) {
      if (isDown(e)) keep();
      else { playNo(); setRes({ kind: 'error', code: '', title: 'Error', detail: (e as ApiError).message, at: Date.now() }); }
    }
    busy.current = false;
    refresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, down, refresh]);
  /** «Deshacer» for a whole group: queued ones leave the device, the rest are undone on the server. */
  const undoGroup = useCallback(async (tks: Tk[]) => {
    for (const t of tks) {
      if (queue.some(q => (q.serial ? q.serial === t.serial : q.code === t.code))) dequeue(t);
      else if (t.code) await run(`/api/admin/tickets/${t.code}/unredeem`, 'POST');
    }
    setRes(null);
    refresh();
  }, [queue, run, refresh]);
  const actions = { force: (t: Tk) => goTicket(t, true), undo: undoGroup };

  const full = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); else root.current?.requestFullscreen?.().catch(() => undefined); };
  const editor = s.me.role !== 'puerta';
  // the List badge counts people still to come in (the list is by person), so badge + «n / m personas» add up
  const pending = new Set(pool.filter(t => !t.redeemedAt).map(t => t.personId)).size;

  return (
    <div className="door enter" ref={root}>
      {res && Date.now() - res.at < 2000 && <div className={`dflash ${res.kind}`} key={`f${res.at}`} aria-hidden="true" />}
      <header className="top">
        <div className="left"><Wordmark height={24} live={live} /><span className="ptitle">{L('Panel de control', 'Dashboard')}</span><span className="tag">{s.me.door || s.me.name}</span>
          {low && <span className="tag dbat" role="status"><span className="led" />{L(`Batería ${Math.round(battery!.level * 100)} %`, `Battery ${Math.round(battery!.level * 100)} %`)}</span>}</div>
        <div className="left">
          <Switches />
          <button className="key sm" onClick={() => setCheck(true)}><span className="led" />{L('Comprobar', 'Check')}</button>
          {editor && <a className="key sm" href="/admin"><span className="led" />Admin</a>}
          <button className="key sm dfull" onClick={full}><span className="led" />{L('Pantalla completa', 'Full screen')}</button>
          {/* signing out would lose what this device has not sent yet, so it waits for the queue */}
          <button className="key sm" disabled={queue.length > 0} title={queue.length ? L('Antes tienen que subir los canjes de este dispositivo', 'This device has redemptions to send first') : undefined} onClick={async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => undefined); forgetDoor(); onOut(); }}><span className="led" />{L('Salir', 'Sign out')}</button>
        </div>
      </header>

      {/* which door: the event (following the clock unless someone picks one), and how many are in */}
      <div className={`screen dbar${live ? '' : ' down'}`}>
        <div className="dev"><span>{L('Evento', 'Event')}{!live
          ? <em>{L('Sin servidor · la puerta sigue con la lista de este dispositivo', 'No server · the door carries on with this device\'s list')}{queue.length ? L(` · ${queue.length} por subir`, ` · ${queue.length} to send`) : ''}</em>
          : queue.length > 0 && <em className="up">{L(`Subiendo ${queue.length}…`, `Sending ${queue.length}…`)}</em>}</span>
          <Pick tone="screen" className="lg" label={L('Evento', 'Event')} value={pick} onChange={setPick} options={[
            { value: 'auto', label: autoId === 'all' ? L('Auto · todos', 'Auto · all') : evName(autoId), detail: L('Auto · sigue al reloj', 'Auto · follows the clock'), lead: <PilotMark lit /> },
            ...evs.map(e => ({ value: e.id, label: e.name, detail: `${fDate(e.date).replace(/ \d{4}$/, '')} · ${e.time}`, lead: <DateMark date={e.date} /> })),
            { value: 'all', label: L('Todos los eventos', 'All events'), lead: <PilotMark /> },
          ]} />
        </div>
        <div className="dcount" aria-label={L(`${done} de ${pool.length} dentro`, `${done} of ${pool.length} in`)}>
          <b><Count n={done} /></b><span>/ {pool.length}</span>
        </div>
        <div className="abar dprog"><i style={{ width: `${pct}%` }} /></div>
      </div>

      {clashes.length > 0 && <Clashes list={clashes} />}
      {check && <Check live={live} queue={queue.length} ev={ev === 'all' ? null : s.events.find(e => e.id === ev) ?? null} battery={battery} onCam={() => { setCam(true); setTab('scan'); }} onClose={closeCheck} />}

      <nav className="dtabs" role="tablist" aria-label={L('Panel', 'Panel')}>
        {([['scan', L('Canjear', 'Redeem'), null], ['list', L('Lista', 'List'), pending], ['act', L('Actividad', 'Activity'), null]] as const).map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className="dtab" onClick={() => setTab(k)}><span className="led" />{label}{n !== null && <i>{n}</i>}</button>
        ))}
      </nav>

      <div className={`dpane${dir.current > 0 ? ' fwd' : dir.current < 0 ? ' back' : ''}`} key={tab}>
      {tab === 'scan' && <div className="dgrid">
        <section className="mod dscan" aria-label={L('Canjear', 'Redeem')}>
          <div className="modhead"><h2>{L('Canjear', 'Redeem')}</h2>
            <button className="key sm" aria-pressed={cam} onClick={() => setCam(!cam)}><span className={`led${cam ? ' on' : ''}`} />{L('Cámara', 'Camera')}</button>
          </div>
          {cam && <Scanner onCode={go} />}
          <Result res={res} live={live} actions={actions} />
          <CodeBox onCode={go} />
        </section>
        <section className="mod drecent" aria-label={L('Últimos', 'Latest')}>
          <div className="modhead"><h2>{L('Últimos', 'Latest')}</h2></div>
          <Latest list={recent.slice(0, 10)} name={name} evName={ev === 'all' ? evName : undefined} run={run} live={live} />
        </section>
      </div>}

      {tab === 'list' && <Guests pool={pool} name={name} evName={ev === 'all' ? evName : undefined} res={res} goTicket={goTicket} goMany={goMany} actions={actions} />}

      {tab === 'act' && <Activity s={s} evs={evs} current={ev} name={name} evName={evName} />}
      </div>
    </div>
  );
}

/** What came back when the queue went up: tickets another door had let in first, or unknown codes. */
function Clashes({ list }: { list: Clash[] }) {
  return (
    <div className="dclash" role="alert">
      <div className="modhead"><h2>{L('Al subir los canjes', 'When the redemptions went up')}</h2><button className="key sm" onClick={clearClashes}><span className="led" />{L('Entendido', 'Got it')}</button></div>
      <ol>
        {list.map(c => <li key={c.code + (c.redeemedAt ?? '')}>
          <b>{c.serial ? pad4(c.serial) : c.code}</b>
          <span>{c.who && <strong>{c.who}</strong>}{c.r === 'taken'
            ? L(`ya lo había canjeado ${c.redeemedBy ?? 'otra puerta'}${c.redeemedAt ? ` a las ${hhmm(c.redeemedAt)}` : ''}`, `${c.redeemedBy ?? 'another door'} had already redeemed it${c.redeemedAt ? ` at ${hhmm(c.redeemedAt)}` : ''}`)
            : c.r === 'void' ? L('estaba anulado', 'was void') : L('ya no existe en el servidor', 'no longer exists on the server')}</span>
        </li>)}
      </ol>
    </div>
  );
}

type Actions = { force: (t: Tk) => void; undo: (tks: Tk[]) => void };
/** What can be done about an answer: let in a ticket of another event the event here accepts, or undo a group. */
function ResKeys({ res, actions }: { res: Outcome; actions: Actions }) {
  if (res.kind === 'other' && res.allow && res.t) return <div className="reskeys"><button className="key go" onClick={() => actions.force(res.t as Tk)}><span className="led" />{L('Dejar pasar igual', 'Let in anyway')}</button></div>;
  if (res.kind === 'ok' && res.group && res.group.length > 1) return <div className="reskeys"><Confirm sm={false} label={L(`Deshacer · ${res.group.length}`, `Undo · ${res.group.length}`)} onYes={() => actions.undo(res.group as Tk[])} /></div>;
  return null;
}

function Result({ res, live, actions }: { res: Outcome | null; live: boolean; actions: Actions }) {
  const fresh = res && Date.now() - res.at < 6000;
  return (
    <div className={`kres ${res ? res.kind : 'idle'}${fresh ? ' fresh' : ''}`} key={res?.at ?? 0} role="status" aria-live="assertive">
      {res ? <><strong>{res.title}</strong><span>{res.detail}</span>{res.kind !== 'ok' && res.code && <code>{res.code}</code>}{res.saved && <small className="saved">{L('Guardado en este dispositivo · se sube solo', 'Kept on this device · it goes up on its own')}</small>}<ResKeys res={res} actions={actions} /></> : <Wordmark height={44} live={live} />}
    </div>
  );
}

/** The one-minute check before the doors open. Each line lights gold when it is ready, raspberry when not. */
function Check({ live, queue, ev, battery, onCam, onClose }: { live: boolean; queue: number; ev: Ev | null; battery: Battery | null; onCam: () => void; onClose: () => void }) {
  const copy = loadDoor();
  const [cam, setCam] = useState<'granted' | 'denied' | 'prompt' | ''>('');
  const [heard, setHeard] = useState(false);
  useEffect(() => {
    navigator.permissions?.query({ name: 'camera' as PermissionName }).then(p => { setCam(p.state as typeof cam); p.onchange = () => setCam(p.state as typeof cam); }).catch(() => undefined);
  }, []);
  const tonight = ev && nightOf(evAt(ev)) === nightOf(Date.now());
  const fresh = copy && Date.now() - Date.parse(copy.savedAt) < 12 * 3600_000;
  const awake = 'wakeLock' in navigator;
  const rows: [boolean, string, string, React.ReactNode?][] = [
    [!!fresh, L('Lista en este teléfono', 'List on this phone'), copy ? `${copy.tickets.length} tickets · ${hhmm(copy.savedAt)}` : L('Sin guardar: abre el panel con conexión', 'Not saved: open the panel online')],
    [live, L('Servidor', 'Server'), live ? (queue ? L(`${queue} por subir`, `${queue} to send`) : L('Responde', 'Answering')) : L('Sin respuesta · la puerta sigue con la lista', 'No answer · the door carries on with the list')],
    [cam === 'granted', L('Cámara', 'Camera'), cam === 'granted' ? L('Con permiso', 'Allowed') : cam === 'denied' ? L('Sin permiso: actívalo en el navegador', 'Not allowed: turn it on in the browser') : L('Sin probar', 'Not tried'),
      cam !== 'granted' && <button className="key sm" onClick={() => { onCam(); onClose(); }}><span className="led" />{L('Abrir', 'Open')}</button>],
    [heard, L('Sonido', 'Sound'), heard ? L('Se oye', 'Heard') : L('Sube el volumen y pruébalo', 'Turn the volume up and try it'),
      <button className="key sm" onClick={() => { playOk(); setHeard(true); }}><span className="led" />{L('Probar', 'Try')}</button>],
    [!battery || battery.charging || battery.level >= 0.5, L('Batería', 'Battery'), battery ? `${Math.round(battery.level * 100)} %${battery.charging ? L(' · cargando', ' · charging') : ''}` : L('Este navegador no la dice', 'This browser does not tell')],
    [awake, L('Pantalla encendida', 'Screen stays on'), awake ? L('Con la cámara abierta', 'While the camera is open') : L('Este navegador no puede: sube el bloqueo automático', 'This browser cannot: raise auto-lock')],
    [!!tonight, L('Evento', 'Event'), ev ? `${ev.name} · ${fDate(ev.date)} ${ev.time}` : L('Todos los eventos', 'All events')],
  ];
  return (
    <div className="dcheck" role="dialog" aria-label={L('Comprobar la puerta', 'Check the door')}>
      <div className="modhead"><h2>{L('Antes de abrir', 'Before opening')}</h2><button className="key sm" onClick={onClose}><span className="led" />{L('Listo', 'Done')}</button></div>
      <ol>
        {rows.map(([ok, k, v, key], i) => <li key={i} className={ok ? 'ok' : 'no'}><span className="led" /><b>{k}</b><span>{v}</span>{key}</li>)}
      </ol>
    </div>
  );
}

function CodeBox({ onCode }: { onCode: (c: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  return (
    <form className="kform" onSubmit={e => { e.preventDefault(); onCode(code).then(() => setCode('')); }}>
      <input aria-label={L('Código', 'Code')} value={code} onChange={e => setCode(e.target.value)} placeholder="BB-XXXX-XXXX" autoComplete="off" spellCheck={false} />
      <button className="key go" type="submit"><span className="led" />{L('Canjear', 'Redeem')}</button>
    </form>
  );
}

function Latest({ list, name, evName, run, live }: { list: Tk[]; name: (id: string) => string; evName?: (id: string) => string; run: Run; live: boolean }) {
  return (
    <ol className="dlist">
      {list.map((t, i) => (
        <li key={t.code} className={i === 0 && Date.now() - Date.parse(t.redeemedAt!) < 20000 ? 'new' : ''}>
          <b className="dn">{pad4(t.serial)}</b>
          <span className="dw"><strong>{name(t.personId)}</strong><small>{hhmm(t.redeemedAt!)}{t.redeemedBy ? ` · ${t.redeemedBy}` : ''}{evName ? ` · ${evName(t.eventId)}` : ''}</small></span>
          {/* one that never left this device is undone here; one on the server needs the server */}
          {t.queued ? <Confirm label={L('Deshacer', 'Undo')} onYes={() => dequeue(t)} />
            : live && <Confirm label={L('Deshacer', 'Undo')} onYes={() => run(`/api/admin/tickets/${t.code}/unredeem`, 'POST', undefined, L(`Nº ${pad4(t.serial)} · válido otra vez`, `Nº ${pad4(t.serial)} · valid again`))} />}
        </li>
      ))}
      {!list.length && <li className="dnone">0</li>}
    </ol>
  );
}

/** The guest list: one row per person, pending first. Tap a Nº to let that one in; «Todos» picks the whole
 *  group, and anyone who has not arrived yet can be unticked before letting them in. */
function Guests({ pool, name, evName, res, goTicket, goMany, actions }: {
  pool: Tk[]; name: (id: string) => string; evName?: (id: string) => string; res: Outcome | null;
  goTicket: (t: Tk) => Promise<void>; goMany: (t: Tk[]) => Promise<void>; actions: Actions;
}) {
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'pending' | 'in' | 'all'>('pending');
  const [picking, setPicking] = useState<{ pid: string; on: Set<number> } | null>(null);
  const groups = useMemo(() => {
    const by = new Map<string, Tk[]>();
    for (const t of pool) by.set(t.personId, [...(by.get(t.personId) ?? []), t]);
    const k = fold(q.trim()), kc = k.toUpperCase().replace(/[^A-Z0-9]/g, ''), kn = k.replace(/^n[ºo°]?\s*/, '').replace(/^0+/, '');
    return [...by.entries()].map(([pid, tks]) => ({ pid, name: name(pid), tks: tks.sort((a, b) => a.serial - b.serial), left: tks.filter(t => !t.redeemedAt).length }))
      .filter(g => (show === 'all' || (show === 'pending' ? g.left > 0 : g.left < g.tks.length)) &&
        (!k || nameMatch(g.name, q) || g.tks.some(t => (/^\d+$/.test(kn) && String(t.serial) === kn) || (kc.length >= 3 && t.code.replace(/-/g, '').includes(kc)))))
      .sort((a, b) => Number(a.left === 0) - Number(b.left === 0) || a.name.localeCompare(b.name));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, q, show]);
  const people = new Set(pool.map(t => t.personId)).size;
  const inside = people - new Set(pool.filter(t => !t.redeemedAt).map(t => t.personId)).size; // everyone in their group is in
  const fresh = res && Date.now() - res.at < 8000;
  return (
    <section className="mod dguests" aria-label={L('Lista', 'List')}>
      <div className="modhead"><h2>{L('Lista', 'List')}</h2><span className="dppl">{inside} / {people} {L('personas dentro', 'people in')}</span></div>
      {fresh && <div className={`dres ${res!.kind}`} role="status" key={res!.at}><b>{res!.title}</b><span>{res!.detail}</span><ResKeys res={res!} actions={actions} /></div>}
      <input className="dq" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={L('Nombre, Nº o código', 'Name, Nº or code')} aria-label={L('Buscar por nombre, Nº o código', 'Search by name, Nº or code')} autoComplete="off" spellCheck={false} />
      <div className="filters dfil" role="group" aria-label={L('Mostrar', 'Show')}>
        {([['pending', L('Por entrar', 'Not in yet')], ['in', L('Dentro', 'In')], ['all', L('Todos', 'All')]] as const).map(([k, l]) => <button key={k} className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
      </div>
      <ol className="dlist dgl">
        {groups.map(g => {
          const pick = picking?.pid === g.pid ? picking.on : null;
          const open = g.tks.filter(t => !t.redeemedAt);
          const toggle = (n: number) => setPicking(p => { if (!p) return p; const on = new Set(p.on); if (on.has(n)) on.delete(n); else on.add(n); return { ...p, on }; });
          return (
          <li key={g.pid} className={`${g.left ? '' : 'used'}${pick ? ' picking' : ''}`}>
            <span className="dw"><strong>{g.name}</strong>
              <small>{g.tks.length - g.left} / {g.tks.length} {L('dentro', 'in')}{evName ? ` · ${[...new Set(g.tks.map(t => evName(t.eventId)))].join(' · ')}` : ''}</small>
              <span className="dnums">{g.tks.map(t => t.redeemedAt
                ? <span key={t.serial} className="dnum in" title={`${hhmm(t.redeemedAt)}${t.redeemedBy ? ` · ${t.redeemedBy}` : ''}`}>{pad4(t.serial)}<i>{hhmm(t.redeemedAt)}</i></span>
                : pick
                  ? <button key={t.serial} className="dnum pk" aria-pressed={pick.has(t.serial)} onClick={() => toggle(t.serial)}>{pad4(t.serial)}</button>
                  : <button key={t.serial} className="dnum" onClick={() => goTicket(t)} aria-label={L(`Canjear Nº ${pad4(t.serial)}`, `Redeem Nº ${pad4(t.serial)}`)}>{pad4(t.serial)}</button>)}</span>
            </span>
            {g.left > 0 && (pick
              ? <span className="dpick">
                  <button className="key go" disabled={!pick.size} onClick={() => { goMany(open.filter(t => pick.has(t.serial))); setPicking(null); }}><span className="led" />{L(`Dejar pasar · ${pick.size}`, `Let in · ${pick.size}`)}</button>
                  <button className="key" onClick={() => setPicking(null)}><span className="led" />{L('Cancelar', 'Cancel')}</button>
                </span>
              : g.left > 1
                ? <button className="key go" onClick={() => setPicking({ pid: g.pid, on: new Set(open.map(t => t.serial)) })}><span className="led" />{L(`Todos · ${g.left}`, `All · ${g.left}`)}</button>
                : <button className="key go" onClick={() => goTicket(open[0])}><span className="led" />{L('Canjear', 'Redeem')}</button>)}
          </li>
          );
        })}
        {!groups.length && <li className="dnone">0</li>}
      </ol>
    </section>
  );
}

/** How the night is going: every event's bar, and the latest in with the door that let them in. */
export function Activity({ s: all, evs, current, name, evName }: { s: Pick<DoorState, 'tickets'>; evs: Ev[]; current: string; name: (id: string) => string; evName: (id: string) => string }) {
  const s = { tickets: all.tickets.filter(t => !t.voidedAt) }; // anulados are not part of the night
  const used = s.tickets.filter(t => t.redeemedAt).sort((a, b) => b.redeemedAt!.localeCompare(a.redeemedAt!));
  const ago = (iso: string) => { const m = Math.floor((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? L('ahora', 'now') : m < 60 ? L(`hace ${m} min`, `${m} min ago`) : hhmm(iso); };
  const doors = [...new Set(used.map(t => t.redeemedBy).filter(Boolean))] as string[];
  return (
    <div className="dact">
      <div className="aside">
        <div className="aevs">
          {evs.map(e => { const tk = s.tickets.filter(t => t.eventId === e.id), u = tk.filter(t => t.redeemedAt).length; return (
            <div key={e.id} className={`aev${e.id === current ? ' cur' : ''}`}><span>{e.name} <small>{fDate(e.date).replace(/ \d{4}$/, '')} {e.time}</small></span><b>{u}<i>/{tk.length}</i></b><em style={{ width: `${tk.length ? (u / tk.length) * 100 : 0}%` }} /></div>
          ); })}
        </div>
        {doors.length > 1 && <div className="anums">
          {doors.map(d => <div key={d}><span>{d}</span><strong>{used.filter(t => t.redeemedBy === d).length}</strong></div>)}
        </div>}
      </div>
      <ol className="afeed" aria-live="polite">
        {used.slice(0, 40).map((t, i) => (
          <li key={t.code} className={i === 0 && Date.now() - Date.parse(t.redeemedAt!) < 20000 ? 'new' : ''}>
            <span className="anum">{pad4(t.serial)}</span>
            <span className="awho"><b>{name(t.personId)}</b><small>{evName(t.eventId)}{t.redeemedBy ? ` · ${t.redeemedBy}` : ''}</small></span>
            <span className="atime"><b>{hhmm(t.redeemedAt!)}</b><small>{ago(t.redeemedAt!)}</small></span>
          </li>
        ))}
        {!used.length && <li className="aempty">0</li>}
      </ol>
    </div>
  );
}
