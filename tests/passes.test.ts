import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { visiblePasses } from '../src/astro/passes';
import { type SpacecraftFile, spacecraftBodies } from '../src/astro/spacecraft';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const file = JSON.parse(fs.readFileSync(new URL('../public/data/spacecraft.json', import.meta.url), 'utf8')) as SpacecraftFile;
const iss = file.earth.find(s => s.norad === 25544)!;
const system = () => new SolarSystem((bodies as BodiesFile).bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
const body = () => spacecraftBodies({ ...file, earth: [iss], deep: [] })[0] as never;
const from = daysFromDate(Date.parse(iss.omm.EPOCH + 'Z'));

describe('Visible passes', () => {
  it('the ISS: plausible passes in two weeks, none from far north', () => {
    const list = visiblePasses(system(), body(), iss.stdMag!, { lat: 50.1, lon: 8.7, height: 100 }, from, 14);
    for (const p of list) {
      const min = (p.end.days - p.start.days) * 1440;
      expect(min).toBeGreaterThan(0.5);
      expect(min).toBeLessThan(8);
      expect(p.top.alt).toBeGreaterThanOrEqual(Math.max(p.start.alt, p.end.alt));
      expect(p.mag).toBeLessThan(2);
      expect(p.mag).toBeGreaterThan(-5);
    }
    // Its orbit reaches 51.6° of latitude: from the far north it never gets 10° high.
    expect(visiblePasses(system(), body(), iss.stdMag!, { lat: 78, lon: 15, height: 0 }, from, 3)).toEqual([]);
  });
});
