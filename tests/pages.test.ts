import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a script without types
import { PATHS, licensePage } from '../scripts/build-license.mjs';
// @ts-expect-error: a script without types
import { PLACES, TOPICS, topicPage } from '../scripts/build-topics.mjs';
import { solarEclipseAt } from '../src/astro/eclipses';
import { sub } from '../src/astro/math';
import { sunBehindMoon } from '../src/astro/shadow';
import { observer } from '../src/astro/sky';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const page = (p: string) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const ids = new Set((bodies as BodiesFile).bodies.map(b => b.id));
describe('Pages for search engines', () => {
  for (const l of ['de', 'en']) {
    const text = page(`public/${l}/index.html`);
    it(`${l}: language, address and links are right`, () => {
      expect(text).toContain(`<html lang="${l}">`);
      expect(text).toContain(`rel="canonical" href="https://felsspat.github.io/solar-system/${l}/"`);
      for (const [, id] of text.matchAll(/#body=([\w-]+)/g)) expect(ids.has(id) || id === 'sat-25544', id).toBe(true);
      for (const [, f] of text.matchAll(/src="\.\.\/([^"]+)"/g)) expect(fs.existsSync(new URL(`../public/${f}`, import.meta.url)), f).toBe(true);
      expect(page('public/sitemap.xml')).toContain(`/solar-system/${l}/<`);
    });
  }
  it('the licence pages are up to date (node scripts/build-license.mjs)', () => {
    for (const l of ['de', 'en'] as const) expect(page(`public/${PATHS[l]}index.html`) === licensePage(l), l).toBe(true);
  });
  it('both pages list the same', () => {
    const count = (l: string) => (page(`public/${l}/index.html`).match(/<(li|h2|img|a) ?/g) ?? []).length;
    expect(count('de')).toBe(count('en'));
  });
  it('the pages on single topics are up to date (node scripts/build-topics.mjs), linked and in the sitemap', () => {
    for (const topic of TOPICS) for (const l of ['de', 'en'] as const) {
      const dir = `${l}/${topic.dir[l]}/`, text = page(`${dir}index.html`);
      expect(text === topicPage(topic, l), dir).toBe(true);
      expect(page('public/sitemap.xml')).toContain(`/solar-system/${dir}<`);
      expect(page(`public/${l}/index.html`)).toContain(`href="./${topic.dir[l]}/"`);
      expect(fs.existsSync(new URL(`../public/pictures/${topic.picture}`, import.meta.url)), topic.picture).toBe(true);
    }
  });
  it('the times of the eclipse of 2027 are those we compute', () => {
    const system = new SolarSystem((bodies as BodiesFile).bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
    const moon = system.get('moon')!.index, day = Date.UTC(2027, 7, 2);
    for (const [, name, lat, lon, , start, middle, end, share, total] of PLACES) {
      const place = { lat, lon, height: 50 };
      const cover = (d: number) => {
        system.update(d);
        const o = observer(system, place);
        return sunBehindMoon(sub([0, 0, 0], o.pos), sub(system.pos[moon], o.pos));
      };
      const at = (hm: string) => daysFromDate(day + (+hm.slice(0, 2) * 60 + +hm.slice(3)) * 60000), minute = 1 / 1440;
      expect(cover(at(start) - 2 * minute).magnitude, name).toBeLessThanOrEqual(0);
      expect(cover(at(start) + 2 * minute).magnitude, name).toBeGreaterThan(0);
      expect(cover(at(end) - 2 * minute).magnitude, name).toBeGreaterThan(0);
      expect(cover(at(end) + 2 * minute).magnitude, name).toBeLessThanOrEqual(0);
      expect(Math.abs(cover(at(middle)).area * 100 - share), name).toBeLessThan(1);
      expect(solarEclipseAt(system, place, at(middle))!.cover!.area * 100, name).toBeCloseTo(share, -0.4);
      let seconds = 0;
      for (let s = -300; s <= 300; s++) if (cover(at(middle) + s / 86400).kind === 'total') seconds++;
      expect(Math.abs(seconds - total), name).toBeLessThan(5);
    }
  }, 30000);
});
