// What a person sees: their link opens a PIN pad, then only their own tickets, live.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, copy, evAt, fDate, nightOf, pad4, poll, share } from './api';
import { bodyOf, fill } from './msgs';
import { SourceLink, Switches, Wordmark } from './brand';
import { Gate, useDoor } from './Gate';
import { L } from './i18n';
import { GhostTicket, QrSheet, Ticket, type TicketData } from './Ticket';
import { setTheme, type Theme } from './theme';
import { useToast } from './Toast';
import { playNo, playOk } from './sound';
import { forgetPerson, isDown, loadPerson, savePerson } from './offline';

type View = { name: string; rev: number; tickets: TicketData[]; msgs?: { share: string; pass: string }; theme?: Theme; wallet?: boolean };

export function Person({ token }: { token: string }) {
  const [stage, setStage] = useState<'load' | 'pin' | 'in' | 'gone'>('load');
  const [code, setCode] = useState('');
  const [first, setFirst] = useState('');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api<{ first: string; signedIn: boolean }>(`/api/p/link/${encodeURIComponent(token)}`)
      .then(r => { setFirst(r.first); setStage(r.signedIn ? 'in' : 'pin'); if (!r.signedIn) forgetPerson(token); })
      .catch((e: ApiError) => {
        // no server: someone who already came in still has their tickets on this phone
        if (isDown(e) && loadPerson(token)) { setStage('in'); return; }
        if (e.code === 'link_unknown') forgetPerson(token);
        setMsg(e.message); setCode(e.code); setStage('gone');
      });
  }, [token]);

  return <>
    <InApp />
    {stage === 'load' ? <div className="center"><Wordmark height={30} boot /></div>
      : stage === 'gone' ? <Gate label={L('Tus tickets', 'Your tickets')}><p className="gate-msg" role="alert">{code === 'link_unknown' ? L('Este enlace no existe o ya no es válido.', 'This link does not exist or is no longer valid.') : msg}</p></Gate>
      : stage === 'pin' ? <Pin token={token} first={first} onIn={() => setStage('in')} />
      : <Tickets token={token} onOut={() => { forgetPerson(token); setStage('pin'); }} />}
  </>;
}

/** Links opened inside Instagram, Facebook, TikTok… live in a browser of their own: what it saves can
 *  vanish and it cannot go on the home screen, so the tickets might not open at the door without signal. */
const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|LinkedInApp|Twitter|Pinterest|GSA\//;
function InApp() {
  const [hide, setHide] = useState(false);
  const [copied, setCopied] = useState(false);
  const ua = navigator.userAgent;
  if (hide || !IN_APP.test(ua)) return null;
  const ios = /iPhone|iPad|iPod/.test(ua);
  const url = location.href;
  const out = ios ? `x-safari-${url}` : `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`;
  return (
    <aside className="inapp" role="note">
      <span className="led" />
      <p>{ios
        ? L('Ábrelo en Safari: aquí dentro tus tickets pueden no quedarse guardados para la puerta.', 'Open this in Safari: in here your tickets may not stay saved for the door.')
        : L('Ábrelo en Chrome: aquí dentro tus tickets pueden no quedarse guardados para la puerta.', 'Open this in Chrome: in here your tickets may not stay saved for the door.')}</p>
      <div className="row">
        <a className="key sm go" href={out}>{ios ? L('Abrir en Safari', 'Open in Safari') : L('Abrir en Chrome', 'Open in Chrome')}</a>
        <button className="key sm" onClick={async () => setCopied(await copy(url))}>{copied ? L('Copiado', 'Copied') : L('Copiar enlace', 'Copy link')}</button>
        <button className="key sm ghost" onClick={() => setHide(true)}>{L('Seguir aquí', 'Stay here')}</button>
      </div>
    </aside>
  );
}

