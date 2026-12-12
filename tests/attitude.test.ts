// How the 3D models lie: stations with the underside to the Earth and their solar wings to the Sun, Voyager's dish to the Earth,
// Webb's shield to the Sun; the Earth's shadow.
import { describe, expect, it } from 'vitest';
import { type Attitude, flying, pointing, sunlight, wingAngles } from '../src/astro/attitude';
import { AU_KM, type V3, cross, dot, length, normalize, sub } from '../src/astro/math';

const proper = (a: Attitude) => {
  for (const v of a) expect(length(v)).toBeCloseTo(1, 9);
  expect(length(sub(cross(a[0], a[1]), a[2]))).toBeLessThan(1e-9); // right-handed, not mirrored
};

describe('attitude of spacecraft', () => {
  it('flies a station underside down, forward along its way', () => {
    const rel: V3 = [4000, -3000, 4500], v: V3 = [5, 5.5, 0.1];
    const a = flying(rel, v);
    proper(a);
    expect(dot(a[1], normalize(rel))).toBeCloseTo(1, 9);
    expect(dot(a[0], v)).toBeGreaterThan(0);
  });

  it('turns the wings so that their cells face the Sun', () => {
    for (const cells of ['pY', 'mY', 'pZ'] as const) for (let k = 0; k < 40; k++) {
      const sun = normalize([Math.sin(k * 1.3), Math.cos(k * 2.1), Math.sin(k * 0.7 + 1)]);
      const { truss, length: turn } = wingAngles(sun, cells);
      const n: V3 = cells === 'pZ' ? [0, 1, 0] : cells === 'pY' ? [0, 0, -1] : [0, 0, 1];
      // First around x (in the truss' frame), then around z.
      const x: V3 = [n[0], n[1] * Math.cos(turn) - n[2] * Math.sin(turn), n[1] * Math.sin(turn) + n[2] * Math.cos(turn)];
      const out: V3 = [x[0] * Math.cos(truss) - x[1] * Math.sin(truss), x[0] * Math.sin(truss) + x[1] * Math.cos(truss), x[2]];
      expect(dot(out, sun), `${cells} ${k}`).toBeCloseTo(1, 9);
    }
  });

  it('points dish and shield', () => {
    const toSun: V3 = [3, -4, 1], toEarth: V3 = [3.1, -4, 0.9];
    const v = pointing('voyager', toSun, toEarth), w = pointing('webb', toSun, toEarth);
    proper(v);
    proper(w);
    expect(dot(v[1], normalize(toEarth))).toBeCloseTo(1, 9);
    expect(dot(w[1], normalize(toSun))).toBeCloseTo(-1, 9);
    for (const m of ['cassini', 'juno'] as const) expect(dot(pointing(m, toSun, toEarth)[1], normalize(toEarth))).toBeCloseTo(1, 9);
    expect(dot(pointing('orion', toSun, toEarth)[1], normalize(toSun))).toBeCloseTo(-1, 9); // engine and cells to the Sun
  });

  it('is dark in the Earth\'s shadow only', () => {
    const toSun: V3 = [AU_KM, 0, 0];
    expect(sunlight([6800, 0, 0], toSun)).toBe(1);
    expect(sunlight([0, 6800, 0], toSun)).toBe(1);
    expect(sunlight([-6800, 100, 0], toSun)).toBeCloseTo(0, 6);
    expect(sunlight([-6800, 9000, 0], toSun)).toBe(1);
  });
});
