// The two links a person sends from their tickets:
//  /s/<enlace> · «Compartir»: that one ticket, live, no PIN (the holder can take the link back).
//  /r/<enlace> · «Pasar»: who passes it and for what; whoever opens it picks it up with a name and a PIN,
//                or adds it to the tickets already open on this phone. Then it is theirs, and the link is used.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, fDate, pad4, poll } from './api';
import { Switches, Wordmark } from './brand';
import { Gate, useDoor } from './Gate';
import { L } from './i18n';
import { QrSheet, Ticket, type TicketData } from './Ticket';
import { setTheme, type Theme } from './theme';
import { playNo } from './sound';

type Shared = { rev: number; from: string; ticket: TicketData; theme?: Theme };

export function SharedTicket({ token }: { token: string }) {
  const [v, setV] = useState<Shared | null>(null);
  const [gone, setGone] = useState('');
  const [live, setLive] = useState(true);
  const [open, setOpen] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const rev = useRef(-1);
  useEffect(() => poll(async () => {
    try {
      const r = await api<Shared & { same?: boolean }>(`/api/s/${encodeURIComponent(token)}?rev=${rev.current}`);
      setLive(true);
      if (r.same) return;
      rev.current = r.rev; setV(r); setTheme(r.theme);
    } catch (e) {
      if ((e as ApiError).code === 'link_unknown') { setGone((e as ApiError).message); setV(null); } else setLive(false);
      throw e;
    }
  }, 3000), [token]);
  if (gone) return <Gate label="Ticket"><p className="gate-msg" role="alert">{gone}</p></Gate>;
  if (!v) return <div className="center"><Wordmark height={30} boot /></div>;
  return (
    <main className="person enter">
      <header className="who"><span className="from"><small>{L('De', 'From')}</small><b>{v.from}</b></span><span className="end"><Switches /><Wordmark height={20} live={live} /></span></header>
      <div className="stack"><Ticket k={0} t={v.ticket} onOpen={setOpen} /></div>
      {open && <QrSheet t={v.ticket} from={open} onClose={close} />}
    </main>
  );
}

type Passed = { from: string; serial: number; event: { name: string; date: string; time: string; place: string }; mine: boolean; me: string | null; theme?: Theme };

export function TakeTicket({ token }: { token: string }) {
  const [v, setV] = useState<Passed | null>(null);
  const [gone, setGone] = useState('');
  const [other, setOther] = useState(false); // someone else is signed in on this phone
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const dest = useRef('');
  const [opened, open] = useDoor(() => location.replace(dest.current));
  useEffect(() => { api<Passed>(`/api/r/${encodeURIComponent(token)}`).then(p => { setV(p); setTheme(p.theme); }).catch((e: ApiError) => setGone(e.message)); }, [token]);
  const take = async (body: object) => {
    setBusy(true); setErr('');
    try {
      const r = await api<{ token: string }>(`/api/r/${encodeURIComponent(token)}/claim`, { method: 'POST', body });
      try { sessionStorage.setItem(`bab-new-${r.token}`, '1'); } catch { /* fine */ }
      dest.current = `/t/${r.token}`;
      open();
    } catch (e) { setErr((e as ApiError).message); playNo(); setBusy(false); }
  };
  if (gone) return <Gate label="Ticket"><p className="gate-msg" role="alert">{gone}</p></Gate>;
  if (!v) return <div className="center"><Wordmark height={30} boot /></div>;
  const ev = `${v.event.name} · ${fDate(v.event.date)} · ${v.event.time}`;
  return (
    <Gate label={L(`${v.from} te pasa un ticket`, `${v.from} passes you a ticket`)} title={`Nº ${pad4(v.serial)}`} opened={opened}>
      <p className="gate-ev"><b>{v.event.name}</b><span>{fDate(v.event.date)} · {v.event.time}{v.event.place ? ` · ${v.event.place}` : ''}</span></p>
      {v.mine ? <p className="gate-msg" role="status">{L('Este ticket es tuyo. Envía el enlace a quien vaya.', 'This ticket is yours. Send the link to whoever is going.')}</p>
        : v.me && !other ? <div className="form gate-form">
          <button className="key go" disabled={busy} onClick={() => take({ mine: true })}><span className="led" />{L(`Añadir a mis tickets · ${v.me}`, `Add to my tickets · ${v.me}`)}</button>
          <button className="key ghost" onClick={() => setOther(true)}>{L(`No soy ${v.me.split(' ')[0]}`, `I am not ${v.me.split(' ')[0]}`)}</button>
        </div>
        : <form className="form gate-form" onSubmit={(e: FormEvent) => { e.preventDefault(); take({ name, pin }); }} aria-label={ev}>
          <label className="fld grow"><span>{L('Tu nombre y apellido', 'Your full name')}</span><input id="tk-name" required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} autoComplete="name" autoFocus /></label>
          <label className="fld grow"><span>{L('Elige un PIN de 4 cifras', 'Choose a 4-digit PIN')}</span><input id="tk-pin" required inputMode="numeric" pattern="\d{4}" maxLength={4} type="password" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} autoComplete="new-password" /></label>
          <button className="key go" type="submit" disabled={busy}><span className="led" />{L('Recoger', 'Pick up')}</button>
        </form>}
      {err && <div className="err" role="alert">{err}</div>}
    </Gate>
  );
}
