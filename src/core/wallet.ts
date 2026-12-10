// Apple Wallet: one ticket as a PassKit «eventTicket». Pure: the server signs it (with the Pass Type ID certificate,
// which never lives in the repo) and zips it. The PHP twin is php/wallet.php; both must give the same pass.json.
// The pass carries only what the holder sees on the ticket: event, day and time, place, name, Nº and the door's QR.
// Never the PIN, the personal link or the receipt.
import { IDENTITIES } from './identities';

export type WalletConf = { passTypeId: string; teamId: string; utcOffset?: string };
export type WalletTicket = {
  code: string; serial: number; bg: string; redeemedAt: string | null; voidedAt: string | null;
  person: string; org: string;
  event: { name: string; date: string; time: string; place: string };
};

/** The look of the pass: Bâb's black screen with gold, or a client's own identity (its identity.json «wallet»). */
const BAB_LOOK = { bg: 'rgb(20,20,21)', fg: 'rgb(242,242,240)', label: 'rgb(242,169,0)', art: 'bab' };
export const walletLook = (bg: string) => {
  const w = IDENTITIES.find(i => i.id === bg)?.wallet;
  return w ? { ...w, art: bg } : BAB_LOOK;
};

/** Labels are keys; each language folder says them (es.lproj, en.lproj). */
export const WALLET_STRINGS: Record<'es' | 'en', Record<string, string>> = {
  es: { NO: 'Nº', EVENT: 'EVENTO', DATE: 'FECHA', PLACE: 'LUGAR', NAME: 'NOMBRE', STATE: 'ESTADO', REDEEMED: 'CANJEADO', VOIDED: 'ANULADO', CODE: 'CÓDIGO', FROM: 'EMITIDO POR', DOOR: 'En la puerta, enseña el QR. Cada ticket entra una vez.', MORE: 'TU TICKET' },
  en: { NO: 'No.', EVENT: 'EVENT', DATE: 'DATE', PLACE: 'PLACE', NAME: 'NAME', STATE: 'STATUS', REDEEMED: 'REDEEMED', VOIDED: 'VOID', CODE: 'CODE', FROM: 'ISSUED BY', DOOR: 'Show the QR at the door. Each ticket gets in once.', MORE: 'YOUR TICKET' },
};
export const walletStrings = (lang: 'es' | 'en') =>
  Object.entries(WALLET_STRINGS[lang]).map(([k, v]) => `"${k}" = "${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}";`).join('\n') + '\n';

const pad4 = (n: number) => String(n).padStart(4, '0');
/** The event's start where it happens (Puerto Rico by default: no daylight saving), and the morning after at 06:00,
 *  when the night is over and Wallet can grey the pass out. */
function when(e: WalletTicket['event'], off: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return null;
  const t = /^\d{2}:\d{2}$/.test(e.time) ? e.time : '00:00';
  const d = new Date(`${e.date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1);
  return { start: `${e.date}T${t}:00${off}`, end: `${d.toISOString().slice(0, 10)}T06:00:00${off}` };
}

export function walletPass(c: WalletConf, t: WalletTicket, base: string) {
  const look = walletLook(t.bg), w = when(t.event, c.utcOffset ?? '-04:00');
  const state = t.voidedAt ? 'VOIDED' : t.redeemedAt ? 'REDEEMED' : null;
  return {
    formatVersion: 1,
    passTypeIdentifier: c.passTypeId,
    teamIdentifier: c.teamId,
    serialNumber: t.code,
    organizationName: t.org,
    description: `${t.event.name} · Nº ${pad4(t.serial)}`,
    logoText: t.org,
    foregroundColor: look.fg, backgroundColor: look.bg, labelColor: look.label,
    sharingProhibited: true,
    ...(w ? { relevantDate: w.start, expirationDate: w.end } : {}),
    ...(state ? { voided: true } : {}),
    barcodes: [{ format: 'PKBarcodeFormatQR', message: t.code, messageEncoding: 'iso-8859-1', altText: t.code }],
    barcode: { format: 'PKBarcodeFormatQR', message: t.code, messageEncoding: 'iso-8859-1', altText: t.code },
    semantics: {
      eventName: t.event.name,
      ...(w ? { eventStartDate: w.start } : {}),
      ...(t.event.place ? { venueName: t.event.place } : {}),
    },
    eventTicket: {
      headerFields: [{ key: 'serial', label: 'NO', value: pad4(t.serial) }],
      primaryFields: [{ key: 'event', label: 'EVENT', value: t.event.name }],
      secondaryFields: [
        w ? { key: 'date', label: 'DATE', value: w.start, dateStyle: 'PKDateStyleMedium', timeStyle: 'PKDateStyleShort', ignoresTimeZone: true }
          : { key: 'date', label: 'DATE', value: '—' },
        ...(t.event.place ? [{ key: 'place', label: 'PLACE', value: t.event.place }] : []),
      ],
      auxiliaryFields: [
        { key: 'name', label: 'NAME', value: t.person },
        ...(state ? [{ key: 'state', label: 'STATE', value: state }] : []),
      ],
      backFields: [
        { key: 'door', label: 'MORE', value: 'DOOR' },
        { key: 'code', label: 'CODE', value: t.code },
        { key: 'from', label: 'FROM', value: `${t.org} · ${base.replace(/^https?:\/\//, '')}` },
      ],
    },
  };
}

// ── the .pkpass file: a plain zip (stored, no compression), which is all Wallet needs ──
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function zip(files: [string, Uint8Array][]): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const [name, data] of files) {
    const n = enc.encode(name), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true); h.setUint16(26, n.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, n.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true); c.setUint16(36, 0, true);
    c.setUint32(38, 0, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), n, data); central.push(new Uint8Array(c.buffer), n);
    off += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}
