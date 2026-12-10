import { describe, it, expect } from 'vitest';
import { autoEvent, nameMatch } from '../src/web/door-rules';

describe("the door's list", () => {
  it('finds the person without accents and with a typo', () => {
    for (const q of ['Lucia', 'lucía', 'LUCIA', 'Luica', 'Lusia', 'mora', 'luc', 'Lucia Moar', 'lucia mora']) expect(nameMatch('Lucía Mora', q), q).toBe(true);
    for (const q of ['Andrés', 'Lxxxa', 'Moraleja', 'Lucas']) expect(nameMatch('Lucía Mora', q), q).toBe(false);
  });
});

describe('evento Auto', () => {
  const evs = [
    { id: 'taller', date: '2026-11-21', time: '10:00' },
    { id: 'cena', date: '2026-12-14', time: '20:30' },
    { id: 'fiesta', date: '2026-12-14', time: '23:00' },
  ];
  const t = (s: string) => Date.parse(s);
  it('tonight lasts until 6:00 and picks the closest to the time', () => {
    expect(autoEvent(evs, t('2026-12-14T20:00'))).toBe('cena');
    expect(autoEvent(evs, t('2026-12-14T22:30'))).toBe('fiesta');
    expect(autoEvent(evs, t('2026-12-15T02:00'))).toBe('fiesta'); // pasada la medianoche sigue siendo la fiesta
  });
  it('if none today, the next one; if all are past, the last one', () => {
    expect(autoEvent(evs, t('2026-11-25T12:00'))).toBe('cena');
    expect(autoEvent(evs, t('2027-01-10T12:00'))).toBe('fiesta');
    expect(autoEvent([], t('2027-01-10T12:00'))).toBe('all');
  });
});
