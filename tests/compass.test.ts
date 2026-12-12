// The phone held up to the sky: magnetic declination against NOAA's official test values, and where a phone looks.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { altAzOf, blend, declination, lookOf, turned } from '../src/astro/compass';
import { dot, length } from '../src/astro/math';

describe('the compass', () => {
  it('knows the declination as the World Magnetic Model 2025 has it', () => {
    const rows = fs.readFileSync(new URL('./wmm2025-check.txt', import.meta.url), 'utf8').split('\n').filter(l => /^\d/.test(l)).map(l => l.trim().split(/\s+/).map(Number));
    expect(rows).toHaveLength(100);
    // year, km, latitude, longitude, declination
    for (const [year, km, lat, lon, d] of rows) expect(Math.abs(declination(lat, lon, km * 1000, year) - d), `${lat} ${lon}`).toBeLessThan(0.0051);
  });
});

describe('a phone', () => {
  const at = (a: number, b: number, g: number, s = 0) => altAzOf(lookOf(a, b, g, s).forward);

  it('looks where its back points', () => {
    expect(at(0, 90, 0)).toEqual({ alt: expect.closeTo(0, 6), az: expect.closeTo(0, 6) }); // upright, to the north
    expect(at(270, 90, 0)).toEqual({ alt: expect.closeTo(0, 6), az: expect.closeTo(90, 6) }); // alpha counts anticlockwise: east
    expect(at(180, 135, 0)).toEqual({ alt: expect.closeTo(45, 6), az: expect.closeTo(180, 6) }); // tilted back: up in the south
    expect(at(0, 0, 0).alt).toBeCloseTo(-90, 5); // on the table
    expect(at(0, 180, 0).alt).toBeCloseTo(90, 5); // overhead
    // Sideways: standing on its long edge, the top to the left (west) when looking north.
    expect(at(90, 0, -90, 90)).toEqual({ alt: expect.closeTo(0, 6), az: expect.closeTo(0, 6) });
  });

  it('has the sky upright on the screen, however it is held', () => {
    expect(lookOf(0, 90, 0, 0).up[2]).toBeCloseTo(1, 6);
    expect(lookOf(90, 0, -90, 90).up[2]).toBeCloseTo(1, 6);
    expect(lookOf(270, 0, 90, 270).up[2]).toBeCloseTo(1, 6);
    for (const [a, b, g, s] of [[10, 70, 20, 0], [200, 120, -40, 90], [300, -30, 60, 270]]) {
      const l = lookOf(a, b, g, s);
      expect(length(l.forward)).toBeCloseTo(1, 9);
      expect(length(l.up)).toBeCloseTo(1, 9);
      expect(dot(l.forward, l.up)).toBeCloseTo(0, 9);
    }
  });

  it('is corrected towards the east and calmed', () => {
    const north = lookOf(0, 120, 0, 0);
    expect(altAzOf(turned(north, 10).forward)).toEqual({ alt: expect.closeTo(30, 6), az: expect.closeTo(10, 6) });
    const half = blend(north, turned(north, 20), 0.5);
    expect(altAzOf(half.forward).az).toBeCloseTo(10, 6);
    expect(dot(half.forward, half.up)).toBeCloseTo(0, 9);
  });
});
