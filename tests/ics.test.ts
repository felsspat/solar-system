import { describe, expect, it } from 'vitest';
import { daysFromDate } from '../src/astro/time';
import { calendarFile } from '../src/ics';

describe('Calendar entries', () => {
  const at = (s: string) => daysFromDate(Date.parse(s));
  const text = calendarFile({ uid: 'iss-1', from: at('2026-12-15T17:05:30Z'), to: at('2026-12-15T17:11:00Z'), title: 'Die ISS, sehr hell; schön',
    text: 'Taucht im Südwesten auf, über München und Nürnberg hinweg, 🛰️ bis 62° hoch.\nZeiten können abweichen, weil sich die Bahn der Station ändert.', url: 'https://example.org/?a=1,2', remind: 15 }, Date.UTC(2026, 11, 14));
  const unfolded = text.replace(/\r\n /g, '');
  it('times, reminder and frame', () => {
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(unfolded).toMatch(/\r\nDTSTART:20261215T170530Z\r\nDTEND:20261215T171100Z\r\n/);
    expect(unfolded).toContain('\r\nTRIGGER:-PT15M\r\n');
    expect(unfolded).toContain('\r\nUID:iss-1@felsspat.github.io\r\n');
  });
  it('special characters are escaped', () => {
    expect(unfolded).toContain('SUMMARY:Die ISS\\, sehr hell\\; schön\r\n');
    expect(unfolded).toContain('hoch.\\nZeiten');
    expect(unfolded).toContain('URL:https://example.org/?a=1,2\r\n');
  });
  it('no line is longer than 75 bytes, no letter is cut, only CRLF', () => {
    for (const l of text.split('\r\n')) expect(Buffer.byteLength(l), l).toBeLessThanOrEqual(75);
    expect(text).not.toContain('�');
    expect(unfolded).toContain('🛰️ bis 62° hoch');
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });
});
