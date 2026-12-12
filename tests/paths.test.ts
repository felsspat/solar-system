// Paths of spacecraft: the frame that turns with the Earth gives the same places back, and shows Webb's way as a loop
// around Sun–Earth L2 (in ecliptic axes it would circle the Earth once a year).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { length, sub, type V3 } from '../src/astro/math';
import { fromAxes, turningAxes, turningPath } from '../src/astro/paths';
import { type SpacecraftFile, curve } from '../src/astro/spacecraft';
import { J2000_JD, daysFromDate } from '../src/astro/time';

const file = JSON.parse(fs.readFileSync(new URL('../public/data/spacecraft.json', import.meta.url), 'utf8')) as SpacecraftFile;
const orbit = (bodies as BodiesFile).bodies.find(b => b.id === 'earth')!.orbit!;

describe('paths in the frame that turns with the Earth', () => {
  for (const id of ['sc-170', 'sc-680', 'sc-211']) {
    const s = file.deep.find(d => d.id === id)!;
    const path = curve(s);
    const turning = curve({ ...s, xyz: turningPath(s.xyz, path.from, path.step, orbit) });

    it(`give ${s.name}'s places back, between the samples too`, () => {
      for (let k = 40; k < 160; k += 3.3) {
        const d = path.from + k * path.step;
        expect(length(sub(fromAxes(turningAxes(orbit, d), turning.at(d)!), path.at(d)!)), `sample ${k}`).toBeLessThan(200);
      }
    });

    it(`keep ${s.name} behind the Earth, near L2`, () => {
      const d0 = Math.max(path.from + 60, daysFromDate(Date.parse('2026-12-01T00:00:00Z')));
      for (let d = d0; d < d0 + 365; d += 5) {
        const p = turning.at(d) as V3;
        expect(p[0]).toBeGreaterThan(0.005); // L2: 0.01 of the Sun–Earth distance
        expect(p[0]).toBeLessThan(0.015);
        expect(Math.abs(p[1])).toBeLessThan(0.008);
      }
    });
  }

  it('use the days of the samples', () => {
    expect(curve(file.deep[0]).from).toBe(file.deep[0].jd0 - J2000_JD);
  });
});
