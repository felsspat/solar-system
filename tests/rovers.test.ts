// Rovers on Mars: on the surface, at their latitude/longitude in Mars' own frame, turning with Mars, unknown before
// landing; data sane (paths end where the rover stands, dates of the latest place recent).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { DEG, dot, length, sub } from '../src/astro/math';
import { type RoversFile, roverBodies } from '../src/astro/rovers';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

const file = JSON.parse(fs.readFileSync(new URL('../public/data/rovers.json', import.meta.url), 'utf8')) as RoversFile;
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(roverBodies(file));
const mars = system.get('mars')!;

describe('rovers on Mars', () => {
  it('stand on the surface at their place in Mars’ frame, at any time after landing', () => {
    for (const ms of [Date.parse('2026-12-12T00:00:00Z'), Date.parse('2026-12-12T07:13:00Z'), Date.parse('2030-01-01T00:00:00Z')]) {
      system.update(daysFromDate(ms));
      const f = system.frame(mars);
      for (const r of file.rovers) {
        const b = system.get(r.id)!;
        const v = sub(system.pos[b.index], system.pos[mars.index]);
        const x = dot(v, f.x), y = dot(v, f.y), z = dot(v, f.z);
        expect(Math.atan2(z, Math.hypot(x, y)) / DEG, r.name).toBeCloseTo(r.lat, 6);
        expect(Math.atan2(y, x) / DEG, r.name).toBeCloseTo(r.lon, 6);
        expect(length(v), r.name).toBeGreaterThan(3376);
        expect(length(v), r.name).toBeLessThan(3397);
      }
    }
  });

  it('are unknown before they landed', () => {
    system.update(daysFromDate(Date.parse('2020-06-01T00:00:00Z')));
    expect(system.known(system.get('rover-perseverance')!)).toBe(false);
    expect(system.known(system.get('rover-curiosity')!)).toBe(true);
  });

  it('have paths that end where the rover stands, and a recent latest place for those still driving', () => {
    for (const r of file.rovers.filter(r => r.track)) {
      const n = r.track!.length;
      const [lon, lat] = [r.track![n - 2], r.track![n - 1]];
      // Last path point within 1 km of the place (59 km per degree on Mars).
      expect(Math.hypot((lon - r.lon) * Math.cos(lat * DEG), lat - r.lat) * 59.16, r.name).toBeLessThan(1);
    }
    for (const r of file.rovers.filter(r => !r.ended)) {
      expect(r.date, r.name).toBeTruthy();
      expect(Math.abs(Date.parse(r.date!) - Date.parse(file.fetched)) / 86400e3, r.name).toBeLessThan(60);
    }
  });

  it('put Curiosity in Gale crater and Perseverance in Jezero crater', () => {
    const near = (id: string, lat: number, lon: number, km: number) => {
      const r = file.rovers.find(x => x.id === id)!;
      expect(Math.hypot((r.lon - lon) * Math.cos(lat * DEG), r.lat - lat) * 59.16, id).toBeLessThan(km);
    };
    near('rover-curiosity', -5.4, 137.8, 80); // Gale: 154 km across
    near('rover-perseverance', 18.38, 77.58, 30); // Jezero: 45 km across
  });
});
