// Cassini, Juno, Artemis II: the few places kept give Horizons' path back, also between them; and the moons of the giant planets stand
// where the probes met them.
import fs from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type CometsFile, cometBodies } from '../src/astro/comets';
import { type MissionFile, type MissionHead, missionBodies } from '../src/astro/missions';
import { type V3, dot, length, sub } from '../src/astro/math';
import { SolarSystem, poleFrame } from '../src/astro/system';
import { J2000_JD, daysFromDate } from '../src/astro/time';
import { eclipticFromEquatorial } from '../src/astro/math';
import bodies from '../src/data/bodies.json';
import heads from '../src/data/missions.json';
import type { BodiesFile } from '../src/data/types';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const check = read('./missions-check.json') as Record<string, [string, number, number, number, number][]>;
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(cometBodies(read('../public/data/comets.json') as CometsFile));
system.add(missionBodies(heads as MissionHead[], async f => read(`../public/data/missions/${f}.json`) as MissionFile));
const at = (id: string, from: string): V3 => sub(system.pos[system.get(id)!.index], system.pos[system.get(from)!.index]);
const day = (iso: string) => daysFromDate(Date.parse(iso));

describe('missions', () => {
  beforeAll(async () => { for (const h of heads) await system.get(h.id)!.craft!.mission!.load(); });

  it('are where Horizons has them', () => {
    let worst = 0;
    for (const h of heads) for (const [body, jd, ...p] of check[h.id]) {
      const craft = system.get(h.id)!.craft!, days = jd - J2000_JD;
      const path = body === 'sun' ? craft.path! : craft.flybys!.find(f => f.body === body && f.path && f.path.from <= days && f.path.to >= days)!.path!;
      const off = length(sub(path.at(days)!, p as V3)), r = length(p as V3);
      if (body !== 'sun') worst = Math.max(worst, off / Math.max(1e5, r));
      expect(off, `${h.name} at ${body}, ${jd}`).toBeLessThan(body === 'sun' ? 5000 : Math.max(15, r * 2e-4));
    }
    console.log('missions, largest difference as a share of the distance:', worst.toExponential(1));
  });

  it('bring OSIRIS-REx to the ground of Bennu, at the right place and minute', () => {
    const craft = system.get('sc-64')!.craft!, bennu = system.get('bennu')!;
    const { path } = craft.flybys!.find(f => f.orbit)!;
    for (const [body, jd, ...p] of check['sc-64']) if (body === 'bennu') {
      expect(length(sub(path!.at(jd - J2000_JD)!, p as V3)), String(jd)).toBeLessThan(Math.max(0.01, length(p as V3) * 2e-4));
    }
    const file = read('./bennu-check.json') as { touch: { jd: number; place: V3 }; axes: number[][] };
    const off = (a: V3, b: V3) => (Math.acos(Math.min(1, dot(a, b) / length(a) / length(b))) * 180) / Math.PI;
    for (const [d, ...v] of file.axes) {
      const f = poleFrame(bennu.pole!, d);
      expect(off(f.x, eclipticFromEquatorial(v.slice(0, 3) as V3)), String(d)).toBeLessThan(0.01);
      expect(off(f.z, eclipticFromEquatorial(v.slice(3) as V3)), String(d)).toBeLessThan(0.01);
    }
    const days = file.touch.jd - J2000_JD, f = poleFrame(bennu.pole!, days), p = path!.at(days)!;
    const place: V3 = [dot(p, f.x), dot(p, f.y), dot(p, f.z)];
    expect(length(sub(place, file.touch.place))).toBeLessThan(0.003);
    // The site Nightingale: 56° north, 42° east.
    expect((Math.asin(place[2] / length(place)) * 180) / Math.PI).toBeCloseTo(56, -0.3);
    expect((Math.atan2(place[1], place[0]) * 180) / Math.PI).toBeCloseTo(42, -0.3);
    // After Bennu it flies on around the Sun, without a jump.
    for (const iso of ['2018-10-01T00:00Z', '2021-06-19T23:30Z']) {
      system.update(day(iso));
      const a = system.pos[system.get('sc-64')!.index];
      system.update(day(iso) + 0.05);
      expect(length(sub(system.pos[system.get('sc-64')!.index], a)), iso).toBeLessThan(40 * 4320);
    }
  });

  it('are exact to some metres at the comet', () => {
    const { path } = system.get('sc-226')!.craft!.flybys!.find(f => f.orbit)!;
    for (const [body, jd, ...p] of check['sc-226']) if (body === 'churyumov-gerasimenko') {
      expect(length(sub(path!.at(jd - J2000_JD)!, p as V3)), String(jd)).toBeLessThan(Math.max(0.05, length(p as V3) * 2e-4));
    }
  });

  it('are with the comet, also when the clock jumps', () => {
    for (const iso of ['2014-09-15T00:00Z', '2016-03-01T00:00Z', '2015-08-13T00:00Z']) {
      system.update(day(iso));
      expect(length(at('sc-226', 'churyumov-gerasimenko')), iso).toBeLessThan(500);
    }
  });

  it('find the nucleus turned as measured, and its ground where Rosetta landed', () => {
    const file = read('./nucleus-check.json') as { landing: { jd: number; place: V3 }; axes: number[][] };
    const { nucleus } = system.get('churyumov-gerasimenko')!.comet!;
    const off = (a: V3, b: V3) => (Math.acos(Math.min(1, dot(a, b) / length(a) / length(b))) * 180) / Math.PI;
    for (const [d, ...v] of file.axes) {
      const f = nucleus!.frame(d);
      expect(off(f.x, eclipticFromEquatorial(v.slice(0, 3) as V3)), String(d)).toBeLessThan(0.7);
      expect(off(f.z, eclipticFromEquatorial(v.slice(3) as V3)), String(d)).toBeLessThan(0.5);
    }
    const days = file.landing.jd - J2000_JD, f = nucleus!.frame(days);
    const p = system.get('sc-226')!.craft!.flybys!.find(x => x.orbit)!.path!.at(days - 1e-6)!;
    expect(length(sub([dot(p, f.x), dot(p, f.y), dot(p, f.z)], file.landing.place))).toBeLessThan(0.03);
    expect(nucleus!.period(day('2014-09-01T00:00Z'))).toBeCloseTo(12.4, 1);
  });

  it('get their place as soon as the path is here, also with the clock stopped', async () => {
    const s = new SolarSystem((bodies as BodiesFile).bodies);
    s.add(missionBodies(heads as MissionHead[], async f => read(`../public/data/missions/${f}.json`) as MissionFile));
    const juno = s.get('sc-61')!, days = day('2017-01-01T00:00Z');
    s.update(days);
    expect(s.known(juno)).toBe(false);
    await juno.craft!.mission!.load();
    s.update(days);
    expect(s.known(juno)).toBe(true);
  });

  it('are unknown before and after', () => {
    for (const [id, iso] of [['sc-82', '2026-12-12T00:00Z'], ['sc-82', '1997-01-01T00:00Z'], ['sc-1024', '2026-05-01T00:00Z'], ['sc-61', '2010-01-01T00:00Z']]) {
      system.update(day(iso));
      expect(system.known(system.get(id)!), `${id} ${iso}`).toBe(false);
    }
  });

  it('do not jump when the path around the planet takes over', () => {
    for (const [id, iso] of [['sc-82', '2004-05-10T00:00Z'], ['sc-61', '2016-05-20T00:00Z'], ['sc-82', '2004-07-09T00:00Z'], ['sc-61', '2016-07-19T00:00Z']]) {
      const places = [-0.01, 0, 0.01].map(d => { system.update(day(iso) + d); return [...at(id, 'sun')] as V3; });
      expect(length(sub(sub(places[2], places[1]), sub(places[1], places[0]))), `${id} ${iso}`).toBeLessThan(2000);
    }
  });

  it('show what the crew of Artemis II saw: the Earth gone for 40 minutes, then the Sun for almost an hour', () => {
    let earth = 0, sun = 0, far = 0;
    for (let d = day('2026-04-06T18:00Z'); d < day('2026-04-07T06:00Z'); d += 1 / 1440) {
      system.update(d);
      const moon = at('moon', 'sc-1024'), disc = Math.asin(1737.4 / length(moon));
      const gap = (id: string) => { const p = at(id, 'sc-1024'); return Math.acos(dot(p, moon) / length(p) / length(moon)); };
      if (gap('earth') < disc) earth++;
      if (gap('sun') < disc - 0.00465) sun++;
      far = Math.max(far, length(at('earth', 'sc-1024')));
    }
    expect(Math.abs(earth - 40)).toBeLessThan(4);
    expect(sun).toBeGreaterThan(50);
    expect(sun).toBeLessThan(60);
    expect(Math.abs(far - 6371 - 406771)).toBeLessThan(100);
  });

  it('meet the moons they passed', () => {
    // Titan 1174 km high on 26 Oct 2004, Enceladus 49 km on 28 Oct 2015, Ganymede 1038 km on 7 June 2021, Io 1500 km on 30 Dec 2023: our moons
    // follow mean orbits, so a few thousand km are missing.
    for (const [id, moon, iso, limit] of [['sc-82', 'titan', '2004-10-26T15:30Z', 12000], ['sc-82', 'enceladus', '2015-10-28T15:23Z', 6000], ['sc-61', 'ganymede', '2021-06-07T16:56Z', 8000], ['sc-61', 'io', '2023-12-30T08:36Z', 8000]] as const) {
      system.update(day(iso));
      expect(length(at(id, moon)), `${id} ${moon}`).toBeLessThan(limit);
    }
  });
});
