// Where the large moons stand on their orbits, against JPL Horizons (tests/moons-check.json: Julian date, x, y, z from the planet, ecliptic, km;
// every four years 1990–2030). They follow mean orbits fitted to 2000–2031 (scripts/fit-moons.mjs).
import fs from 'node:fs';
import { expect, it } from 'vitest';
import { DEG, type V3, dot, length } from '../src/astro/math';
import { SolarSystem } from '../src/astro/system';
import { J2000_JD } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const check = JSON.parse(fs.readFileSync(new URL('./moons-check.json', import.meta.url), 'utf8')) as Record<string, [number, number, number, number][]>;
const system = new SolarSystem((bodies as BodiesFile).bodies);
/** Degrees; the others 1.5. Mimas swings 43° to and fro with Tethys in 70 years, Hyperion tumbles along with Titan. */
const LIMIT: Record<string, number> = { mimas: 25, hyperion: 25, phobos: 4 };

for (const [id, places] of Object.entries(check)) it(`${id} is where Horizons has it`, () => {
  const off = places.map(([jd, ...p]) => {
    system.update(jd - J2000_JD);
    const r = system.rel[system.get(id)!.index];
    return Math.acos(Math.min(1, dot(r, p as V3) / length(r) / length(p as V3))) / DEG;
  });
  expect(Math.max(...off), off.map(x => x.toFixed(1)).join(' ')).toBeLessThan(LIMIT[id] ?? 1.5);
});
