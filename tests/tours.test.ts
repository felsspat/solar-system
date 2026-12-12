// Every stop of the guided tours exists, has both languages, and what the texts say fits the data.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { solarEclipseAt } from '../src/astro/eclipses';
import { AU_KM, length, sub } from '../src/astro/math';
import { moonInShadow } from '../src/astro/shadow';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import tours from '../src/data/tours.json';
import type { BodiesFile, StarsFile } from '../src/data/types';
import type { Tour } from '../src/tours';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(spacecraftBodies(read('../public/data/spacecraft.json') as SpacecraftFile));
const stars = (read('../public/data/stars.json') as StarsFile).stars;
const day = (iso: string) => daysFromDate(Date.parse(iso));
const gap = (a: string, b: string, iso: string) => {
  system.update(day(iso));
  return length(sub(system.pos[system.get(a)!.index], system.pos[system.get(b)!.index]));
};

describe('guided tours', () => {
  it('have targets that exist and are known at the time, and texts in both languages', () => {
    for (const tour of tours.tours as Tour[]) for (const s of tour.stops) {
      const where = `${tour.id}: ${s.title.en}`;
      for (const t of [tour.title, tour.intro, s.title, s.text]) expect(t.de && t.en, where).toBeTruthy();
      if (s.date) expect(Number.isFinite(day(s.date)), where).toBe(true);
      if (s.until) expect(day(s.until), where).toBeGreaterThan(day(s.date!));
      const [kind, id] = (s.target ?? `body=${s.sky!.at}`).split('=');
      if (kind === 'star') {
        expect(stars.some(x => x.name === id), where).toBe(true);
        continue;
      }
      expect(system.get(id), where).toBeTruthy();
      for (const d of [s.date ?? '2026-12-12T12:00Z', s.until ?? s.date ?? '2030-01-01T00:00Z']) {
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
