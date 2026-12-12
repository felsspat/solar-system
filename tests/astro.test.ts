import { describe, expect, it } from 'vitest';
import data from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { AU_KM, DEG, type V3, dot, length, normalize, sub } from '../src/astro/math';
import { eccentricAnomaly, orbitNormal } from '../src/astro/orbit';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

const system = () => new SolarSystem((data as BodiesFile).bodies);
const angle = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) / DEG;

describe('Kepler', () => {
  it('solves the equation also for high eccentricity', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.99]) {
      for (const M of [-7, -1, 0, 0.3, 2, 3.1, 10]) {
        const E = eccentricAnomaly(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(M, 10);
      }
    }
  });
});

describe('positions at J2000.0', () => {
  const s = system();
  s.update(0);
  const au = (id: string) => s.pos[s.get(id)!.index].map(v => v / AU_KM) as V3;

  it('puts the Earth where JPL Horizons has it', () => {
    // Horizons, Earth geometric, 2000-01-01 12:00 TDB, ecliptic J2000: (-0.17713, 0.96724, -0.00000) AU
    const e = au('earth');
    expect(length(sub(e, [-0.17713, 0.96724, 0]))).toBeLessThan(0.001);
  });

  it('puts Jupiter where JPL Horizons has it', () => {
    // Horizons, Jupiter barycentre, same time: (4.00118, 2.93863, -0.10178) AU
    expect(length(sub(au('jupiter'), [4.00118, 2.93863, -0.10178]))).toBeLessThan(0.01);
  });

  it('keeps the Moon at its distance from the Earth', () => {
    const d = length(sub(s.pos[s.get('moon')!.index], s.pos[s.get('earth')!.index]));
    expect(d).toBeGreaterThan(356000);
    expect(d).toBeLessThan(407000);
  });

  it('puts the Pluto–Charon barycentre between them', () => {
    const pluto = s.get('pluto')!, charon = s.get('charon')!;
    const offset = length(s.rel[charon.index]) * charon.gm! / (pluto.gm! + charon.gm!);
    const bary = s.pos[pluto.index].map((v, k) => v + s.rel[charon.index][k] * charon.gm! / (pluto.gm! + charon.gm!));
    expect(offset).toBeGreaterThan(1500);
    expect(length(sub(s.pos[charon.index], bary as V3))).toBeCloseTo(length(s.rel[charon.index]) - offset, 3);
  });
});

describe('planes and rotation', () => {
  it('keeps Io in the plane of Jupiter’s equator and Triton retrograde', () => {
    const s = system();
    s.update(1000);
    const io = s.get('io')!, triton = s.get('triton')!;
    expect(angle(orbitNormal(s.ellipses[io.index]!), s.frame(s.get('jupiter')!).z)).toBeLessThan(1);
    expect(angle(orbitNormal(s.ellipses[triton.index]!), s.frame(s.get('neptune')!).z)).toBeGreaterThan(150);
  });

  it('turns Greenwich to the Sun at noon (within the equation of time)', () => {
    const s = system();
    for (const date of ['2024-03-20T12:00:00Z', '2026-07-01T12:00:00Z', '2025-11-03T12:00:00Z']) {
      s.update(daysFromDate(Date.parse(date)));
      const earth = s.get('earth')!;
      const f = s.frame(earth);
      const toSun = sub([0, 0, 0], s.pos[earth.index]);
      const inEquator = sub(toSun, f.z.map(v => v * dot(toSun, f.z)) as V3);
      expect(angle(f.x, inEquator)).toBeLessThan(4.5); // equation of time: at most 16 min = 4°
    }
  });

  it('keeps the Moon’s near side to the Earth', () => {
    const s = system();
    s.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    const moon = s.get('moon')!;
    const toEarth = sub(s.pos[s.get('earth')!.index], s.pos[moon.index]);
    // Libration moves the sub-Earth point by up to ~10°; mean elements and the IAU rotation without its periodic
    // terms add a few degrees more.
    expect(angle(s.frame(moon).x, toEarth)).toBeLessThan(15);
  });
});
