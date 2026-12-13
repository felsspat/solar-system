// Every stop of the guided tours exists, has both languages, and what the texts say fits the data.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type CometsFile, cometBodies } from '../src/astro/comets';
import { solarEclipseAt } from '../src/astro/eclipses';
import { AU_KM, type V3, add, dot, length, normalize, sub } from '../src/astro/math';
import { type RoversFile, roverBodies } from '../src/astro/rovers';
import { type MissionFile, type MissionHead, missionBodies } from '../src/astro/missions';
import { moonInShadow } from '../src/astro/shadow';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import heads from '../src/data/missions.json';
import tours from '../src/data/tours.json';
import type { BodiesFile, StarsFile } from '../src/data/types';
import type { Tour } from '../src/tours';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(spacecraftBodies(read('../public/data/spacecraft.json') as SpacecraftFile));
system.add(cometBodies(read('../public/data/comets.json') as CometsFile));
const missions = missionBodies(heads as MissionHead[], async f => read(`../public/data/missions/${f}.json`) as MissionFile);
system.add(missions);
beforeAll(async () => { for (const m of missions) await m.craft!.mission!.load(); });
const rovers = read('../public/data/rovers.json') as RoversFile;
system.add(roverBodies(rovers));
const stars = (read('../public/data/stars.json') as StarsFile).stars;
const day = (iso: string) => daysFromDate(Date.parse(iso));
const gap = (a: string, b: string, iso: string) => {
  system.update(day(iso));
  return length(sub(system.pos[system.get(a)!.index], system.pos[system.get(b)!.index]));
};

/** Speed around the Sun, km/s. */
const speed = (id: string, iso: string) => {
  const at = (d: number) => {
    system.update(d);
    return [...system.pos[system.get(id)!.index]] as [number, number, number];
  };
  return length(sub(at(day(iso) + 0.05), at(day(iso) - 0.05))) / 8640;
};

