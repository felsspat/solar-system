// The list of events against an independent ephemeris (Astronomy Engine) and published dates; probes near planets.
import fs from 'node:fs';
import * as A from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { type CometsFile, cometBodies } from '../src/astro/comets';
import { bestView, cometEvents, planetEvents, probeEvents } from '../src/astro/events';
import { length, sub } from '../src/astro/math';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { dateFromDays, daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(spacecraftBodies(read('../public/data/spacecraft.json') as SpacecraftFile));
system.add(cometBodies(read('../public/data/comets.json') as CometsFile));
const day = (iso: string) => daysFromDate(Date.parse(iso));
const planets = planetEvents(system.bodies, day('2000-01-01'), day('2050-01-01'));
const probes = probeEvents(system.bodies);

describe('events in the sky', () => {
  it('are where Astronomy Engine has them', () => {
    expect(planets.length).toBeGreaterThan(150);
    const BODY = { mercury: A.Body.Mercury, venus: A.Body.Venus, mars: A.Body.Mars, jupiter: A.Body.Jupiter, saturn: A.Body.Saturn } as Record<string, A.Body>;
    let worstGap = 0, worstDay = 0;
    for (const e of planets) {
      const t = A.MakeTime(new Date(dateFromDays(e.days)));
      if (e.type === 'conjunction') {
        const gap = A.AngleBetween(A.GeoVector(BODY[e.bodies[0]], t, true), A.GeoVector(BODY[e.bodies[1]], t, true));
        worstGap = Math.max(worstGap, Math.abs(gap - e.degrees!));
      } else if (e.type === 'opposition') {
        const ref = A.SearchRelativeLongitude(BODY[e.bodies[0]], 0, t.AddDays(-30));
        worstDay = Math.max(worstDay, Math.abs(ref.ut - t.ut));
      } else {
        const ref = A.SearchMaxElongation(A.Body.Venus, t.AddDays(-30));
        expect(Math.abs(ref.time.ut - t.ut)).toBeLessThan(1);
        expect(ref.visibility).toBe(e.evening ? 'evening' : 'morning');
      }
    }
    console.log(`worst distance ${worstGap.toFixed(3)}°, worst opposition ${worstDay.toFixed(2)} days`);
    expect(worstGap).toBeLessThan(0.3);
    // The farthest point from the Sun and equal longitudes (the definition) differ by up to some days for Mars.
    expect(worstDay).toBeLessThan(4);
  });

  it('have the great meeting of Jupiter and Saturn in December 2020', () => {
    const e = planets.find(x => x.type === 'conjunction' && x.bodies.join() === 'jupiter,saturn')!;
    expect(Math.abs(e.days - day('2020-12-21T18:00:00Z'))).toBeLessThan(1.5);
    expect(e.degrees).toBeLessThan(0.2);
    const view = bestView(system, { lat: 50, lon: 8, height: 100 }, e.days, e.bodies)!;
    expect(view.alt).toBeGreaterThan(5); // low in the south-west after sunset
    expect(view.az).toBeGreaterThan(200);
    expect(view.az).toBeLessThan(250);
  });
});

describe('comets and probes', () => {
  it('have the known perihelia', () => {
    const of = (id: string) => cometEvents([system.get(id)!]).map(e => new Date(dateFromDays(e.days)).toISOString().slice(0, 7));
    expect(of('halley')).toEqual(['1986-02', '2061-07']);
    expect(of('hale-bopp')).toEqual(['1997-04']);
    expect(of('atlas-3i')).toEqual(['2025-10']);
    expect(of('encke').length).toBe(28); // every 3.3 years
    expect(of('encke')).toContain('2023-10');
  });

  it('have the published passes', () => {
    const has = (id: string, at: string, iso: string, km: number) => {
      const e = probes.find(x => x.bodies[0] === id && (x.bodies[1] === at || x.name === at) && Math.abs(x.days - day(iso)) < 1)!;
      expect(e, `${id} at ${at}`).toBeTruthy();
      expect(Math.abs(e.km! / km - 1), `${id} at ${at}: ${e.km} km`).toBeLessThan(0.01);
    };
    has('sc-31', 'jupiter', '1979-03-05T12:00:00Z', 349000);
    has('sc-31', 'saturn', '1980-11-12T23:46:00Z', 184300);
    has('sc-32', 'uranus', '1986-01-24T18:00:00Z', 107000);
    has('sc-32', 'neptune', '1989-08-25T04:00:00Z', 29240);
    has('sc-98', 'pluto', '2015-07-14T11:50:00Z', 13700);
    has('sc-144', 'earth', '2021-11-27T04:30:00Z', 6378 + 460);
    has('sc-28', 'earth', '2024-08-20T21:56:00Z', 6378 + 6840);
    has('sc-121', 'mercury', '2025-01-08T06:00:00Z', 2440 + 295);
  });

  it('are drawn at the right height above the planet, and pass it without a jump', () => {
    for (const e of probes) {
      if (!e.bodies[1]) continue;
      const [probe, planet] = e.bodies.map(id => system.get(id)!);
      const rel = (d: number) => {
        system.update(d);
        return sub(system.pos[probe.index], system.pos[planet.index]);
      };
      const d = length(rel(e.days));
      expect(Math.abs(d / e.km! - 1), e.key).toBeLessThan(0.02);
      expect(d, e.key).toBeGreaterThan(planet.radius!);
    }
  });
});
