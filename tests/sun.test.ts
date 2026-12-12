import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import { dot, normalize } from '../src/astro/math';
import { PROMINENCES, SunActivity, type SunFile, flareLook, flareStrength, onSun, prominence, spotsOf } from '../src/astro/sun';
import type { BodiesFile } from '../src/data/types';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

// Reports of NOAA for group 4579 (November 2026), as build-sun.mjs writes them.
const file: SunFile = { time: '2026-11-27T12:00Z',
  regions: [{ id: 4579, days: [['2026-11-15', 15, 349, 20, 1, 2, 72], ['2026-11-16', 15, 350, 170, 1, 2, 58], ['2026-11-17', 15, 349, 180, 1, 3, 46],
    ['2026-11-18', 15, 350, 250, 3, 4, 32], ['2026-11-19', 16, 350, 240, 3, 4, 18], ['2026-11-20', 15, 349, 180, 5, 6, 4], ['2026-11-21', 16, 351, 160, 3, 3, -9]] }],
  flares: [['2026-11-20T11:10', '2026-11-20T11:30', '2026-11-20T11:56', 'C9.7', 4579], ['2026-11-18T00:22', '2026-11-18T00:37', '2026-11-18T00:54', 'M2.0', 4579]] };
const at = (s: string) => daysFromDate(Date.parse(s));
const sun = new SunActivity(file);

describe('Sun', () => {
  it("puts a group where NOAA saw it from the Earth: our axes of the Sun are Carrington's", () => {
    const system = new SolarSystem((bodies as BodiesFile).bodies);
    for (const [day, , lon, , , , fromMiddle] of file.regions[0].days) {
      system.update(at(`${day}T00:00Z`));
      const f = system.frame(system.get('sun')!), e = normalize(system.pos[system.get('earth')!.index]);
      const middle = (Math.atan2(dot(e, f.y), dot(e, f.x)) * 180) / Math.PI;
      // East on the Sun as seen from the Earth is where the longitude is smaller.
      expect(Math.abs((((middle - lon - fromMiddle) % 360) + 540) % 360 - 180)).toBeLessThan(3); // whole degrees, read off a picture
    }
  });
  it('gives the groups of a moment, and none outside the reports', () => {
    const [g] = sun.groups(at('2026-11-18T12:00Z'));
    expect(g.area).toBeCloseTo(245, 0);
    expect(Math.abs(g.lon - 350)).toBeLessThan(1);
    expect(sun.groups(at('2026-10-01T00:00Z'))).toEqual([]);
    expect(sun.covers(at('2026-12-24T00:00Z'))).toBe(false);
  });
  it('draws spots with the area reported', () => {
    const [g] = sun.groups(at('2026-11-18T00:00Z')), spots = spotsOf(g);
    expect(spots).toHaveLength(5);
    expect(spots.reduce((a, s) => a + s.radius ** 2 / 2, 0) * 1e6).toBeCloseTo(g.area, 3);
    for (const s of spots) expect(Math.acos(dot(s.dir, onSun(g.lat, g.lon))) * 180 / Math.PI).toBeLessThan(g.extent);
  });
  it('orders flares by class and shows the strongest of the last days', () => {
    expect(flareStrength('M1.0')).toBeCloseTo(1);
    expect(flareStrength('X1.0')).toBeGreaterThan(flareStrength('M9.9'));
    expect(sun.best!.name).toBe('M2.0');
    expect(sun.flaresAt(at('2026-11-20T11:40Z'))).toHaveLength(1);
    expect(sun.flaresAt(at('2026-11-20T14:40Z'))).toHaveLength(0);
  });
  it('lets a flare flash at its maximum and fade out', () => {
    const f = sun.flares[1];
    expect(flareLook(f, f.max).flash).toBeCloseTo(1);
    expect(flareLook(f, f.end).flash).toBeCloseTo(0.5, 1); // so NOAA defines the end
    const late = flareLook(f, f.max + 99.9 / 1440);
    expect(late.flash + late.loops + late.cloud).toBeLessThan(0.02);
  });
  it('keeps prominences in the usual range', () => {
    for (let k = 0; k < PROMINENCES; k++) {
      const p = prominence(k, 9842.3);
      expect(p.height * 695700).toBeGreaterThan(20000);
      expect(p.height * 695700).toBeLessThan(81000);
      expect(prominence(k, 9842.3)).toEqual(p);
    }
  });
});
