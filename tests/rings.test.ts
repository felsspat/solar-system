// The faint rings lie where the moons that hold them together run (JPL's moon table, another source than the rings).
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
