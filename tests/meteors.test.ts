import { describe, expect, it } from 'vitest';
import { AU_KM, DEG, length, normalize, dot } from '../src/astro/math';
import { SHOWERS, bestOfShower, dayOfLongitude, makeMeteor, showerOf, streamOrbit, zenithRate } from '../src/astro/meteors';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const system = new SolarSystem((bodies as BodiesFile).bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
const earthAt = (d: number) => {
  system.update(d);
  return system.pos[system.get('earth')!.index];
};
const at = (s: string) => daysFromDate(Date.parse(s));
const frankfurt = { lat: 50.11, lon: 8.68, height: 110 };

describe('Meteor showers', () => {
  it.each([['gem', '2026-12-14T14:00Z'], ['per', '2026-08-13T02:00Z']])('%s peak when the IMO says: %s', (code, when) => {
    expect(Math.abs(dayOfLongitude(earthAt, showerOf(code)!.peak, at(when)) - at(when)) * 24).toBeLessThan(1);
  });

  // Period, perihelion distance (AU) and inclination: Jenniskens 1994, table 3b.
  it.each([['qua', 0.98, 72], ['lyr', 0.92, 80], ['eta', 0.58, 166], ['sda', 0.10, 26], ['per', 0.92, 113], ['ori', 0.58, 164], ['leo', 0.98, 162], ['gem', 0.14, 24], ['urs', 0.95, 53], ['sta', 0.39, 5], ['nta', 0.39, 5]] as const)(
    'the orbit of %s from its radiant is the measured one', (code, q, i) => {
      const s = showerOf(code)!, { conic, speed } = streamOrbit(s, earthAt, at('2026-07-01T00:00Z'));
      const n = [conic.P[1] * conic.Q[2] - conic.P[2] * conic.Q[1], conic.P[2] * conic.Q[0] - conic.P[0] * conic.Q[2], conic.P[0] * conic.Q[1] - conic.P[1] * conic.Q[0]] as [number, number, number];
      expect(Math.abs(conic.q / AU_KM - q)).toBeLessThan(0.06);
      expect(Math.abs(Math.acos(n[2] / length(n)) / DEG - i)).toBeLessThan(5);
      // The measured speed, with what the Earth's pull adds.
      expect(Math.abs(Math.sqrt(speed ** 2 + 125) - s.v)).toBeLessThan(3);
    });

  it('the number falls on both sides of the peak, and the Moon and city light take most of it', () => {
    const gem = showerOf('gem')!;
    expect(zenithRate(gem, gem.peak)).toBe(150);
    expect(zenithRate(gem, gem.peak + 1)).toBeLessThan(zenithRate(gem, gem.peak - 1));
    const dark = bestOfShower(system, frankfurt, at('2026-12-14T14:00Z'), 21.7, 'gem')!, city = bestOfShower(system, frankfurt, at('2026-12-14T14:00Z'), 18.3, 'gem')!;
    expect(dark.rate).toBeGreaterThan(40);
    expect(dark.rate).toBeLessThan(150);
    expect(city.rate).toBeLessThan(dark.rate / 3);
    // Full Moon at the Geminids of 2027 (13 December), none in 2026.
    expect(bestOfShower(system, frankfurt, at('2027-12-14T20:00Z'), 21.7, 'gem')!.rate).toBeLessThan(dark.rate / 2);
    // Far south the Ursids' radiant never rises.
    expect(bestOfShower(system, { lat: -35, lon: 150, height: 0 }, at('2026-12-22T20:00Z'), 21.7, 'urs')).toBeNull();
  });

  it('every meteor flies away from the radiant at the right speed', () => {
    let x = 7;
    const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const point = { alt: 40, az: 120 }, c = Math.cos(40 * DEG), dir = [c * Math.sin(120 * DEG), c * Math.cos(120 * DEG), Math.sin(40 * DEG)] as [number, number, number];
    for (const s of SHOWERS) for (let k = 0; k < 20; k++) {
      const m = makeMeteor(s, point, () => 5.5, rnd)!, way = [m.to[0] - m.from[0], m.to[1] - m.from[1], m.to[2] - m.from[2]] as [number, number, number];
      expect(dot(normalize(way), dir)).toBeCloseTo(-1, 6);
      expect(length(way) / m.seconds).toBeCloseTo(s.v, 6);
      expect(m.mag).toBeLessThan(5.5);
      expect(m.from[2]).toBeGreaterThan(m.to[2]);
    }
    expect(makeMeteor(SHOWERS[0], { alt: -5, az: 0 }, () => 6, rnd)).toBeNull();
  });
});
