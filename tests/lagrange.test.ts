// Lagrange points: where theory puts them, and checked against what is really there (Webb near Sun–Earth L2, the
// trojan Hektor near Sun–Jupiter L4).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { MU_STABLE, lagrangeBodies, massShare } from '../src/astro/lagrange';
import { AU_KM, DEG, cross, dot, length, normalize, sub } from '../src/astro/math';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

const craft = JSON.parse(fs.readFileSync(new URL('../public/data/spacecraft.json', import.meta.url), 'utf8')) as SpacecraftFile;
const system = new SolarSystem([...(bodies as BodiesFile).bodies, ...lagrangeBodies((bodies as BodiesFile).bodies)]);
system.add(spacecraftBodies(craft));
const pos = (id: string) => system.pos[system.get(id)!.index];
const angle = (a: number[], b: number[]) => Math.acos(Math.max(-1, Math.min(1, dot(normalize(a as never), normalize(b as never))))) / DEG;
const emb = () => system.rel[system.get('earth')!.index];

describe('Lagrange points', () => {
  it('put Sun–Earth L1 and L2 1.5 million km from the Earth–Moon pair, on the line through the Sun', () => {
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    for (const id of ['earth-l1', 'earth-l2']) {
      // At 1 AU: L1 1.4976, L2 1.5077 million km (independent bisection of the same balance with μ = 3.0404e-6;
      // the often quoted "1.5 million km"), scaled to the distance of the day.
      const d = length(sub(pos(id), emb())) / (length(emb()) / AU_KM);
      expect(d / 1e6, id).toBeCloseTo(id === 'earth-l1' ? 1.4976 : 1.5077, 3);
      expect(length(cross(normalize(pos(id)), normalize(emb()))), id).toBeLessThan(1e-9);
    }
    expect(length(pos('earth-l2'))).toBeGreaterThan(length(emb()));
    expect(length(pos('earth-l1'))).toBeLessThan(length(emb()));
  });

  it('put L4 60° ahead and L5 60° behind, as far from the Sun as the planet; L3 opposite', () => {
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    for (const of of ['earth', 'jupiter']) {
      const r = system.rel[system.get(of)!.index];
      const later = (() => {
        system.update(daysFromDate(Date.parse('2026-12-13T00:00:00Z')));
        const v = [...system.rel[system.get(of)!.index]];
        system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
        return v;
      })();
      for (const p of [4, 5]) {
        const l = pos(`${of}-l${p}`);
        expect(angle(l, r), `${of} L${p}`).toBeCloseTo(60, 6);
        expect(length(l) / length(r), `${of} L${p}`).toBeCloseTo(1, 9);
      }
      // L4 lies the way the planet moves.
      expect(angle(pos(`${of}-l4`), later)).toBeLessThan(angle(pos(`${of}-l5`), later));
      expect(angle(pos(`${of}-l3`), r), `${of} L3`).toBeCloseTo(180, 6);
    }
  });

  it('have the James Webb Space Telescope on its halo orbit around Sun–Earth L2', () => {
    let worst = 0;
    for (let y = 2023; y <= 2030; y += 0.5) {
      system.update(daysFromDate(Date.UTC(Math.floor(y), (y % 1) * 12, 1)));
      worst = Math.max(worst, length(sub(pos('sc-170'), pos('earth-l2'))));
    }
    console.log('Webb, largest distance from L2 (km):', Math.round(worst));
    // Webb's halo orbit reaches up to ~800 000 km from L2; L1 would be 3 million km away.
    expect(worst).toBeLessThan(1.0e6);
  });

  it('have the trojan Hektor near Sun–Jupiter L4', () => {
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    const a = angle(pos('hektor'), pos('jupiter-l4'));
    console.log('Hektor, angle from Jupiter L4 (degrees, as seen from the Sun):', a.toFixed(1));
    expect(a).toBeLessThan(30);
    expect(length(pos('hektor')) / AU_KM).toBeGreaterThan(4.5);
  });

  it('lie at the known distances from the Moon: L1 about 58 000 km before it, L2 about 64 500 km behind', () => {
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    const earth = pos('earth'), moon = sub(pos('moon'), earth);
    const scaled = (id: string) => (length(sub(sub(pos(id), earth), moon)) / length(moon)) * 384400;
    expect(scaled('moon-l1')).toBeCloseTo(58020, -3);
    expect(scaled('moon-l2')).toBeCloseTo(64520, -3);
    expect(length(sub(pos('moon-l1'), earth))).toBeLessThan(length(moon));
  });

  it('have the real trojan moons of Tethys and Dione at L4 and L5', () => {
    const saturn = () => pos('saturn');
    for (const [m, l] of [['telesto', 'tethys-l4'], ['calypso', 'tethys-l5'], ['helene', 'dione-l4'], ['polydeuces', 'dione-l5']]) {
      let worst = 0;
      for (let y = 2000; y <= 2030; y++) {
        system.update(daysFromDate(Date.UTC(y, 5, 1)));
        worst = Math.max(worst, angle(sub(pos(m), saturn()), sub(pos(l), saturn())));
      }
      console.log(`${m}: at most ${worst.toFixed(1)}° from ${l}`);
      expect(worst, m).toBeLessThan(15);
    }
  });

  it('are finite for every pair, and L4/L5 of Charon are not stable', () => {
    for (const b of system.bodies) if (b.lagrange) expect(system.known(b), b.id).toBe(true);
    expect(massShare(system.get('charon')!)).toBeGreaterThan(MU_STABLE);
    for (const id of ['moon', 'titan', 'jupiter', 'earth']) expect(massShare(system.get(id)!)).toBeLessThan(MU_STABLE);
  });
});
