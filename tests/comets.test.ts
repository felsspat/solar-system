// Comets: places against JPL Horizons on days between the yearly element sets, open and closed orbits, tails.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type CometsFile, activity, cometBodies, cometMagnitude, tail } from '../src/astro/comets';
import { GM_SUN, conicFromElements, conicFromState, conicPosition, hyperbolicAnomaly } from '../src/astro/conic';
import { AU_KM, type V3, cross, dot, length, normalize, scale, sub } from '../src/astro/math';
import { ellipse, elementsAt, pointOnEllipse, referencePlane } from '../src/astro/orbit';
import { J2000_JD, daysFromDate } from '../src/astro/time';
import planets from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const bodies = cometBodies(read('../public/data/comets.json') as CometsFile);
const check = read('./comets-check.json') as Record<string, [number, number, number, number][]>;
const comet = (id: string) => bodies.find(b => b.id === id)!.comet!;
const day = (iso: string) => daysFromDate(Date.parse(iso));

describe('conics', () => {
  it('solve the hyperbolic Kepler equation', () => {
    for (const e of [1.0000001, 1.001, 1.2, 3.4, 6.1]) {
      for (const M of [1e-9, 1e-4, 0.3, 5, 800, -2]) {
        const H = hyperbolicAnomaly(M, e);
        expect(Math.abs(e * Math.sinh(H) - H - M)).toBeLessThan(1e-11 * (1 + Math.abs(M)));
      }
    }
  });

  it('give the same orbit back from place and velocity', () => {
    for (const e of [0.2, 0.967, 0.99999, 1.00001, 1.2, 6.1]) {
      const c = conicFromElements(0.8 * AU_KM, e, 160, 40, 110, 100);
      for (const d of [-200, 30, 99, 130, 400]) {
        const h = 0.001;
        const v = scale(sub(conicPosition(c, d + h), conicPosition(c, d - h)), 1 / (2 * h));
        const back = conicFromState(conicPosition(c, d), v, d, GM_SUN);
        expect(length(sub(conicPosition(back, d + 50), conicPosition(c, d + 50))) / AU_KM, `e ${e}, day ${d}`).toBeLessThan(1e-4);
      }
    }
  });
});

describe('comets', () => {
  it('are where JPL Horizons has them, 1980–2070', () => {
    const worst: string[] = [];
    for (const b of bodies) {
      let max = 0, when = 0;
      for (const [jd, x, y, z] of check[b.id]) {
        const q: V3 = [x, y, z];
        const err = length(sub(b.comet!.position(jd - J2000_JD), q)) / length(q);
        if (err > max) [max, when] = [err, jd];
      }
      worst.push(`${b.name} ${(max * 100).toFixed(3)} % (JD ${when})`);
    }
    console.log('largest error relative to the distance from the Sun:', worst.join(', '));
    for (const w of worst) expect(+w.match(/([\d.]+) %/)![1], w).toBeLessThan(1);
  });

  it('came closest to the Sun on the known days', () => {
    const off = (id: string, iso: string) => {
      let best = Infinity, at = 0;
      for (let d = day(iso) - 20; d < day(iso) + 20; d += 0.05) {
        const r = length(comet(id).position(d));
        if (r < best) [best, at] = [r, d];
      }
      return Math.abs(at - day(iso));
    };
    expect(off('halley', '1986-02-09T11:00:00Z')).toBeLessThan(0.5);
    expect(off('hale-bopp', '1997-04-01T03:00:00Z')).toBeLessThan(0.5);
    expect(off('neowise', '2020-07-03T16:00:00Z')).toBeLessThan(0.5);
    expect(off('atlas-3i', '2025-10-29T11:00:00Z')).toBeLessThan(0.7);
    expect(off('halley', '2061-07-28T17:00:00Z')).toBeLessThan(1.5);
  });

  it('are interstellar only for 1I, 2I and 3I', () => {
    expect(bodies.filter(b => b.comet!.interstellar).map(b => b.id)).toEqual(['oumuamua', 'borisov', 'atlas-3i']);
  });

  it('are about as bright as people saw them', () => {
    const orbit = (planets as unknown as BodiesFile).bodies.find(b => b.id === 'earth')!.orbit!;
    const earth = (d: number) => {
      const el = ellipse(elementsAt(orbit, d), referencePlane(orbit, undefined));
      return pointOnEllipse(el, el.E);
    };
    const mag = (id: string, iso: string) => cometMagnitude(comet(id), day(iso), earth(day(iso)), earth)!;
    // Days other than those the values were set with.
    expect(Math.abs(mag('neowise', '2020-07-30T00:00:00Z') - 5)).toBeLessThan(1);
    expect(Math.abs(mag('hale-bopp', '1997-02-10T00:00:00Z') - 1)).toBeLessThan(1.2);
    expect(Math.abs(mag('hyakutake', '1996-04-10T00:00:00Z') - 2)).toBeLessThan(1.2);
    expect(Math.abs(mag('hartley-2', '2023-10-12T00:00:00Z') - 8)).toBeLessThan(1);
    expect(Math.abs(mag('olbers', '2024-04-12T00:00:00Z') - 9.2)).toBeLessThan(1.5);
    expect(Math.abs(mag('atlas-3i', '2025-10-03T00:00:00Z') - 12)).toBeLessThan(2);
    expect(mag('halley', '2026-12-12T00:00:00Z')).toBeGreaterThan(20);
  });

  it('have tails away from the Sun, the dust lagging behind in the orbit; none far out', () => {
    for (const [id, iso] of [['hale-bopp', '1997-04-10T00:00:00Z'], ['halley', '1986-03-10T00:00:00Z'], ['neowise', '2020-07-15T00:00:00Z']]) {
      const c = comet(id), d = day(iso);
      const r = c.position(d), v = sub(c.position(d + 0.1), c.position(d - 0.1));
      const out = normalize(r), along = normalize(sub(v, scale(out, dot(v, out)))), normal = normalize(cross(r, v));
      const t = tail(c, d)!;
      expect(dot(t.ion.dir, out), id).toBeGreaterThan(0.95);
      for (const g of t.dust.filter(g => g.age > 0.1)) {
        expect(dot(g.p, along), id).toBeLessThan(0);
        expect(Math.abs(dot(g.p, normal)) / length(g.p), id).toBeLessThan(0.02); // in the plane of the orbit
      }
      // Young dust only: grains lost before perihelion trail far behind and need not be outside the nucleus.
      for (const g of t.dust.filter(g => g.age > 0.1 && g.age < 0.2 && g.beta > 0.5)) expect(dot(g.p, out), id).toBeGreaterThan(0);
    }
    const now = day('2026-12-12T00:00:00Z');
    for (const id of ['halley', 'hale-bopp', 'oumuamua']) expect(activity(comet(id), length(comet(id).position(now))), id).toBe(0);
  });
});
