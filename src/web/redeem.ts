// Redeeming a ticket at the door, shared by the camera, the code box and the guest list.
import { api, ApiError, fWhen, pad4 } from './api';
import { playNo, playOk } from './sound';
import { L } from './i18n';
import { enqueue, findTicket, isDown } from './offline';

/** Accepts the code with or without dashes, lowercase, or the QR text. */
export function normCode(raw: string) {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 10 && c.startsWith('BB') ? `BB-${c.slice(2, 6)}-${c.slice(6)}` : raw.trim().toUpperCase();
}

export type Tk = { code: string; h?: string; serial: number; personId: string; eventId: string; redeemedAt: string | null; redeemedBy?: string; voidedAt?: string | null };
type Ctx = { tickets: Tk[]; people: { id: string; name: string }[]; events: { id: string; name: string; date?: string; time?: string; allowOther?: boolean }[]; salt?: string };

/** `saved`: let in without the server; it is on this device and goes up when the server is back.
 *  `t` + `allow`: a ticket of another event that the event at this door accepts, if someone says so. */
export type Outcome = { kind: 'ok' | 'again' | 'none' | 'other' | 'void' | 'error'; code: string; title: string; detail: string; at: number; saved?: boolean; t?: Tk; allow?: boolean; group?: Tk[] };

/** Each answer feels different in the hand, so the door knows without looking or hearing (loud rooms). */
export const BUZZ: Record<Outcome['kind'], number[]> = { ok: [18, 240, 30], again: [70, 50, 70], none: [400], other: [110, 60, 110, 60, 110], void: [260, 90, 260], error: [400] };
const no = (kind: Outcome['kind']) => { playNo(); navigator.vibrate?.(BUZZ[kind]); };

/** No server: the door decides with its own copy (which already has this device's queue in it). */
function local(code: string, t: Tk | undefined, detail: string): Outcome {
  if (!t) { no('none'); return { kind: 'none', code, title: L('No está en la lista', 'Not on the list'), detail: code, at: Date.now() }; }
  if (t.voidedAt) { no('void'); return { kind: 'void', code, title: L('Anulado', 'Void'), detail, at: Date.now() }; }
  if (t.redeemedAt) { no('again'); return { kind: 'again', code, title: L('Ya canjeado', 'Already redeemed'), detail: `${detail} · ${fWhen(t.redeemedAt)}${t.redeemedBy ? ` · ${t.redeemedBy}` : ''}`, at: Date.now() }; }
  enqueue([t]);
  playOk();
  return { kind: 'ok', code, title: L('Canjeado', 'Redeemed'), detail, at: Date.now(), saved: true };
}

/** A scanned or typed code. `only`: the event this door is letting in. `down`: the server is known to be away. */
export async function redeemCode(raw: string, s: Ctx, only = 'all', down = false): Promise<Outcome> {
  const code = normCode(raw);
  return redeemTicket(await findTicket(s.tickets, code, s.salt), code, s, only, down);
}

/** One ticket (from a code or a tap on the list). `force`: «Dejar pasar igual» for a ticket of another event. */
export async function redeemTicket(t: Tk | undefined, code: string, s: Ctx, only = 'all', down = false, force = false): Promise<Outcome> {
  const who = s.people.find(p => p.id === t?.personId)?.name ?? '';
  const ev = s.events.find(e => e.id === t?.eventId);
  const detail = t ? `Nº ${pad4(t.serial)} · ${who} · ${ev?.name ?? ''}` : code;
  if (t && only !== 'all' && t.eventId !== only && !force && !t.voidedAt && !t.redeemedAt) {
    no('other');
    const here = s.events.find(e => e.id === only);
    return { kind: 'other', code, title: L('Otro evento', 'Other event'), detail: `${detail}${ev?.date ? ` · ${fWhen(`${ev.date}T${ev.time || '00:00'}`)}` : ''}`, at: Date.now(), t, allow: !!here?.allowOther };
  }
  // a ticket the server has never been asked about from this page (the copy has no codes) can only go local
  if (down || (t && !t.code)) return local(code, t, detail);
  try {
    const r = await api<{ result: { redeemedAt: string } }>(`/api/admin/tickets/${encodeURIComponent(t?.code ?? code)}/redeem`, { method: 'POST', wait: 4000 });
    playOk();
    return { kind: 'ok', code, title: L('Canjeado', 'Redeemed'), detail: t ? detail : code, at: Date.parse(r.result.redeemedAt) };
  } catch (e) {
    if (isDown(e)) return local(code, t, detail);
    const err = e as ApiError;
    if (err.code === 'voided') { no('void'); return { kind: 'void', code, title: L('Anulado', 'Void'), detail, at: Date.now() }; }
    if (err.code === 'already_redeemed') { no('again'); return { kind: 'again', code, title: L('Ya canjeado', 'Already redeemed'), detail: t?.redeemedAt ? `${detail} · ${fWhen(t.redeemedAt)}${t.redeemedBy ? ` · ${t.redeemedBy}` : ''}` : detail, at: Date.now() }; }
    if (err.code === 'ticket_missing') { no('none'); return { kind: 'none', code, title: L('No existe', 'Not found'), detail: code, at: Date.now() }; }
    no('error');
    return { kind: 'error', code, title: 'Error', detail: err.message, at: Date.now() };
  }
}
