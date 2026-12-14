import { describe, expect, it } from 'vitest';
import { ageOn, gravity, jump, noGround, yearDays } from '../src/astro/worlds';
import { SolarSystem } from '../src/astro/system';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const s = new SolarSystem((bodies as BodiesFile).bodies), earth = s.get('earth')!;
const g = (id: string) => gravity(s.get(id)!)!, hop = (id: string, high?: number) => jump(s.get(id)!, earth, high);
describe('You on other worlds', () => {
  it('pull at the surface as in the NASA fact sheets (m/s²)', () => {
    // NSSDC; the giant planets there at the equator, hence a little less than with the mean radius.
    for (const [id, want, share] of [['mercury', 3.7, 0.01], ['venus', 8.87, 0.01], ['moon', 1.62, 0.01], ['mars', 3.73, 0.01], ['jupiter', 24.79, 0.05],
      ['saturn', 10.44, 0.08], ['uranus', 8.87, 0.03], ['neptune', 11.15, 0.03], ['pluto', 0.62, 0.02], ['sun', 274, 0.01]] as const) {
      expect(Math.abs(g(id) / want - 1), id).toBeLessThan(share);
    }
  });
  it('a jump: on the Earth as put in, on the Moon six times as high and long', () => {
    expect(hop('earth')!.height).toBeCloseTo(0.4, 5);
    expect(hop('earth')!.seconds).toBeCloseTo(0.571, 3);
    expect(hop('moon')!.height).toBeCloseTo(2.42, 2);
    expect(hop('moon')!.seconds).toBeCloseTo(3.45, 1);
  });
  it('energy is kept also where the pull fades on the way, and both ways to count the time meet', () => {
    const b = { ...s.get('phobos')! }, j = jump(b, earth)!;
    const GM = b.gm! * 1e9, R = b.radius! * 1000;
    expect(GM / R - GM / (R + j.height)).toBeCloseTo(g('earth') * 0.4, 6);
    // A step-by-step fall from the top.
    let r = R + j.height, v = 0, t = 0;
    for (const dt = 0.01; r > R; t += dt) { v += (GM / r ** 2) * dt; r -= v * dt; }
    expect(j.seconds / (2 * t)).toBeCloseTo(1, 3);
  });
  it('from Bennu and Didymos one never comes back', () => {
    expect(hop('bennu')).toBeNull();
    expect(hop('didymos')).toBeNull();
    expect(hop('deimos')).not.toBeNull();
  });
  it('years: with moons that of their planet, none on the Sun', () => {
    expect(yearDays(earth)).toBeCloseTo(365.26, 1);
    expect(yearDays(s.get('mars')!)).toBeCloseTo(686.98, 1);
    expect(yearDays(s.get('titan')!)).toBe(yearDays(s.get('saturn')!));
    expect(yearDays(s.get('moon')!)).toBe(yearDays(earth));
    expect(yearDays(s.get('sun')!)).toBeNull();
    const a = ageOn(yearDays(s.get('mars')!)!, Date.UTC(2016, 11, 14), Date.UTC(2026, 11, 14));
    expect(a.years).toBeCloseTo(5.317, 2);
    expect(new Date(a.next).toISOString().slice(0, 7)).toBe('2028-03');
  });
  it('knows where there is no ground', () => expect(['sun', 'saturn', 'mars', 'titan'].map(id => noGround(s.get(id)!))).toEqual([true, true, false, false]));
});
