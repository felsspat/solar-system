import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import de from '../locales/de.json';
import en from '../locales/en.json';
import bodies from '../src/data/bodies.json';
import hypothetical from '../src/data/hypothetical.json';
import type { BodiesFile, StarsFile } from '../src/data/types';
import { exoEllipse, planetRadius, semiMajorAxisAu } from '../src/astro/exo';
import { AU_KM, length } from '../src/astro/math';

const data = bodies as BodiesFile;
const stars = JSON.parse(fs.readFileSync(new URL('../public/data/stars.json', import.meta.url), 'utf8')) as StarsFile;

describe('locales', () => {
  it('have the same keys in German and English', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('bodies.json', () => {
  const ids = new Set(data.bodies.map(b => b.id));

  it('has unique ids and known parents', () => {
    expect(ids.size).toBe(data.bodies.length);
    for (const b of data.bodies) if (b.parent) expect(ids.has(b.parent), b.id).toBe(true);
  });

  it('has the eight planets and the five dwarf planets', () => {
    expect(data.bodies.filter(b => b.kind === 'planet').map(b => b.id).sort())
      .toEqual(['earth', 'jupiter', 'mars', 'mercury', 'neptune', 'saturn', 'uranus', 'venus']);
    expect(data.bodies.filter(b => b.kind === 'dwarf').map(b => b.id).sort())
      .toEqual(['ceres', 'eris', 'haumea', 'makemake', 'pluto']);
  });

  it('has bound orbits with sane numbers', () => {
    for (const b of data.bodies) {
      if (!b.orbit) continue;
      expect(b.orbit.e, b.id).toBeGreaterThanOrEqual(0);
      expect(b.orbit.e, b.id).toBeLessThan(1);
      expect(b.orbit.a, b.id).toBeGreaterThan(0);
      expect(b.orbit.n, b.id).toBeGreaterThan(0);
    }
  });

  it('links nearly every body to Wikipedia', () => {
    const without = data.bodies.filter(b => !b.wiki);
    expect(without.length).toBeLessThan(10);
    for (const id of ['sun', 'earth', 'moon', 'io', 'titan', 'ceres', 'pluto', 'vesta'])
      expect(data.bodies.find(b => b.id === id)?.wiki?.de, id).toBeTruthy();
  });

  it('names a texture only where a map exists', () => {
    for (const b of data.bodies) {
      if (!b.texture) continue;
      const file = new URL(`../public/textures/${b.texture === 'venus' ? 'venus-atmosphere' : b.texture}-small.jpg`, import.meta.url);
      expect(fs.existsSync(file), b.id).toBe(true);
    }
  });
});

describe('stars.json', () => {
  it('starts with the nearest stars and keeps their planets', () => {
    expect(stars.stars[0].name).toBe('Proxima Centauri');
    expect(length(stars.stars[0].pos)).toBeCloseTo(4.24, 1);
    expect(stars.stars[0].planets?.some(p => p.name === 'Proxima Cen b')).toBe(true);
    const planets = stars.stars.reduce((n, s) => n + (s.planets?.length ?? 0), 0);
    expect(planets).toBeGreaterThan(5000);
  });

  it('gives every exoplanet with a known orbit a finite ellipse', () => {
    let checked = 0;
    for (const s of stars.stars) {
      for (const p of s.planets ?? []) {
        const el = exoEllipse(p, s, 1000);
        if (!el) continue;
        checked++;
        expect(Number.isFinite(el.E) && Number.isFinite(el.a), p.name).toBe(true);
        expect(el.a / AU_KM).toBeCloseTo(semiMajorAxisAu(p, s)!, 6);
        const r = planetRadius(p);
        if (r) expect(r.km).toBeGreaterThan(100);
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });
});

describe('hypothetical.json', () => {
  const hypo = hypothetical.bodies as BodiesFile['bodies'];
  it('cites papers and explains every assumption', () => {
    for (const b of hypo) {
      expect(b.kind).toBe('hypothetical');
      expect(b.papers?.length, b.id).toBeGreaterThan(0);
      for (const p of b.papers ?? []) expect(p.doi).toMatch(/^10\.\d{4,}\//);
      for (const a of b.assumed ?? []) expect(Object.keys(de), a).toContain(`hypo.assumed.${a}`);
      for (const r of b.ranges ?? []) expect(Object.keys(de)).toContain(r.key);
    }
  });

  it('matches the published orbit sizes', () => {
    const au = (id: string) => hypo.find(b => b.id === id)!.orbit!;
    const p9 = au('planet-nine'), x2 = au('planet-x2');
    expect(p9.a / AU_KM).toBeCloseTo(380, 3);
    expect((p9.a * (1 - p9.e)) / AU_KM).toBeCloseTo(300, 0); // perihelion 300 AU
    expect((x2.a * (1 - x2.e)) / AU_KM).toBeCloseTo(200, 0); // perihelion 200 AU
    // Mean motion agrees with Kepler's third law.
    for (const o of [p9, x2]) expect(o.n).toBeCloseTo(0.9856076686 / (o.a / AU_KM) ** 1.5, 9);
  });
});
