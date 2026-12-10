// The messages that go with a link: Bâb's own, or the ones a workspace saved. Their gaps ({nombre},
// {enlace}…) are filled here; English gaps ({name}, {link}…) work too.
import { getLang, L } from './i18n';

export type TplKind = 'link' | 'pin' | 'share' | 'pass';
export type Tpl = { id: string; kind: TplKind; name: string; body: string; isDefault: boolean };
export const TPL_KINDS: TplKind[] = ['link', 'pin', 'share', 'pass'];
export const kindName = (k: TplKind) => ({ link: L('Enlace', 'Link'), pin: 'PIN', share: L('Compartir', 'Share'), pass: L('Pasar', 'Pass') })[k];

/** Same text as BASE_TEMPLATES in rules.ts / bab.php: shown in English when the page is. */
const BASE_ES: Record<TplKind, string> = {
  link: 'Hola, {nombre}. Tus tickets: {enlace}\nÁbrelo antes de llegar: así tu ticket abre aunque en la puerta no haya señal.',
  pin: 'Tu PIN: {pin}',
  share: '{de} te comparte su ticket para {evento} · {fecha} {hora}: {enlace}\nEnséñalo en la puerta.',
  pass: '{de} te pasa un ticket para {evento} · {fecha} {hora}. Recógelo aquí: {enlace}\nPon tu nombre y un PIN, y el ticket queda a tu nombre.',
};
const BASE_EN: Record<TplKind, string> = {
  link: 'Hi, {name}. Your tickets: {link}\nOpen it before you arrive, so your ticket opens even with no signal at the door.',
  pin: 'Your PIN: {pin}',
  share: '{from} shares their ticket for {event} · {date} {time}: {link}\nShow it at the door.',
  pass: '{from} passes you a ticket for {event} · {date} {time}. Pick it up here: {link}\nEnter your name and a PIN, and the ticket is yours.',
};
const isBase = (id: string) => id.startsWith('base-');
/** A template's text in the page's language (Bâb's own are translated; a workspace's stay as written). */
export const bodyOf = (t: { id?: string; kind: TplKind; body: string }) => getLang() === 'en' && ((t.id && isBase(t.id)) || t.body === BASE_ES[t.kind]) ? BASE_EN[t.kind] : t.body;
export const nameOf = (t: Tpl) => (isBase(t.id) ? 'Bâb' : t.name);
export const own = (t: Tpl) => !isBase(t.id);

export type Gap = 'nombre' | 'enlace' | 'pin' | 'eventos' | 'de' | 'evento' | 'fecha' | 'hora' | 'lugar' | 'nº';
const EN: Record<Gap, string> = { nombre: 'name', enlace: 'link', pin: 'pin', eventos: 'events', de: 'from', evento: 'event', fecha: 'date', hora: 'time', lugar: 'place', 'nº': 'no' };
const ALIAS: Record<string, Gap> = Object.fromEntries([...Object.keys(EN).map(k => [k, k]), ...Object.entries(EN).map(([k, v]) => [v, k])]);
/** The gaps each kind of message can use, as the page's language writes them. */
export const gapsOf = (k: TplKind): string[] => (({ link: ['nombre', 'enlace', 'eventos'], pin: ['nombre', 'pin'], share: ['de', 'evento', 'fecha', 'hora', 'lugar', 'nº', 'enlace'], pass: ['de', 'evento', 'fecha', 'hora', 'lugar', 'nº', 'enlace'] }) as Record<TplKind, Gap[]>)[k]
  .map(g => `{${getLang() === 'en' ? EN[g] : g}}`);

export type Vals = Partial<Record<Gap, string>>;
export const fill = (body: string, v: Vals) => body.replace(/\{([^{}\s]{1,10})\}/g, (m, k: string) => { const g = ALIAS[k.toLowerCase()]; return g ? v[g] ?? '' : m; });
/** The other way: a message as sent, with its values turned back into gaps (for «Guardar como plantilla»). */
export const unfill = (text: string, v: Vals) => (Object.entries(v) as [Gap, string][]).filter(([, x]) => x && x.length >= 2).sort((a, b) => b[1].length - a[1].length)
  .reduce((t, [g, x]) => t.split(x).join(`{${getLang() === 'en' ? EN[g] : g}}`), text);
