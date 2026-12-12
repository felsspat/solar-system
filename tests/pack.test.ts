import fs from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { packCraft, packPath, packStars, unpackCraft, unpackPath, unpackStars } from '../src/data/pack';

const read = (n: string) => JSON.parse(fs.readFileSync(new URL(`../public/data/${n}.json`, import.meta.url), 'utf8'));
const size = (v: unknown) => gzipSync(JSON.stringify(v)).length;
describe('Packed data files', () => {
  it('a path comes back as it was, also a short one', () => {
    for (const n of [1, 2, 3, 5, 40]) {
      const xyz = Array.from({ length: 3 * n }, (_, k) => Math.round(1e8 * Math.sin(k / 7) + k * k * (k % 3)));
      expect(unpackPath(packPath(xyz))).toEqual(xyz);
    }
  });
  it('spacecraft.json: the same after unpacking, much smaller', () => {
    const file = read('spacecraft'), packed = packCraft(file);
    expect(unpackCraft(JSON.parse(JSON.stringify(packed)))).toEqual(file);
    expect(unpackCraft(file)).toEqual(file); // not packed: while developing
    expect(size(packed)).toBeLessThan(size(file) / 3);
  });
  it('stars.json: the same after unpacking', () => {
    const file = read('stars'), packed = packStars(file);
    expect(unpackStars(JSON.parse(JSON.stringify(packed)))).toEqual(file);
    expect(unpackStars(file)).toEqual(file);
    expect(size(packed)).toBeLessThan(size(file));
  });
});
