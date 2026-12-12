// Spacecraft: Earth satellites placed over the right point of the ground, sane heights; probes where Horizons has them,
// and the curve between samples close to the samples left out.
import fs from 'node:fs';
import { eciToGeodetic, gstime, json2satrec, propagate } from 'satellite.js';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';
import { AU_KM, DEG, dot, length, sub } from '../src/astro/math';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { J2000_JD, daysFromDate } from '../src/astro/time';

const file = JSON.parse(fs.readFileSync(new URL('../public/data/spacecraft.json', import.meta.url), 'utf8')) as SpacecraftFile;
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(spacecraftBodies(file));

describe('satellites around the Earth', () => {
  // Consistency of the conversion (TEME → Earth-fixed → our IAU Earth); how right the Earth turns is checked in verify.test.ts.
  it('stand over the ground point SGP4 gives, at the height SGP4 gives', () => {
    const iss = file.earth.find(s => s.norad === 25544)!;
    const satrec = json2satrec(iss.omm);
    const epoch = Date.parse(iss.omm.EPOCH + 'Z');
    let worst = 0;
    for (let h = 0; h < 48; h += 1.7) {
      const ms = epoch + h * 3600e3;
      system.update(daysFromDate(ms));
      const b = system.get(iss.id)!;
      const r = sub(system.pos[b.index], system.pos[system.get('earth')!.index]);
      // Our place in Earth-fixed axes (IAU frame): latitude and longitude of the point below.
      const f = system.frame(system.get('earth')!);
      const x = dot(r, f.x), y = dot(r, f.y), z = dot(r, f.z);
      const lat = Math.atan2(z, Math.hypot(x, y)) / DEG, lon = Math.atan2(y, x) / DEG;
      const date = new Date(ms);
      const geo = eciToGeodetic(propagate(satrec, date)!.position, gstime(date));
      // Geocentric vs geodetic latitude differ by up to 0.19°: compare on the sphere with that allowance.
      const dLat = Math.abs(lat - geo.latitude / DEG), dLon = Math.abs(((lon - geo.longitude / DEG + 540) % 360) - 180) * Math.cos(lat * DEG);
      worst = Math.max(worst, Math.hypot(Math.max(0, dLat - 0.2), dLon));
      expect(length(r) - 6371).toBeGreaterThan(330);
      expect(length(r) - 6371).toBeLessThan(470);
    }
    console.log('ISS ground point, largest difference (degrees):', worst.toFixed(3));
    // Our Earth turns by the IAU model, SGP4 by GMST: they agree to a few arc minutes.
    expect(worst).toBeLessThan(0.15);
  });

  it('keeps geostationary weather satellites at about 35 800 km', () => {
    system.update(daysFromDate(Date.parse(file.fetched)));
    for (const s of file.earth.filter(s => s.kind === 'weather' && Number(s.omm.MEAN_MOTION) < 1.1)) {
      const b = system.get(s.id)!;
      const h = length(sub(system.pos[b.index], system.pos[system.get('earth')!.index])) - 6378;
      expect(h, s.name).toBeGreaterThan(35000);
      expect(h, s.name).toBeLessThan(36600);
    }
  });
});

describe('probes and telescopes far out', () => {
  it('put Voyager 1 about 170 AU from the Sun at the end of 2026, Webb about 1.5 million km from the Earth', () => {
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    const v1 = system.pos[system.get('sc-31')!.index];
    expect(length(v1) / AU_KM).toBeGreaterThan(165);
    expect(length(v1) / AU_KM).toBeLessThan(175);
    const jwst = sub(system.pos[system.get('sc-170')!.index], system.pos[system.get('earth')!.index]);
    expect(length(jwst)).toBeGreaterThan(1.0e6);
    expect(length(jwst)).toBeLessThan(2.0e6);
  });

  it('interpolate between samples: leaving out every other sample, the curve still meets it', () => {
    for (const s of file.deep) {
      const half = { ...s, xyz: s.xyz.filter((_, k) => Math.floor(k / 3) % 2 === 0), step: s.step * 2, jd0: s.jd0 };
      const [body] = spacecraftBodies({ fetched: '', earth: [], deep: [half] });
      let worst = 0;
      const n = s.xyz.length / 3;
      for (let i = 1; i < n - 2; i += 2) {
        const p = body.track!(s.jd0 - J2000_JD + i * s.step, system)!;
        const q = s.xyz.slice(i * 3, i * 3 + 3);
        const r = Math.hypot(q[0], q[1], q[2]);
        // The first days after launch (close to the Earth, fast) are coarse: 2-day steps cannot follow them.
        if (s.centre === 'earth' && r < 5e5) continue;
        worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / r);
      }
      // Relative to the distance from the centre, with twice the real step. The cubic's error falls with the 4th power
      // of the step, so the real curve is ~16 times better: Parker at perihelion (190 km/s) ~0.2 %, the others far less.
      expect(worst, s.name).toBeLessThan(s.name === 'Parker Solar Probe' ? 0.04 : 0.02); // flybys (Venus, Earth, Mercury) bend the path sharply
    }
  });

  it('are unknown outside their data', () => {
    system.update(daysFromDate(Date.parse('2019-06-01T00:00:00Z')));
    expect(system.known(system.get('sc-170')!)).toBe(false); // Webb launched in December 2021
    system.update(daysFromDate(Date.parse('2026-12-12T00:00:00Z')));
    expect(system.known(system.get('sc-170')!)).toBe(true);
  });
});
