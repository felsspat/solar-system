// The cloud of asteroids against JPL Horizons, and that it keeps its known shape.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Belt, type BeltFile } from '../src/astro/belt';
import { type V3, length, sub } from '../src/astro/math';
import { J2000_JD } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const read = (p: string) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url), 'utf8'));
const file = read('../public/data/belt.json') as BeltFile;
const check = read('./belt-check.json') as Record<'belt' | 'trojans', { at: number; name: string; pos: number[][] }[]>;
const belt = new Belt(file, (bodies as unknown as BodiesFile).bodies.find(b => b.id === 'jupiter')!.orbit!);

describe('the cloud of asteroids', () => {
  it('has its members where Horizons has them, best near today', () => {
    const lines: string[] = [];
    for (const group of ['belt', 'trojans'] as const) {
      for (const c of check[group]) {
        const k = c.at + (group === 'belt' ? 0 : belt.trojansFrom);
        const errs = c.pos.map(([jd, x, y, z]) => {
          const q: V3 = [x, y, z];
          return { year: 2000 + (jd - J2000_JD) / 365.25, err: (length(sub(belt.place(k, jd - J2000_JD), q)) / length(q)) * 180 / Math.PI };
        });
        lines.push(`${group} ${c.name}: ` + errs.map(e => `${e.year.toFixed(0)} ${e.err.toFixed(1)}°`).join(', '));
        for (const e of errs) expect(e.err, lines.at(-1)).toBeLessThan(Math.abs(e.year - 2026) < 12 ? 2 : 25);
      }
    }
    console.log(lines.join('\n'));
  });
});
