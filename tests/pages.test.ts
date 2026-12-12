import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error: a script without types
import { PATHS, licensePage } from '../scripts/build-license.mjs';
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
});
