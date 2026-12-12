// Checks the viewer's positions against an independent, well-tested ephemeris: Astronomy Engine (Don Cross, MIT),
// itself validated against JPL Horizons and NOVAS. Runs offline. Prints a table of the errors; the limits below are
// what the sources promise (JPL approximate elements, mean moon elements), with some margin.
import fs from 'node:fs';
import * as A from 'astronomy-engine';
import { afterAll, describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { AU_KM, DEG, type V3, dot, eclipticFromEquatorial, length, normalize, sub } from '../src/astro/math';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

const system = new SolarSystem((bodies as BodiesFile).bodies);
const toEcl = A.Rotation_EQJ_ECL();
const ecl = (v: A.Vector): V3 => {
  const r = A.RotateVector(toEcl, v);
  return [r.x, r.y, r.z];
};
const angle = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) / DEG;
const at = (iso: string) => {
  const ms = Date.parse(iso);
  system.update(daysFromDate(ms));
  return A.MakeTime(new Date(ms));
};
const pos = (id: string) => system.pos[system.get(id)!.index].map(v => v / AU_KM) as V3;

// The results go to src/data/verification.json, which the page shows in its 'Sources and tests' window.
type Check = 'helio' | 'sky' | 'dist' | 'around' | 'rotation' | 'eclipse';
const results: { body: string; check: Check; worst: number; unit: string; limit: number }[] = [];
const report: string[] = [];
const row = (body: string, check: Check, worst: number, unit: string, limit: number) => {
  const digits = unit === '°' ? 2 : 1;
  results.push({ body, check, worst: +worst.toFixed(digits), unit, limit });
  report.push(`${(body + ': ' + check).padEnd(20)} ${worst.toFixed(digits).padStart(8)} ${unit.padEnd(2)}  (limit ${limit} ${unit})`);
};
afterAll(() => {
  console.log('\nLargest error over all test dates:\n' + report.join('\n'));
  const version = JSON.parse(fs.readFileSync(new URL('../node_modules/astronomy-engine/package.json', import.meta.url), 'utf8')).version;
  const out = JSON.stringify({ reference: `Astronomy Engine ${version}`, from: DATES[0].slice(0, 10), to: '2050', dates: DATES.length, results }, null, 1) + '\n';
  const file = new URL('../src/data/verification.json', import.meta.url);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== out) fs.writeFileSync(file, out);
});

// Every 7 years from 1950 to 2050 (the planet table is fitted for 1800–2050), plus today.
const DATES = [...Array.from({ length: 15 }, (_, k) => `${1950 + 7 * k}-0${1 + (k % 9)}-15T00:00:00Z`), '2026-12-12T12:00:00Z'];

const PLANETS: [string, A.Body, number][] = [
  // id, body, limit in arc minutes as seen from the Sun (JPL: Jupiter and Saturn worst, up to ~10′)
  ['mercury', A.Body.Mercury, 3], ['venus', A.Body.Venus, 3], ['earth', A.Body.Earth, 3], ['mars', A.Body.Mars, 3],
  ['jupiter', A.Body.Jupiter, 15], ['saturn', A.Body.Saturn, 20], ['uranus', A.Body.Uranus, 5], ['neptune', A.Body.Neptune, 5],
];

