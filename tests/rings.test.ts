// The faint rings lie where the moons that hold them together run (JPL's moon table, another source than the rings).
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import rings from '../src/data/rings.json';
import type { BodiesFile } from '../src/data/types';

const a = (id: string) => (bodies as BodiesFile).bodies.find(b => b.id === id)!.orbit!.a;
const ring = (set: { rings: { name: string; radius: number }[] }, name: string) => set.rings.find(r => r.name === name)!.radius;

describe('rings of Jupiter, Uranus and Neptune', () => {
  it('fit the moons beside them', () => {
    expect(a('cordelia')).toBeLessThan(ring(rings.uranus, 'Epsilon'));
    expect(a('ophelia')).toBeGreaterThan(ring(rings.uranus, 'Epsilon'));
    expect(a('ophelia') - a('cordelia')).toBeLessThan(6000);
    const gap = ring(rings.neptune, 'Adams') - a('galatea');
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(1500);
    // Jupiter's main ring ends at Adrastea.
    const main = rings.jupiter.rings.find(r => r.name === 'Main')!;
    expect(Math.abs(main.radius + main.width / 2 - a('adrastea'))).toBeLessThan(500);
  });

  it('lie outside their planets', () => {
    for (const id of ['jupiter', 'uranus', 'neptune'] as const) {
      const planet = (bodies as BodiesFile).bodies.find(b => b.id === id)!;
      for (const r of rings[id].rings) expect(r.radius - r.width / 2, r.name).toBeGreaterThan(planet.radiusEq!);
    }
  });
});

describe("Saturn's ring map", () => {
  it('has its gaps and edges where they are', async () => {
    const { inner, outer, texture } = bodies.bodies.find(b => b.id === 'saturn')!.rings!;
    const { data, info } = await sharp(fileURLToPath(new URL(`../public/textures/${texture}.png`, import.meta.url))).raw().toBuffer({ resolveWithObject: true });
    const row = Math.floor(info.height / 2) * info.width;
    /** Mean opacity (0 … 255) between two distances, km. */
    const light = (a: number, b: number) => {
      const [x, y] = [a, b].map(r => Math.round(((r - inner) / (outer - inner)) * info.width));
      let sum = 0;
      for (let k = x; k < y; k++) sum += data[(row + k) * info.channels + 3];
      return sum / (y - x);
    };
    // Pan in the Encke gap, the edges of the B and the A ring.
    const pan = a('pan');
    expect(light(pan - 60, pan + 60)).toBeLessThan(0.4 * Math.min(light(pan - 900, pan - 400), light(pan + 400, pan + 900)));
    expect(light(117600, 118000)).toBeLessThan(0.6 * light(116600, 117200));
    expect(light(137200, 138200)).toBeLessThan(0.3 * light(135500, 136300));
    expect(light(92600, 94000)).toBeGreaterThan(1.1 * light(89000, 91000));
  });
});