function Pin({ token, first, onIn }: { token: string; first: string; onIn: () => void }) {
  const [opened, open] = useDoor(onIn);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);

  const submit = useCallback(async (p: string) => {
    setBusy(true); setErr('');
    try { await api(`/api/p/link/${encodeURIComponent(token)}/login`, { method: 'POST', body: { pin: p } }); open(); return; }
    catch (e) {
      const x = e as ApiError, left = Number(x.data?.left);
      setErr(x.code === 'pin_wrong' && left
        ? L(`PIN incorrecto · ${left === 1 ? 'queda 1 intento' : `quedan ${left} intentos`}`, `Wrong PIN · ${left === 1 ? '1 try left' : `${left} tries left`}`)
        : x.code === 'locked' ? L('Demasiados intentos. Espera 15 minutos, o pide tu PIN a quien te dio el enlace.', 'Too many tries. Wait 15 minutes, or ask whoever sent you the link for your PIN.')
        : x.message);
      setPin(''); setShake(true); playNo(); setTimeout(() => setShake(false), 450);
    }
    setBusy(false);
  }, [token, open]);

  const press = (d: string) => {
    if (busy || pin.length >= 4) return;
    setErr('');
    const n = pin + d;
    setPin(n);
    if (n.length === 4) submit(n);
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setPin(p => p.slice(0, -1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  return (
    <Gate label={L('Tus tickets', 'Your tickets')} title={first} opened={opened}>
      <div className={`pinscreen${shake ? ' shake' : ''}${pin.length === 4 && !err ? ' full' : ''}`} aria-label={L(`PIN, ${pin.length} de 4`, `PIN, ${pin.length} of 4`)}>
        {[0, 1, 2, 3].map(i => <i key={i} className={i < pin.length ? 'on' : ''}>{i < pin.length ? '●' : '·'}</i>)}
      </div>
      <div className="pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} className="key" onClick={() => press(d)} disabled={busy}>{d}</button>)}
        <span />
        <button className="key" onClick={() => press('0')} disabled={busy}>0</button>
        <button className="key ghost" onClick={() => setPin(p => p.slice(0, -1))} aria-label={L('Borrar', 'Delete')}>{L('Borrar', 'Delete')}</button>
      </div>
      {err && <div className="err" role="alert">{err}</div>}
    </Gate>
  );
}

function Tickets({ token, onOut }: { token: string; onOut: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [live, setLive] = useState(true);
  const [toast, show] = useToast();
  const rev = useRef(-1);
  const prev = useRef<Map<string, string | null>>(new Map());
  const [open, setOpen] = useState<{ code: string; el: HTMLElement } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  // just picked up a passed ticket: this is now their link, worth keeping
  const [fresh, setFresh] = useState(() => { try { return !!sessionStorage.getItem(`bab-new-${token}`); } catch { return false; } });
  const openRef = useRef<string | null>(null);
  openRef.current = open?.code ?? null;

  useEffect(() => poll(async () => {
    try {
      const r = await api<View & { same?: boolean }>(`/api/p/me?rev=${rev.current}`);
      setLive(true);
      if (r.same) return;
      rev.current = r.rev;
      for (const t of r.tickets) {
        if (prev.current.has(t.code) && !prev.current.get(t.code) && t.redeemedAt) { show(`Nº ${pad4(t.serial)} · ${L('canjeado', 'redeemed')}`); if (openRef.current !== t.code) playOk(); }
      }
      prev.current = new Map(r.tickets.map(t => [t.code, t.redeemedAt]));
      setView(r); setTheme(r.theme);
      savePerson(token, { ...r, same: undefined });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onOut();
      else setLive(false);
      // no server: the tickets this phone already had, so the QR still opens at the door
      if (isDown(e)) setView(v => v ?? loadPerson<View>(token));
      throw e;
    }
  }, 3000), [token, onOut, show]);

  const now = Date.now(), tonight = nightOf(now);
  // what changed since this phone last looked: a ticket whose day or time moved is marked until «Entendido»
  const SEEN = `bab-p-seen-${token}`;
  const [seen, setSeen] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(SEEN) || '{}'); } catch { return {}; } });
  const when = (t: TicketData) => `${t.event.date} ${t.event.time}`;
  const moved = new Set(view?.tickets.filter(t => !t.redeemedAt && !t.voidedAt && seen[t.code] && seen[t.code] !== when(t)).map(t => t.code));
  const keep = (all: boolean) => {
    if (!view) return;
    const n = { ...seen };
    for (const t of view.tickets) if (all || !n[t.code]) n[t.code] = when(t);
    setSeen(n);
    try { localStorage.setItem(SEEN, JSON.stringify(n)); } catch { /* private window */ }
  };
  useEffect(() => { if (view && view.tickets.some(t => !seen[t.code])) keep(false); });

  // tonight's valid tickets first, then the ones to come, then the used (or past) and the void
  const rank = (t: TicketData) => { const n = nightOf(evAt(t.event)); return t.voidedAt ? 3 : t.redeemedAt || n < tonight ? 2 : n === tonight ? 0 : 1; };
  const list = view ? [...view.tickets].sort((a, b) => rank(a) - rank(b) || (a.event.date + a.event.time).localeCompare(b.event.date + b.event.time) || a.serial - b.serial) : [];

  // at the door: from three hours before it starts, tonight's ticket opens by itself, once
  const first = list[0];
  const soon = first && rank(first) === 0 && now >= evAt(first.event) - 3 * 3600_000 ? first.code : null;
  useEffect(() => {
    if (!soon) return;
    const AUTO = `bab-p-auto-${soon}`;
    try { if (sessionStorage.getItem(AUTO)) return; } catch { /* fine */ }
    const id = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`.stack .tk[data-code="${soon}"]`);
      if (!el) return;
      try { sessionStorage.setItem(AUTO, '1'); } catch { /* fine */ }
      setOpen(o => o ?? { code: soon, el });
    }, 1300);
    return () => clearTimeout(id);
  }, [soon]);

  if (!view) return <div className="center"><Wordmark height={30} boot /></div>;
  // the events this person still has to go to: where, and into the calendar
  const coming = [...new Map(list.filter(t => rank(t) < 2).map(t => [`${t.event.name}|${t.event.date}|${t.event.time}`, t.event])).values()];
  const mv = list.filter(t => moved.has(t.code));
  return (
    <main className="person enter">
      <header className="who"><b>{view.name}</b><span className="end"><Switches /><Wordmark height={20} live={live} /></span></header>
      {mv.length > 0 && (
        <div className="moved-note" role="alert">
          <span className="led" />
          <p>{[...new Set(mv.map(t => `${t.event.name}: ${fDate(t.event.date)} · ${t.event.time || '—'}`))].map(x => <b key={x}>{x}</b>)}
            <small>{L('Cambió el día o la hora.', 'The day or time changed.')}</small></p>
          <button className="key sm go" onClick={() => keep(true)}>{L('Entendido', 'Got it')}</button>
        </div>
      )}
      {fresh && (
        <div className="moved-note mine" role="status">
          <span className="led" />
          <p><b>{L('Tu enlace', 'Your link')}</b><small>{location.origin}/t/{token}</small></p>
          <div className="row">
            <button className="key sm go" onClick={async () => show((await copy(`${location.origin}/t/${token}`)) ? L('Copiado', 'Copied') : L('No se pudo copiar', 'Could not copy'))}>{L('Copiar', 'Copy')}</button>
            <button className="key sm" onClick={() => { setFresh(false); try { sessionStorage.removeItem(`bab-new-${token}`); } catch { /* fine */ } }}>{L('Entendido', 'Got it')}</button>
          </div>
        </div>
      )}
      <div className="stack">
        {list.length ? list.map((t, k) => [
          <Ticket key={t.code} k={k} t={t} moved={moved.has(t.code)} onOpen={el => setOpen({ code: t.code, el })} />,
          // a valid ticket can go to someone else: shown live («Compartir») or handed over («Pasar»)
          !t.redeemedAt && !t.voidedAt && live && view.msgs ? <Give key={`g-${t.code}`} t={t} me={view.name} msgs={view.msgs} show={show} /> : null,
          // into Apple Wallet: only where Wallet opens it (iPhone, iPad, Safari on a Mac), and only while it can still get in
          !t.redeemedAt && !t.voidedAt && view.wallet && WALLET_HERE ? <WalletKey key={`w-${t.code}`} t={t} /> : null,
        ]) : <GhostTicket />}
      </div>
      {coming.length > 0 && (
        <section className="evstrip" aria-label={L('Tus eventos', 'Your events')}>
          {coming.map(e => (
            <div key={`${e.name}|${e.date}|${e.time}`} className="evrow">
              <div><b>{e.name}</b><span>{fDate(e.date)} · {e.time || '—'}{e.place ? ` · ${e.place}` : ''}</span></div>
              <div className="row">
                <a className="key sm" href={ics(e)} download={`${e.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.ics`}>{L('Calendario', 'Calendar')}</a>
                {e.place && <a className="key sm" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.place)}`} target="_blank" rel="noreferrer">{L('Mapa', 'Map')}</a>}
              </div>
            </div>
          ))}
        </section>
      )}
      <footer className="pfoot"><button className="key sm" onClick={async () => { await api('/api/p/logout', { method: 'POST' }).catch(() => undefined); onOut(); }}><span className="led" />{L('Salir', 'Sign out')}</button><SourceLink /></footer>
      {open && (() => { const t = list.find(x => x.code === open.code); return t ? <QrSheet t={t} from={open.el} onClose={close} /> : null; })()}
      {toast}
    </main>
  );
}

/** Wallet takes a .pkpass on iPhone and iPad (any browser hands it over) and in Safari on a Mac. */
const WALLET_HERE = (() => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    || (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox|OPR/.test(ua));
})();

/** «Añadir a Apple Wallet»: a plain link to the signed pass, which Safari hands to Wallet. */
function WalletKey({ t }: { t: TicketData }) {
  return (
    <a className="wl" href={`/api/p/tickets/${t.code}/wallet`} aria-label={L(`Nº ${pad4(t.serial)} · Añadir a Apple Wallet`, `No. ${pad4(t.serial)} · Add to Apple Wallet`)}>
      <svg viewBox="0 0 28 22" aria-hidden="true">
        <rect x="1" y="1" width="26" height="20" rx="4" fill="#fff" />
        <rect x="3" y="4" width="22" height="4" rx="1.4" fill="#1BADF8" /><rect x="3" y="7" width="22" height="4" rx="1.4" fill="#63DA38" />
        <rect x="3" y="10" width="22" height="4" rx="1.4" fill="#FCC800" /><rect x="3" y="13" width="22" height="4" rx="1.4" fill="#FF3B30" />
        <path d="M1 14h8.5c1 0 1.6.5 2.2 1.4.7 1 1.4 1.6 2.3 1.6s1.6-.6 2.3-1.6c.6-.9 1.2-1.4 2.2-1.4H27v3a4 4 0 0 1-4 4H5a4 4 0 0 1-4-4z" fill="#D9D9D9" />
      </svg>
      <span><small>{L('Añadir a', 'Add to')}</small>Apple Wallet</span>
    </a>
  );
}

/** One event as a calendar file: floating local time (the event is where the phone is), four hours long. */
function ics(e: TicketData['event']) {
  const esc = (v: string) => v.replace(/[\\;,]/g, m => `\\${m}`).replace(/\n/g, '\\n');
  const [h, m] = (e.time || '00:00').split(':');
  const start = `${e.date.replace(/-/g, '')}T${h}${m}00`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Abzu Studio//Bab//ES', 'BEGIN:VEVENT',
    `UID:${start}-${e.name.length}-${e.date}@${location.host}`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${start}`, 'DURATION:PT4H', `SUMMARY:${esc(e.name)}`, ...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
    `URL:${location.href}`, 'END:VEVENT', 'END:VCALENDAR'];
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines.join('\r\n'))}`;
}

/** «Compartir»: a link that shows this ticket live, which the holder can take back. «Pasar»: a link that hands
 *  it over once; until someone picks it up it stays theirs, and they can cancel it. */
function Give({ t, me, msgs, show }: { t: TicketData; me: string; msgs: { share: string; pass: string }; show: (m: string, bad?: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const vals = (link: string) => ({ de: me.split(' ')[0], evento: t.event.name, fecha: fDate(t.event.date), hora: t.event.time, lugar: t.event.place ?? '', 'nº': pad4(t.serial), enlace: link });
  const go = async (kind: 'share' | 'pass', on: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ token: string | null }>(`/api/p/tickets/${t.code}/${kind}`, { method: 'POST', body: { on } });
      if (on && r.token) {
        const text = fill(bodyOf({ kind, body: msgs[kind] }), vals(`${location.origin}/${kind === 'share' ? 's' : 'r'}/${r.token}`));
        const s = await share(text);
        if (s === 'copied') show(L('Copiado', 'Copied'));
      } else if (!on) show(kind === 'share' ? L(`Nº ${pad4(t.serial)} · enlace quitado`, `Nº ${pad4(t.serial)} · link taken back`) : L(`Nº ${pad4(t.serial)} · ya no se pasa`, `Nº ${pad4(t.serial)} · no longer passed`));
    } catch (e) { show((e as ApiError).message, true); }
    setBusy(false);
  };
  return (
    <div className="give" aria-label={L(`Nº ${pad4(t.serial)} para otra persona`, `Nº ${pad4(t.serial)} for someone else`)}>
      <div className={`gv${t.shareToken ? ' on' : ''}`}>
        <button className="key sm" disabled={busy} onClick={() => go('share', true)}><span className={`led${t.shareToken ? ' on' : ''}`} />{t.shareToken ? L('Compartido', 'Shared') : L('Compartir', 'Share')}</button>
        {t.shareToken && <button className="key sm ghost" disabled={busy} onClick={() => go('share', false)}>{L('Quitar', 'Take back')}</button>}
      </div>
      <div className={`gv${t.passToken ? ' on' : ''}`}>
        <button className="key sm" disabled={busy} onClick={() => go('pass', true)}><span className={`led${t.passToken ? ' on' : ''}`} />{t.passToken ? L('Pasando', 'Passing') : L('Pasar', 'Pass')}</button>
        {t.passToken && <button className="key sm ghost" disabled={busy} onClick={() => go('pass', false)}>{L('Cancelar', 'Cancel')}</button>}
      </div>
    </div>
  );
}
