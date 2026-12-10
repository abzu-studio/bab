import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, walletPass, walletStrings, zip } from '../src/core/wallet';

const conf = { passTypeId: 'pass.com.abzustudio.bab', teamId: 'TEAM123456' };
const t = { code: 'BB-ABCD-EFGH', serial: 7, bg: 'muestra', redeemedAt: null, voidedAt: null, person: 'Lucía Mora', org: 'Muestra',
  event: { name: 'Gala de honor', date: '2026-12-31', time: '21:00', place: 'Teatro La Perla, Ponce' } };

describe('Apple Wallet pass', () => {
  it('is an event ticket with the door QR, the event, and the identity colours', () => {
    const p = walletPass(conf, t, 'https://tickets.example.com');
    expect(p.serialNumber).toBe('BB-ABCD-EFGH');
    expect(p.barcodes[0]).toMatchObject({ format: 'PKBarcodeFormatQR', message: 'BB-ABCD-EFGH' });
    expect(p.relevantDate).toBe('2026-12-31T21:00:00-04:00');
    expect(p.expirationDate).toBe('2027-01-01T06:00:00-04:00'); // the morning after, across the new year
    expect(p.backgroundColor).toBe('rgb(12,48,84)');
    expect(p.eventTicket.headerFields[0].value).toBe('0007');
    expect(p.eventTicket.secondaryFields.map(f => f.key)).toEqual(['date', 'place']);
    expect(p).not.toHaveProperty('voided');
    expect(JSON.stringify(p)).not.toMatch(/pin|token|receipt/i);
  });
  it('a redeemed or voided ticket is a void pass that says so', () => {
    const r = walletPass(conf, { ...t, redeemedAt: '2026-12-31T21:05:00Z' }, 'x');
    expect(r.voided).toBe(true);
    expect(r.eventTicket.auxiliaryFields[1].value).toBe('REDEEMED');
    expect(walletPass(conf, { ...t, voidedAt: '2026-12-01T00:00:00Z' }, 'x').eventTicket.auxiliaryFields[1].value).toBe('VOIDED');
  });
  it('without a date there is no relevant date, and Bâb looks black and gold', () => {
    const p = walletPass(conf, { ...t, bg: 'ondas', event: { ...t.event, date: '', place: '' } }, 'x');
    expect(p).not.toHaveProperty('relevantDate');
    expect(p.labelColor).toBe('rgb(242,169,0)');
    expect(p.eventTicket.secondaryFields).toHaveLength(1);
  });
  it('labels come in both languages', () => {
    expect(walletStrings('es')).toContain('"REDEEMED" = "CANJEADO";');
    expect(walletStrings('en')).toContain('"NO" = "No.";');
  });
  it('the zip opens with a standard unzip and keeps every byte', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926);
    const files: [string, Uint8Array][] = [['pass.json', new TextEncoder().encode('{"a":"ñ"}')], ['es.lproj/pass.strings', new Uint8Array([0, 1, 2, 255])]];
    const dir = mkdtempSync(join(tmpdir(), 'zip-')); writeFileSync(join(dir, 'p.pkpass'), zip(files));
    const out = execFileSync('python3', ['-c', 'import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(), sorted(z.namelist()), z.read("pass.json").decode())', join(dir, 'p.pkpass')]).toString();
    expect(out.trim()).toBe(`None ['es.lproj/pass.strings', 'pass.json'] {"a":"ñ"}`);
  });
});
