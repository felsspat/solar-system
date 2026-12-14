import { describe, expect, it } from 'vitest';
import { Lightning } from '../src/astro/lightning';
import { daysFromDate } from '../src/astro/time';

/** Packs as scripts/build-lightning.mjs does. */
function pack(list: [lat: number, lon: number, seconds: number][], span: number) {
  const b = Buffer.alloc(list.length * 8);
  list.forEach(([lat, lon, s], k) => {
    b.writeInt16LE(Math.round((lat / 90) * 32767), k * 8);
    b.writeInt16LE(Math.round((lon / 180) * 32767), k * 8 + 2);
    b.writeUInt16LE(Math.floor((s / span) * 65536), k * 8 + 4);
    b[k * 8 + 6] = 128;
    b[k * 8 + 7] = 14;
  });
  return b.toString('base64');
}

describe('Lightning', () => {
  const l = new Lightning({ from: '2026-12-13T12:00:00Z', to: '2026-12-13T12:30:00Z',
    flashes: pack([[27.85, -90.01, 1], [28.5, -88.7, 600], [-28.7, -59.7, 900], [14.5, 172.5, 1799]], 1800) });
  it('is unpacked as it was packed', () => {
    expect(l.count).toBe(4);
    expect(l.seconds).toBeCloseTo(1800, 2);
    expect(l.lat[0]).toBeCloseTo(27.85, 2);
    expect(l.lon[3]).toBeCloseTo(172.5, 2);
    expect(l.at[1]).toBeCloseTo(600, 1);
    expect(l.strength[0]).toBeCloseTo(0.5, 2);
    expect(l.radius[0]).toBe(14);
    expect(l.perMinute).toBeCloseTo(4 / 30, 4);
  });
  it('holds for some hours only', () => {
    const at = (s: string) => l.covers(daysFromDate(Date.parse(s)));
    expect(at('2026-12-13T16:00:00Z')).toBe(true);
    expect(at('2026-12-13T19:00:00Z')).toBe(false);
    expect(at('2026-12-13T05:00:00Z')).toBe(false);
  });
  it('knows where the satellites see', () => {
    const all = new Lightning({ from: '2026-12-13T12:00:00Z', to: '2026-12-13T12:30:00Z', flashes: '', meteosat: true });
    const places: [string, number, number, boolean, boolean][] = [['Miami', 26, -80, true, true], ['Berlin', 52.5, 13.4, false, true], ['Kinshasa', -4.3, 15.3, false, true],
      ['Cape Town', -33.9, 18.4, false, true], ['Delhi', 28.6, 77.2, false, false], ['Sydney', -33.9, 151.2, false, false], ['Svalbard', 78, 16, false, false]];
    for (const [name, lat, lon, without, withIt] of places) {
      expect(l.reaches(lat, lon), name).toBe(without);
      expect(all.reaches(lat, lon), name).toBe(withIt);
    }
  });
  it('finds the stormiest region among those allowed', () => {
    const b = new Lightning({ from: '2026-12-13T12:00:00Z', to: '2026-12-13T12:30:00Z', flashes: pack([[24, -84, 1], [26, -86, 2], [-28, -59, 3]], 1800) });
    expect(b.best(() => true)).toMatchObject({ count: 2 });
    expect(b.best(() => true)!.lat).toBeCloseTo(25, 1);
    expect(b.best(lat => lat < 0)!.lon).toBeCloseTo(-59, 1);
    expect(b.best(() => false)).toBeNull();
  });
});