describe('guided tours', () => {
  it('have targets that exist and are known at the time, and texts in both languages', () => {
    for (const tour of tours.tours as Tour[]) for (const s of tour.stops) {
      const where = `${tour.id}: ${s.title.en}`;
      for (const t of [tour.title, tour.intro, s.title, s.text]) expect(t.de && t.en, where).toBeTruthy();
      if (s.date) expect(Number.isFinite(day(s.date)), where).toBe(true);
      for (const x of s.terms ?? []) for (const t of [x.name, x.text]) expect(t.de && t.en, where).toBeTruthy();
      for (const m of s.marks ?? []) expect(system.get(m.body), where).toBeTruthy();
      for (const m of s.moons ?? []) expect(system.get(m)?.kind, where).toBe('moon');
      if (s.demo) continue; // tests/flight.test.ts, tests/trips.test.ts
      if (s.until) expect(day(s.until), where).toBeGreaterThan(day(s.date!));
      const [kind, id] = (s.target ?? `body=${s.sky!.at}`).split('=');
      if (kind === 'star') {
        expect(stars.some(x => x.name === id), where).toBe(true);
        continue;
      }
      expect(system.get(id), where).toBeTruthy();
      for (const d of [s.date ?? '2026-12-12T12:00Z', s.until ?? s.date ?? '2028-06-01T00:00Z']) {
        system.update(day(d));
        expect(system.known(system.get(id)!), `${where} ${d}`).toBe(true);
      }
    }
  });

  it('tell the truth about the Voyagers', () => {
    expect(Math.abs(gap('sc-31', 'jupiter', '1979-03-05T12:05Z') - 71492 - 280000)).toBeLessThan(10000);
    expect(gap('sc-32', 'neptune', '1989-08-25T03:56Z') - 24764).toBeLessThan(5000);
    expect(gap('sc-31', 'sun', '1990-02-14T05:00Z') / 1e9).toBeCloseTo(6, 0);
    expect(gap('sc-31', 'sun', '2012-08-25T00:00Z') / AU_KM).toBeCloseTo(121.6, 0);
    const lightDay = 299792.458 * 86400;
    expect(gap('sc-31', 'earth', '2026-11-08T00:00Z')).toBeLessThan(lightDay);
    expect(gap('sc-31', 'earth', '2026-11-22T00:00Z')).toBeGreaterThan(lightDay);
  });

  it('tell the truth about New Horizons', () => {
    expect(gap('sc-98', 'jupiter', '2007-02-28T05:44Z') / 1e6).toBeCloseTo(2.3, 1);
    expect(Math.abs(gap('sc-98', 'pluto', '2015-07-14T11:50Z') - 1188 - 12500)).toBeLessThan(100);
    expect(gap('sc-98', 'earth', '2015-07-14T12:00Z') / 299792.458 / 3600).toBeCloseTo(4.4, 1);
    expect(gap('sc-98', 'sun', '2026-12-12T00:00Z') / AU_KM).toBeGreaterThan(66);
    expect(gap('sc-98', 'earth', '2026-12-12T00:00Z') / 299792.458 / 3600).toBeGreaterThan(9);
    expect(speed('sc-31', '2026-12-12T00:00Z')).toBeGreaterThan(speed('sc-98', '2026-12-12T00:00Z') + 2);
    expect(system.get('charon')!.radius! / system.get('pluto')!.radius!).toBeCloseTo(0.5, 1);
  });

  it('tell the truth about OSIRIS-REx', () => {
    const height = (iso: string) => Math.min(...Array.from({ length: 121 }, (_, k) => gap('sc-64', 'earth', new Date(Date.parse(iso) + (k - 60) * 60e3).toISOString()))) - 6378;
    expect(height('2017-09-22T16:52Z')).toBeCloseTo(17200, -2);
    expect(Math.abs(height('2023-09-24T14:45Z') - 774)).toBeLessThan(5);
    expect(gap('sc-64', 'earth', '2023-09-24T10:42Z')).toBeGreaterThan(100000);
    expect(gap('sc-64', 'earth', '2023-09-24T10:42Z')).toBeLessThan(115000);
    expect(gap('sc-64', 'bennu', '2018-12-03T17:10Z')).toBeCloseTo(19, -0.3);
    expect(gap('sc-64', 'bennu', '2020-10-20T21:50Z')).toBeLessThan(0.23);
    expect(gap('sc-64', 'bennu', '2020-10-20T17:30Z')).toBeGreaterThan(0.7);
    expect(system.get('bennu')!.orbit!.i).toBeCloseTo(6, 0);
    const b = system.get('bennu')!, r = 1.75; // km: half way between the nearest and the farthest point
    expect((2 * Math.PI * Math.sqrt(r ** 3 / b.gm!)) / 86400).toBeCloseTo(2.4, 0);
    expect(Math.sqrt(b.gm! / r) * 1e5).toBeCloseTo(5, 0);
  });

  it('tell the truth about Rosetta', () => {
    const comet = 'churyumov-gerasimenko', { nucleus } = system.get(comet)!.comet!;
    expect(gap('sc-226', 'earth', '2009-11-13T07:45Z') - 6378).toBeCloseTo(2500, -2);
    expect(gap('sc-226', comet, '2014-08-06T09:06Z')).toBeCloseTo(105, -1);
    expect(gap('sc-226', comet, '2014-11-12T08:35Z')).toBeCloseTo(22.5, 0);
    const days = Array.from({ length: 40 }, (_, k) => day('2014-09-16T00:00Z') + k);
    const far = days.map(d => { system.update(d); return length(sub(system.pos[system.get('sc-226')!.index], system.pos[system.get(comet)!.index])); });
    expect(far[0]).toBeCloseTo(29, -1);
    expect(Math.min(...far)).toBeLessThan(10.5);
    expect(gap(comet, 'sun', '2015-08-13T00:00Z') / 1e6).toBeCloseTo(186, 0);
    expect(gap('sc-226', comet, '2015-08-13T00:00Z')).toBeGreaterThan(200);
    expect((nucleus!.period(day('2014-09-01T00:00Z')) - nucleus!.period(day('2016-09-01T00:00Z'))) * 60).toBeCloseTo(21, 0);
    expect(gap('sc-226', comet, '2016-09-30T10:39Z')).toBeLessThan(2.1);
  });

  it('tell the truth about Cassini, Juno and Artemis II', () => {
    const closest = (id: string, at: string, iso: string) => Math.min(...Array.from({ length: 241 }, (_, k) => gap(id, at, new Date(Date.parse(iso) + (k - 120) * 60e3).toISOString())));
    expect(Math.round((closest('sc-82', 'saturn', '2004-07-01T02:40Z') - 60268) / 1000)).toBe(20);
    expect(gap('saturn', 'earth', '2017-09-15T10:31Z') / 299792.458 / 60).toBeCloseTo(83, -0.5);
    expect(closest('sc-61', 'earth', '2013-10-09T19:21Z') - 6378).toBeCloseTo(560, -2);
    expect(Math.abs(closest('sc-1024', 'moon', '2026-04-06T23:01Z') - 1737 - 6500)).toBeLessThan(100);
    const relative = (id: string, at: string, iso: string) => {
      const p = (d: number) => { system.update(d); return sub(system.pos[system.get(id)!.index], system.pos[system.get(at)!.index]); };
      return length(sub(p(day(iso) + 1e-4), p(day(iso) - 1e-4))) / 17.28;
    };
    expect(relative('sc-61', 'jupiter', '2016-07-05T02:49Z')).toBeCloseTo(57.9, 0);
    expect(relative('sc-82', 'saturn', '2017-09-15T10:26Z')).toBeCloseTo(34, 0);
    expect(relative('sc-1024', 'earth', '2026-04-10T23:47Z')).toBeGreaterThan(10);
  });

  it('tell the truth about Apollo 11', () => {
    const up = (body: string, lat: number, lon: number, to: string, iso: string) => {
      system.update(day(iso));
      const b = system.get(body)!, p = system.pos[b.index], g = system.ground(b, lat, lon), way = sub(system.pos[system.get(to)!.index], add(p, g));
      return (Math.asin(dot(way, g) / length(way) / length(g)) * 180) / Math.PI;
    };
    // Morning at the landing site: the Sun some 10° up. Moon over California and Australia at the first step; not over Europe.
    expect(up('moon', 0.674, 23.473, 'sun', '1969-07-20T20:17:40Z')).toBeCloseTo(10.5, -0.3);
    expect(up('earth', 35.426, -116.89, 'moon', '1969-07-21T02:56Z')).toBeGreaterThan(5);
    expect(up('earth', -35.584, 148.977, 'moon', '1969-07-21T02:56Z')).toBeGreaterThan(5);
    expect(up('earth', 51, 10, 'moon', '1969-07-21T02:56Z')).toBeLessThan(0);
    // Splashdown shortly before sunrise. All six sites on the near side, by day at the date shown.
    const dawn = up('earth', 13.3, -169.15, 'sun', '1969-07-24T16:50Z');
    expect(dawn).toBeLessThan(0);
    expect(dawn).toBeGreaterThan(-12);
    const last = (tours.tours as Tour[]).find(t => t.id === 'apollo-11')!.stops.at(-1)!;
    expect(last.marks).toHaveLength(6);
    for (const m of last.marks!) for (const to of ['earth', 'sun']) expect(up('moon', m.lat, m.lon, to, last.date!), m.name.en).toBeGreaterThan(30);
    // The stage: past the Moon a good 3300 km up, just under three hours after 17:22.
    const near = Array.from({ length: 400 }, (_, k) => gap('sc-399110', 'moon', new Date(Date.parse('1969-07-19T17:22Z') + k * 60e3).toISOString()));
    const least = Math.min(...near);
    expect(least - 1737).toBeGreaterThan(3300);
    expect(least - 1737).toBeLessThan(3450);
    expect(near.indexOf(least) / 60).toBeGreaterThan(2.7);
    expect(near.indexOf(least) / 60).toBeLessThan(3);
  });

  it("tell the truth about Saturn's rings", () => {
    const gm = system.get('saturn')!.gm!, round = (r: number) => (2 * Math.PI * Math.sqrt(r ** 3 / gm)) / 3600;
    // The inner edge of the Cassini Division runs twice while Mimas runs once (Saturn's flattening aside).
    expect((360 / system.get('mimas')!.orbit!.n!) * 24 / round(117580)).toBeCloseTo(2, 1);
    expect((2 * 136775) / 384400).toBeCloseTo(0.71, 2);
    // 10 m to 273 550 km as 0.1 mm to 2.7 km.
    expect((2 * 136775e3 / 10) * 1e-4).toBeCloseTo(2700, -2);
    system.update(day('2025-03-23T16:00Z'));
    const saturn = system.get('saturn')!, way = normalize(sub(system.pos[system.get('earth')!.index], system.pos[saturn.index]));
    expect(Math.abs((Math.asin(dot(way, system.frame(saturn).z)) * 180) / Math.PI)).toBeLessThan(0.1);
    expect(system.get('prometheus')!.orbit!.a).toBeLessThan(140180);
    expect(system.get('pandora')!.orbit!.a).toBeGreaterThan(140180);
  });

  it('tell the truth about the exoplanets', () => {
    const star = (name: string) => stars.find(s => s.name === name)!, planet = (s: string, p: string) => star(s).planets!.find(x => x.name === p)!;
    const far = (name: string) => length(star(name).pos as V3);
    expect(star('PSR B1257+12').planets!.map(p => p.year).sort()).toEqual([1992, 1992, 1994]);
    expect(far('Helvetios')).toBeCloseTo(51, 0);
    expect(planet('Helvetios', '51 Peg b').period).toBeCloseTo(4.2, 1);
    expect(1 / planet('Helvetios', '51 Peg b').a!).toBeCloseTo(19, 0);
    const seven = star('TRAPPIST-1').planets!;
    expect(seven).toHaveLength(7);
    expect(Math.max(...seven.map(p => p.a!)) * 3).toBeLessThan(0.387);
    const dive = planet('HD 80606', 'HD 80606 b');
    expect(dive.period).toBeCloseTo(111, 0);
    expect(1 / (dive.a! * (1 - dive.e!))).toBeCloseTo(32, 0);
    const hot = planet('KELT-9', 'KELT-9 b').teq!;
    expect(hot - 273).toBeCloseTo(3600, -2);
    expect(hot).toBeGreaterThan(star('TRAPPIST-1').teff!);
    expect(star('HR 8799').planets).toHaveLength(4);
    expect(Math.max(...star('HR 8799').planets!.map(p => p.period!)) / 365.25).toBeGreaterThan(400);
    expect(Math.min(...star('HR 8799').planets!.map(p => p.mass!)) / 317.8).toBeGreaterThan(5);
    expect(planet('Proxima Centauri', 'Proxima Cen b').teq).toBeLessThan(255);
    expect((far('Proxima Centauri') * 299792.458) / 17).toBeGreaterThan(70000);
    expect(stars.reduce((n, s) => n + (s.planets?.length ?? 0), 0)).toBeGreaterThan(6000);
  });

  it('tell the truth about the comets', () => {
    expect(speed('halley', '2023-12-09T00:00Z')).toBeCloseTo(0.9, 1);
    expect(gap('halley', 'sun', '2023-12-09T00:00Z')).toBeGreaterThan(gap('neptune', 'sun', '2023-12-09T00:00Z'));
    // 2061 on the Earth's side of the Sun, 1986 behind it.
    expect(gap('halley', 'earth', '2061-07-28T17:00Z') / AU_KM).toBeLessThan(0.5);
    expect(gap('halley', 'earth', '1986-02-09T11:00Z') / AU_KM).toBeGreaterThan(1.5);
    expect(speed('oumuamua', '2017-09-09T12:00Z')).toBeCloseTo(87.3, 0);
    expect(gap('atlas-3i', 'mars', '2025-10-03T04:20Z') / 1e6).toBeCloseTo(29, 0);
    for (const id of ['oumuamua', 'borisov']) expect(speed('atlas-3i', '2026-12-12T00:00Z')).toBeGreaterThan(speed(id, '2026-12-12T00:00Z'));
    const encke = system.get('encke')!.comet!.conicAt(day('2027-02-10T00:00Z'));
    expect(Math.abs(encke.tp - day('2027-02-10T00:00Z'))).toBeLessThan(1);
    expect(encke.q / AU_KM).toBeLessThan(0.387);
  });

  it('tell the truth about the rovers', () => {
    const rover = (id: string) => rovers.rovers.find(r => r.id === id)!;
    expect(rovers.rovers.filter(r => r.kind === 'rover')).toHaveLength(6);
    expect(rover('rover-curiosity').distKm).toBeGreaterThan(38);
    expect(rover('rover-perseverance').distKm).toBeGreaterThan(45);
    expect(rover('rover-ingenuity')).toMatchObject({ flights: 72 });
    expect(rover('rover-ingenuity').distKm).toBeCloseTo(18, 0);
    // By day: the Sun stands high over every rover shown.
    for (const s of (tours.tours as Tour[]).find(t => t.id === 'mars')!.stops.slice(1)) {
      system.update(day(s.date!));
      const at = system.pos[system.get(s.target!.slice(5))!.index], up = sub(at, system.pos[system.get('mars')!.index]);
      expect(-(up[0] * at[0] + up[1] * at[1] + up[2] * at[2]) / length(up) / length(at), s.title.en).toBeGreaterThan(0.5);
    }
  });

  it('tell the truth about the eclipses', () => {
    const luxor = { lat: 25.69, lon: 32.64, height: 80 };
    expect(solarEclipseAt(system, luxor, day('2027-08-02T10:05Z'))!.cover!.kind).toBe('total');
    const depth = (iso: string) => {
      system.update(day(iso));
      const e = system.pos[system.get('earth')!.index];
      return moonInShadow([-e[0], -e[1], -e[2]], sub(system.pos[system.get('moon')!.index], e)).umbra;
    };
    expect(depth('2028-12-31T14:50Z')).toBeLessThan(0);
    expect(depth('2028-12-31T16:52Z')).toBeGreaterThan(1);
    expect(depth('2028-12-31T18:50Z')).toBeLessThan(0);
  });
});
