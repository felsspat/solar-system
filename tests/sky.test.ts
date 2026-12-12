// The sky from the ground: where things stand (against Astronomy Engine) and how bright the sky is (against
// published values of the model and measured skies).
import fs from 'node:fs';
import * as A from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { equatorialDirection, eclipticFromEquatorial } from '../src/astro/math';
import { USUAL_SATELLITE, apparentMagnitude, satelliteMagnitude } from '../src/astro/magnitude';
import { SkyModel, altAz, artificialFromSqm, magFromNL, nLFromMag, observer, skyNow, type Place } from '../src/astro/sky';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';

const system = new SolarSystem((bodies as BodiesFile).bodies);
const PLACES: [string, Place][] = [
  ['Munich', { lat: 48.137, lon: 11.575, height: 520 }],
  ['Sydney', { lat: -33.87, lon: 151.21, height: 30 }],
  ['Mauna Kea', { lat: 19.82, lon: -155.47, height: 4200 }],
];
const TIMES = ['2026-12-12T21:00:00Z', '2027-06-21T03:30:00Z', '2030-03-01T12:00:00Z'];

describe('where things stand in the sky (against Astronomy Engine, no refraction)', () => {
  const diff = (a: { alt: number; az: number }, b: { altitude: number; azimuth: number }) => {
    const dAz = Math.abs(((a.az - b.azimuth + 540) % 360) - 180) * Math.cos(a.alt * Math.PI / 180);
    return Math.hypot(a.alt - b.altitude, dAz);
  };
  it('puts the Sun, Jupiter and Sirius where they are', () => {
    let worst = { sun: 0, jupiter: 0, sirius: 0, moon: 0 };
    for (const [, place] of PLACES) for (const iso of TIMES) {
      const ms = Date.parse(iso);
      system.update(daysFromDate(ms));
      const t = A.MakeTime(new Date(ms));
      const obs = new A.Observer(place.lat, place.lon, place.height);
      const o = observer(system, place);
      const ref = (body: A.Body) => {
        const eq = A.Equator(body, t, obs, true, true);
        return A.Horizon(t, obs, eq.ra, eq.dec);
      };
      const mine = (id: string) => altAz(o, [0, 1, 2].map(k => system.pos[system.get(id)!.index][k] - o.pos[k]) as [number, number, number]);
      worst.sun = Math.max(worst.sun, diff(altAz(o, o.pos.map(v => -v) as [number, number, number]), ref(A.Body.Sun)));
      worst.jupiter = Math.max(worst.jupiter, diff(mine('jupiter'), ref(A.Body.Jupiter)));
      worst.moon = Math.max(worst.moon, diff(mine('moon'), ref(A.Body.Moon)));
      // Sirius, J2000 (HYG): RA 6h45m08.9s, Dec −16°42′58″; Astronomy Engine precesses it to the date.
      const ra = 6.752477, dec = -16.716116;
      const v = A.RotateVector(A.Rotation_EQJ_EQD(t), A.VectorFromSphere(new A.Spherical(dec, ra * 15, 1), t));
      const s = A.EquatorFromVector(v);
      const h = A.Horizon(t, obs, s.ra, s.dec);
      worst.sirius = Math.max(worst.sirius, diff(altAz(o, eclipticFromEquatorial(equatorialDirection(ra * 15, dec))), h));
    }
    console.log('largest difference in the sky (degrees):', JSON.stringify(worst, (_, v) => typeof v === 'number' ? +v.toFixed(3) : v));
    // Planet tables 1–10′; Earth's rotation a few ′; aberration (20″) and nutation are not modelled.
    expect(worst.sun).toBeLessThan(0.15);
    expect(worst.jupiter).toBeLessThan(0.3);
    expect(worst.sirius).toBeLessThan(0.15);
    // Mean lunar elements: up to ~5° off, plus parallax handled by the observer position.
    expect(worst.moon).toBeLessThan(6);
  });
});

