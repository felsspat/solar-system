// Flights around a planet: never through it, smooth, and they start and end where they should.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { type ArcEnd, apart, arc, carried, litYaw } from '../src/astro/arc';
import { type V3, add, dot, length, normalize, scale, sub } from '../src/astro/math';
import { type RoversFile, roverBodies, surfacePoint } from '../src/astro/rovers';
import { SolarSystem } from '../src/astro/system';

const file = JSON.parse(fs.readFileSync(new URL('../public/data/rovers.json', import.meta.url), 'utf8')) as RoversFile;
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(roverBodies(file));
const mars = system.get('mars')!;
const above = (p: V3, d: number): ArcEnd => ({ look: p, camera: add(p, scale(normalize(p), d)), ground: length(p) });
const ends = file.rovers.map(r => surfacePoint(mars, r.lat, r.lon));

describe('flights around a planet', () => {
  it('between all rovers stay above the ground, without jumps, and arrive', () => {
    for (const a of ends) for (const b of ends) for (const [d0, d1] of [[40, 40], [2, 900], [13000, 4]]) {
      const from = above(a, d0), to = above(b, d1);
      const way = apart(a, b) * 3396, hump = way > Math.max(d0, d1) ? Math.log(way / Math.max(d0, d1)) * 0.9 : 0;
      expect(length(sub(arc(from, to, 0, hump).camera, from.camera))).toBeLessThan(1e-6);
      expect(length(sub(arc(from, to, 1, hump).camera, to.camera))).toBeLessThan(1e-6);
      for (let e = 0, last = from.camera; e <= 1; e += 0.01) {
        const p = arc(from, to, e, hump);
        expect(length(p.camera)).toBeGreaterThan(length(p.look));
        expect(length(sub(p.camera, last))).toBeLessThan(0.12 * (way + d0 + d1 + 3396));
        // The camera looks down on the place, not past the horizon.
        expect(dot(normalize(sub(p.camera, p.look)), normalize(p.look))).toBeGreaterThan(0.9);
        last = p.camera;
      }
    }
  });

  it('from the whole planet to a rover stay outside too, from every side, even the opposite one', () => {
    for (const b of ends) for (const side of [[1, 0, 0], [0, -1, 0.3], [0, 0, 1], scale(normalize(b), -1)] as V3[]) {
      const from = { look: [0, 0, 0] as V3, camera: scale(normalize(side), 13000), ground: 3396 };
      for (let e = 0; e <= 1; e += 0.01) expect(length(arc(from, above(b, 25), e, 0).camera)).toBeGreaterThan(3376);
    }
  });

  it('arrive at the day side', () => {
    for (let yaw = -7; yaw < 7; yaw += 0.1) for (let s = -3; s < 3.1; s += 0.5) {
      const to = litYaw(yaw, [Math.cos(s), Math.sin(s), 0.1]), before = Math.cos(yaw - s);
      expect(Math.cos(to - s)).toBeGreaterThan(0.26);
      if (before > 0.3) expect(to).toBe(yaw);
    }
  });

  it('turn a direction along with the planet', () => {
    const up = (days: number) => {
      system.update(days);
      return normalize(sub(system.pos[system.get('rover-spirit')!.index], system.pos[mars.index]));
    };
    const a = up(9000), f = system.frame(mars), b = up(9321.4);
    expect(dot(a, b)).toBeLessThan(0.99);
    expect(dot(carried(a, f, system.frame(mars)), b)).toBeCloseTo(1, 9);
  });
});