describe('compared with Astronomy Engine', () => {
  it('puts the planets where they are, seen from the Sun and in the sky seen from Earth', () => {
    for (const [id, body, limit] of PLANETS) {
      let helio = 0, sky = 0, dist = 0;
      for (const d of DATES) {
        const t = at(d);
        const mine = pos(id), ref = ecl(A.HelioVector(body, t));
        helio = Math.max(helio, angle(mine, ref) * 60);
        dist = Math.max(dist, Math.abs(length(mine) / length(ref) - 1) * 100);
        if (id !== 'earth') {
          const geo = ecl(A.GeoVector(body, t, false));
          sky = Math.max(sky, angle(sub(mine, pos('earth')), geo) * 60);
        }
      }
      row(id, 'helio', helio, '′', limit);
      if (id !== 'earth') row(id, 'sky', sky, '′', limit * 3);
      row(id, 'dist', dist, '%', 0.5);
      expect(helio, id).toBeLessThan(limit);
      if (id !== 'earth') expect(sky, id).toBeLessThan(limit * 3);
      expect(dist, id).toBeLessThan(0.5);
    }
  });

  it('puts Pluto where it is (osculating elements of 2016, within a few decades of that)', () => {
    let worst = 0;
    for (const d of ['1990-01-01T00:00:00Z', '2005-06-01T00:00:00Z', '2016-07-31T00:00:00Z', '2026-12-12T12:00:00Z', '2040-01-01T00:00:00Z']) {
      const t = at(d);
      worst = Math.max(worst, angle(pos('pluto'), ecl(A.HelioVector(A.Body.Pluto, t))) * 60);
    }
    row('pluto', 'helio', worst, '′', 30);
    expect(worst).toBeLessThan(30);
  });

  it('puts the Sun where it is in the sky', () => {
    let worst = 0;
    for (const d of DATES) {
      const t = at(d);
      worst = Math.max(worst, angle(sub([0, 0, 0], pos('earth')), ecl(A.GeoVector(A.Body.Sun, t, false))) * 60);
    }
    row('sun', 'sky', worst, '′', 3);
    expect(worst).toBeLessThan(3);
  });

  it('puts the Moon where it is in the sky (lunar theory)', () => {
    let worst = 0, dist = 0;
    for (const d of DATES) {
      const t = at(d);
      const mine = sub(pos('moon'), pos('earth'));
      const ref = ecl(A.GeoMoon(t));
      worst = Math.max(worst, angle(mine, ref) * 60);
      dist = Math.max(dist, Math.abs(length(mine) / length(ref) - 1) * 100);
    }
    row('moon', 'sky', worst, '′', 1);
    row('moon', 'dist', dist, '%', 0.1);
    expect(worst).toBeLessThan(1);
    expect(dist).toBeLessThan(0.1);
  });

  it('puts the Galilean moons where they are around Jupiter', () => {
    const names = ['io', 'europa', 'ganymede', 'callisto'] as const;
    const worst = { io: 0, europa: 0, ganymede: 0, callisto: 0 };
    for (const d of DATES) {
      const t = at(d);
      const ref = A.JupiterMoons(t);
      for (const n of names) {
        const mine = sub(pos(n), pos('jupiter'));
        const s = ref[n];
        worst[n] = Math.max(worst[n], angle(mine, ecl(new A.Vector(s.x, s.y, s.z, s.t))));
      }
    }
    for (const n of names) {
      row(n, 'around', worst[n], '°', 10);
      expect(worst[n], n).toBeLessThan(10);
    }
  });

  it('turns the Earth right (Greenwich meridian, in J2000 so precession does not count)', () => {
    let worst = 0;
    for (const d of DATES) {
      const t = at(d);
      const f = system.frame(system.get('earth')!);
      // Astronomy Engine: direction from the Earth's centre to latitude 0°, longitude 0°, in J2000 equatorial.
      const ref = ecl(A.ObserverVector(t, new A.Observer(0, 0, 0), false));
      worst = Math.max(worst, angle(f.x, ref) * 60);
    }
    // ~3′ come from the IAU model itself (no nutation, linear precession). After 2026 Astronomy Engine uses a predicted
    // ΔT (75 s in 2026) while the measured value is 69 s: the Earth turned faster lately. 3′ are 5 km at the equator.
    row('earth', 'rotation', worst, '′', 10);
    expect(worst).toBeLessThan(10);
  });

  it('lines up Sun and Moon at the total solar eclipse of 12 August 2026', () => {
    const e = A.SearchGlobalSolarEclipse(A.MakeTime(new Date('2026-08-01T00:00:00Z')));
    const t = at(e.peak.date.toISOString());
    // Seen from the Earth's centre they are 0.9° apart (the shadow falls on Greenland): compared with the reference.
    const toSun = sub([0, 0, 0], pos('earth')), toMoon = sub(pos('moon'), pos('earth'));
    const ref = ecl(A.GeoMoon(t)), refSun = ecl(A.GeoVector(A.Body.Sun, t, false));
    const off = Math.abs(angle(toSun, toMoon) - angle(ref, refSun)) * 60;
    row('moon', 'eclipse', off, '′', 2);
    expect(e.kind).toBe(A.EclipseKind.Total);
    expect(off).toBeLessThan(2);
  });

  it('agrees with the ecliptic of Astronomy Engine', () => {
    // Same frame on both sides: the equatorial x axis is the ecliptic x axis.
    expect(angle(eclipticFromEquatorial([0, 0, 1]), ecl(new A.Vector(0, 0, 1, A.MakeTime(0))))).toBeLessThan(0.01);
  });
});