describe('how bright the sky is (Schaefer 1998)', () => {
  const place: Place = { lat: 30, lon: 0, height: 1000 };
  const dark = (extra: Partial<ConstructorParameters<typeof SkyModel>[0]> = {}) =>
    new SkyModel({ place, year: 1998.1, sunAlt: -40, moonAlt: -40, moonElongation: 0, artificial: 0, ...extra });

  it('converts sky brightness like the paper (54 nL ≈ 22.0 mag/arcsec²)', () => {
    expect(nLFromMag(22)).toBeCloseTo(53.9, 0);
    expect(magFromNL(nLFromMag(19.3))).toBeCloseTo(19.3, 9);
    expect(artificialFromSqm(22)).toBe(0);
  });

  it('reproduces the example of the article: 61 nL lets the eye reach 6.56 mag before extinction', () => {
    expect(SkyModel.limitAgainst(61)).toBeCloseTo(6.56, 1);
  });

  it('gives a dark natural sky of about 21.6–22.0 mag/arcsec² and a naked-eye limit of 6–7 mag', () => {
    const m = dark();
    const b = m.brightness(90, 120, 120);
    expect(magFromNL(b.total)).toBeGreaterThan(21.3);
    expect(magFromNL(b.total)).toBeLessThan(22.2);
    expect(m.limit(90, 120, 120)).toBeGreaterThan(6);
    expect(m.limit(90, 120, 120)).toBeLessThan(7);
    expect(m.extinction(90)).toBeGreaterThan(0.12); // V extinction 0.12–0.35 mag per air mass
    expect(m.extinction(90)).toBeLessThan(0.35);
  });

  it('lets a full moon high up brighten the zenith to about 17–19 mag/arcsec²', () => {
    const b = dark({ moonAlt: 60, moonElongation: 180 }).brightness(90, 30, 130);
    expect(magFromNL(b.total)).toBeGreaterThan(17);
    expect(magFromNL(b.total)).toBeLessThan(19);
  });

  it('ends twilight as the Sun sinks: bright at −6°, nearly dark at −18°', () => {
    const z = (sunAlt: number) => magFromNL(dark({ sunAlt }).brightness(90, 120, 90 - sunAlt).total);
    expect(z(-6)).toBeLessThan(15);
    expect(z(-12)).toBeGreaterThan(z(-6) + 3);
    expect(z(-18)).toBeGreaterThan(21.3);
    expect(dark({ sunAlt: 30 }).limit(90, 120, 60)).toBeLessThan(-2); // daytime: only Venus at best
  });

  it('loses stars under light pollution like measured city skies (Sky Quality Meter 18 → about 4 mag)', () => {
    const lim = (sqm: number) => dark({ artificial: artificialFromSqm(sqm) }).limit(90, 120, 120);
    expect(lim(18)).toBeGreaterThan(3.3);
    expect(lim(18)).toBeLessThan(4.8);
    expect(lim(20)).toBeGreaterThan(lim(18));
    expect(lim(21.5)).toBeGreaterThan(lim(20));
  });
});

describe('constellations.json', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../public/data/constellations.json', import.meta.url), 'utf8'));
  it('has the 88 constellations, every line point on a known star, names in German and English', () => {
    expect(data.constellations.length).toBe(88);
    for (const c of data.constellations) {
      expect(c.de && c.en, c.id).toBeTruthy();
      for (const line of c.lines) for (const p of line) expect(p[2], c.id).not.toBeNull();
    }
  });
});

it('skyNow tells day from night', () => {
  const place = PLACES[0][1];
  system.update(daysFromDate(Date.parse('2026-12-12T12:00:00Z')));
  expect(skyNow(system, place, 2026.95, 0).sun.alt).toBeGreaterThan(10); // Munich, noon in December: ~18°
  system.update(daysFromDate(Date.parse('2026-12-12T23:00:00Z')));
  expect(skyNow(system, place, 2026.95, 0).sun.alt).toBeLessThan(-40);
});

it('gives the planets the magnitudes Astronomy Engine gives (Saturn without rings)', () => {
  const worst: Record<string, number> = {};
  for (const iso of ['2024-01-01T00:00:00Z', '2026-12-12T21:00:00Z', '2029-05-05T00:00:00Z', '2031-09-30T00:00:00Z']) {
    const ms = Date.parse(iso);
    system.update(daysFromDate(ms));
    const t = A.MakeTime(new Date(ms));
    const earth = system.pos[system.get('earth')!.index];
    for (const [id, body] of [['mercury', A.Body.Mercury], ['venus', A.Body.Venus], ['mars', A.Body.Mars], ['jupiter', A.Body.Jupiter],
      ['uranus', A.Body.Uranus], ['neptune', A.Body.Neptune], ['moon', A.Body.Moon]] as const) {
      const mine = apparentMagnitude(id, system.pos[system.get(id)!.index], earth)!;
      worst[id] = Math.max(worst[id] ?? 0, Math.abs(mine - A.Illumination(body, t).mag));
    }
  }
  console.log('largest magnitude difference:', JSON.stringify(worst, (_, v) => typeof v === 'number' ? +v.toFixed(2) : v));
  for (const [id, d] of Object.entries(worst)) expect(d, id).toBeLessThan(id === 'moon' ? 0.6 : id === 'mercury' ? 0.5 : 0.25);
});

describe('satellites', () => {
  it('are as bright as listed, and beyond the eye far out', () => {
    const sun: [number, number, number] = [1, 0, 0], eye: [number, number, number] = [0, 0, 0];
    expect(satelliteMagnitude(-1.8, [0, 0, 1000], eye, sun)).toBeCloseTo(-1.8, 5); // half lit at 1000 km
    expect(satelliteMagnitude(-1.8, [-1000, 0, 0], eye, sun)).toBeCloseTo(-3.04, 2); // fully lit
    expect(satelliteMagnitude(USUAL_SATELLITE, [0, 0, 1.5e6], eye, sun)).toBeGreaterThan(20); // at L2
    expect(satelliteMagnitude(3.9, [0, 0, 36000], eye, sun)).toBeGreaterThan(8);
  });
});
