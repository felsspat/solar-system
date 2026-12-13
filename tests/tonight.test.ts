import * as A from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { SolarSystem } from '../src/astro/system';
import { dateFromDays, daysFromDate } from '../src/astro/time';
import { fullMoon, nightAt } from '../src/astro/tonight';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const ids = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const system = new SolarSystem((bodies as BodiesFile).bodies.filter(b => ids.includes(b.id)));
const at = (s: string) => daysFromDate(Date.parse(s)), date = (d: number) => new Date(dateFromDays(d));
const frankfurt = { lat: 50.11, lon: 8.68, height: 110 }, sydney = { lat: -33.87, lon: 151.21, height: 20 };
const minutes = (d: number, a: A.AstroTime | null) => Math.abs(+date(d) - +a!.date) / 6e4;
const NAME: Record<string, A.Body> = { mercury: A.Body.Mercury, venus: A.Body.Venus, mars: A.Body.Mars, jupiter: A.Body.Jupiter, saturn: A.Body.Saturn, uranus: A.Body.Uranus, neptune: A.Body.Neptune };

describe('Tonight', () => {
  it.each([['Frankfurt', frankfurt, '2026-12-13T12:00Z'], ['Frankfurt', frankfurt, '2027-03-30T12:00Z'], ['Sydney', sydney, '2026-12-20T03:00Z']] as const)(
    'Sun, Moon and planets as in Astronomy Engine: %s, %s, %s', (_, place, now) => {
      const n = nightAt(system, place, at(now), 20)!, o = new A.Observer(place.lat, place.lon, 0);
      expect(minutes(n.sunset!, A.SearchRiseSet(A.Body.Sun, o, -1, date(at(now)), 1))).toBeLessThan(2);
      expect(minutes(n.sunrise!, A.SearchRiseSet(A.Body.Sun, o, 1, date(n.sunset!), 1))).toBeLessThan(2);
      for (const [d, way] of [[n.moon.rise, 1], [n.moon.set, -1]] as const) {
        const real = A.SearchRiseSet(A.Body.Moon, o, way, date(n.sunset!), 2)!;
        if (d != null) expect(minutes(d, real)).toBeLessThan(2);
        else expect(+real.date).toBeGreaterThan(dateFromDays(n.sunrise!) - 6e5);
      }
      expect(minutes(n.moon.nextFull, A.SearchMoonPhase(180, date(n.sunset!), 40))).toBeLessThan(10);
      expect(n.planets.length).toBeGreaterThan(0);
      for (const p of [...n.planets, ...n.glass]) {
        const t = date(p.best.days), e = A.Equator(NAME[p.id], t, o, true, true), h = A.Horizon(t, o, e.ra, e.dec, '');
        expect(Math.abs(h.altitude - p.best.alt), p.id).toBeLessThan(0.1);
        expect(Math.abs(A.Illumination(NAME[p.id], t).mag - p.mag), p.id).toBeLessThan(1);
        expect(p.from).toBeGreaterThanOrEqual(n.sunset!);
        expect(p.to).toBeLessThanOrEqual(n.sunrise!);
      }
    });

  it('goes on during the night, and shortly before sunrise it is about the next evening', () => {
    const evening = nightAt(system, frankfurt, at('2026-12-13T12:00Z'), 20)!;
    const late = nightAt(system, frankfurt, at('2026-12-14T01:00Z'), 20)!;
    expect(late.sunset).toBeNull();
    expect(Math.abs(late.sunrise! - evening.sunrise!) * 1440).toBeLessThan(1);
    const dawn = nightAt(system, frankfurt, evening.sunrise! - 20 / 1440, 20)!;
    expect(dawn.sunset! - evening.sunset!).toBeCloseTo(1, 1);
  });

  it('the far north: no night in June, no day in December, no real darkness in Hamburg in June', () => {
    const north = { lat: 78, lon: 15, height: 0 };
    expect(nightAt(system, north, at('2027-06-20T12:00Z'), 22)).toBeNull();
    const n = nightAt(system, north, at('2026-12-20T12:00Z'), 22)!;
    expect([n.sunset, n.sunrise]).toEqual([null, null]);
    expect(nightAt(system, { lat: 53.5, lon: 10, height: 0 }, at('2027-06-20T12:00Z'), 20)!.dark).toBeNull();
  });

  it('meetings are where Astronomy Engine has them; Uranus needs a dark place', () => {
    let found = 0;
    for (let k = 0; k < 90; k++) {
      const n = nightAt(system, frankfurt, at('2026-12-13T12:00Z') + k, 20)!;
      for (const m of n.meetings) {
        found++;
        const o = new A.Observer(50.11, 8.68, 0), t = date(m.when.days);
        const v = m.ids.map(id => A.Equator(id === 'moon' ? A.Body.Moon : NAME[id], t, o, true, true).vec);
        expect(Math.abs(A.AngleBetween(v[0], v[1]) - m.degrees)).toBeLessThan(0.1);
      }
      expect(n.planets.some(p => p.id === 'uranus')).toBe(false);
    }
    expect(found).toBeGreaterThan(2);
    expect(nightAt(system, frankfurt, at('2026-12-13T12:00Z'), 21.9)!.planets.some(p => p.id === 'uranus')).toBe(true);
    expect(fullMoon(system, at('2026-12-13T12:00Z'))).toBeGreaterThan(at('2026-12-23T00:00Z'));
  });
});
