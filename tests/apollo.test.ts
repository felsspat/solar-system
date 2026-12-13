// Where Apollo landed: on the Moon's ground at the right place, turning with it, facing the Earth; the ground pictures around it; numbers sane.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import apollo from '../src/data/apollo.json';
import bodies from '../src/data/bodies.json';
import sites from '../src/data/moon-sites.json';
import type { BodiesFile } from '../src/data/types';
import { DEG, dot, length, sub } from '../src/astro/math';
import { apolloBodies, onGround } from '../src/astro/rovers';
import { SolarSystem } from '../src/astro/system';
import { daysFromDate } from '../src/astro/time';
import { patch, type Site } from '../src/view/sites';

const system = new SolarSystem((bodies as BodiesFile).bodies);
system.add(apolloBodies(apollo.sites));
const moon = system.get('moon')!, earth = system.get('earth')!;

describe('Apollo on the Moon', () => {
  it('stands at its place, in view of the Earth, from the landing on', () => {
    for (const s of apollo.sites) {
      const b = system.get(s.id)!;
      expect(onGround(b)).toBe(true);
      system.update(daysFromDate(Date.parse(s.landed)) - 0.01);
      expect(system.known(b), s.id).toBe(false);
      for (const days of [daysFromDate(Date.parse(s.landed)) + 0.01, 9843.2]) {
        system.update(days);
        const f = system.frame(moon), v = sub(system.pos[b.index], system.pos[moon.index]);
        expect(length(v)).toBeCloseTo(1737.4, 3);
        expect(Math.asin(dot(v, f.z) / length(v)) / DEG).toBeCloseTo(s.lat, 6);
        expect(Math.atan2(dot(v, f.y), dot(v, f.x)) / DEG).toBeCloseTo(s.lon, 6);
        // All landed on the side we see: else no radio.
        expect(dot(v, sub(system.pos[earth.index], system.pos[moon.index]))).toBeGreaterThan(0);
      }
    }
  });

  it('the Sun stood low in the morning at every landing, so the shadows showed the ground', () => {
    for (const s of apollo.sites) {
      const b = system.get(s.id)!, at = daysFromDate(Date.parse(s.landed));
      const high = (d: number) => {
        system.update(d);
        const up = sub(system.pos[b.index], system.pos[moon.index]);
        return Math.asin(-dot(up, system.pos[moon.index]) / length(up) / length(system.pos[moon.index])) / DEG;
      };
      const h = high(at + 1e-6);
      expect(h, s.id).toBeGreaterThan(4);
      expect(h, s.id).toBeLessThan(16);
      expect(high(at + 1), s.id).toBeGreaterThan(h);
    }
  });

  it('has nearby things, sane numbers and texts', () => {
    const de = JSON.parse(fs.readFileSync(new URL('../locales/de.json', import.meta.url), 'utf8'));
    for (const s of apollo.sites) {
      expect(de[`apollo.see.${s.mission}`]).toBeTruthy();
      expect(s.crew).toHaveLength(3);
      const hours = (Date.parse(s.left) - Date.parse(s.landed)) / 3600e3;
      expect(hours).toBeGreaterThan(21);
      expect(hours).toBeLessThan(76);
      expect(s.minutes / 60).toBeLessThan(hours / 2);
      for (const t of s.things) {
        const m = Math.hypot(t.lat - s.lat, (t.lon - s.lon) * Math.cos(s.lat * DEG)) * DEG * 1737400;
        expect(m, `${s.id} ${t.en}`).toBeGreaterThan(10);
        expect(m, `${s.id} ${t.en}`).toBeLessThan(260);
      }
    }
  });

  it('has four pictures of the ground each, one inside the other, as wide as high', () => {
    expect(sites.map(s => s.id)).toEqual(apollo.sites.map(s => s.id));
    for (const s of sites as Site[]) {
      expect(s.views).toHaveLength(4);
      s.views.forEach((v, k) => {
        expect(fs.statSync(new URL(`../public/textures/moon/${v.file}`, import.meta.url)).size).toBeGreaterThan(1e5);
        if (k) expect(v.half).toBeLessThan(s.views[k - 1].half / 2);
        const { geometry } = patch(moon, v), p = geometry.getAttribute('position');
        const at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)], last = p.count - 1, side = Math.sqrt(p.count) - 1;
        const wide = Math.hypot(...at(side / 2 * (side + 1)).map((x, i) => x - at(side / 2 * (side + 1) + side)[i]));
        const high = Math.hypot(...at(side / 2).map((x, i) => x - at(last - side / 2)[i]));
        expect(wide / high).toBeCloseTo(1, 2);
      });
    }
  });
});
