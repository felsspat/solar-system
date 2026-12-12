// The lunar theory against Meeus' worked example and Astronomy Engine (E. W. Brown's theory: an independent one).
import * as A from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { DEG, type V3, dot, length, normalize, sub } from '../src/astro/math';
import { moonOfDate, moonPosition } from '../src/astro/moon';
import { pointOnEllipse } from '../src/astro/orbit';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const system = new SolarSystem((bodies as BodiesFile).bodies);
const moon = system.get('moon')!, earth = system.get('earth')!;
const toEcl = A.Rotation_EQJ_ECL();
const ecl = (v: A.Vector): V3 => {
  const r = A.RotateVector(toEcl, v);
  return [r.x, r.y, r.z];
};
const angle = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) / DEG;
const AU = 149597870.7;

describe('the Moon', () => {
  it("meets Meeus' example 47.a (12 April 1992, 0h TD)", () => {
    const m = moonOfDate(2448724.5 - 2451545);
    expect(m.lon).toBeCloseTo(133.162655 + 0.7 / 3600, 5);
    expect(m.lat).toBeCloseTo(-3.229126, 5);
    expect(m.km).toBeCloseTo(368409.7, 0);
  });

  it('is within 20″ and 30 km of Astronomy Engine from 1900 to 2100', () => {
    let worst = 0, km = 0;
    for (let d = -36525; d <= 36525; d += 13.37) {
      const ref = ecl(A.GeoMoon(A.AstroTime.FromTerrestrialTime(d)));
      const mine = moonPosition(d);
      worst = Math.max(worst, angle(mine, ref) * 3600);
      km = Math.max(km, Math.abs(length(mine) - length(ref) * AU));
    }
    console.log(`Moon: worst ${worst.toFixed(1)}″, ${km.toFixed(1)} km`);
    expect(worst).toBeLessThan(20);
    expect(km).toBeLessThan(30);
  });

  it('is turned as Astronomy Engine has it, librations included', () => {
    let pole = 0, lib = 0;
    for (let d = -18000; d <= 18000; d += 91.7) {
      const t = A.AstroTime.FromTerrestrialTime(d);
      system.update(d);
      const f = system.frame(moon);
      pole = Math.max(pole, angle(f.z, ecl(A.RotationAxis(A.Body.Moon, t).north)));
      const toEarth = normalize(sub(system.pos[earth.index], system.pos[moon.index]));
      const lon = Math.atan2(dot(toEarth, f.y), dot(toEarth, f.x)) / DEG, lat = Math.asin(dot(toEarth, f.z)) / DEG;
      const ref = A.Libration(t);
      const elon = ((ref.elon + 540) % 360) - 180;
      lib = Math.max(lib, Math.abs(lon - elon), Math.abs(lat - ref.elat));
    }
    console.log(`pole ${pole.toFixed(4)}°, libration ${lib.toFixed(3)}°`);
    expect(pole).toBeLessThan(0.01);
    expect(lib).toBeLessThan(0.1);
  });

  it('lies on the line drawn for its orbit', () => {
    for (const d of [daysFromDate(Date.UTC(2026, 11, 12)), -20000, 15000.3]) {
      system.update(d);
      const el = system.ellipses[moon.index]!;
      expect(length(sub(pointOnEllipse(el, el.E), system.rel[moon.index]))).toBeLessThan(1);
      expect(el.e).toBeGreaterThan(0.02);
      expect(el.e).toBeLessThan(0.08);
    }
  });
});
