import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import bodies from '../src/data/bodies.json';
import hypothetical from '../src/data/hypothetical.json';
import missions from '../src/data/missions.json';
import videos from '../src/data/videos.json';
import { videosFor } from '../src/videos';

describe('Films', () => {
  it('each belongs to something that exists', () => {
    const file = (n: string) => fs.readFileSync(new URL(`../public/data/${n}.json`, import.meta.url), 'utf8');
    const ids = new Set(['exoplanets', ...bodies.bodies.map(b => b.id), ...missions.map(m => m.id), ...hypothetical.bodies.map(b => b.id),
      ...['spacecraft', 'rovers', 'comets'].flatMap(n => [...file(n).matchAll(/"id":\s*"([^"]+)"/g)].map(m => m[1]))]);
    for (const v of [...videos.de, ...videos.en]) {
      expect(v.id).toMatch(/^[\w-]{11}$/);
      for (const id of v.for) expect(ids.has(id), `${v.title}: ${id}`).toBe(true);
    }
  });
  it('a film is no longer offered after its last day', () => {
    expect(videosFor('sc-49', 'de', '2027-01-11').length).toBe(1);
    expect(videosFor('sc-49', 'de', '2027-01-12').length).toBe(0);
  });
});
