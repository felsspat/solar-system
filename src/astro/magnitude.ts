// Apparent V magnitudes of the Sun, Moon and planets seen from a point. Planets: the classic phase-curve formulas
// (Explanatory Supplement to the Astronomical Almanac, 1992; J. Meeus, Astronomical Algorithms, 2nd ed., ch. 41).
// Saturn without its rings (they add up to −0.9 mag when wide open). The Moon: Krisciunas & Schaefer (1991), eq. 9.
import { AU_KM, DEG, type V3, dot, length, sub } from './math';

type Phase = (i: number) => number;
const PLANETS: Record<string, [number, Phase]> = {
  mercury: [-0.42, i => 0.038 * i - 0.000273 * i * i + 0.000002 * i ** 3],
  venus: [-4.4, i => 0.0009 * i + 0.000239 * i * i - 0.00000065 * i ** 3],
  mars: [-1.52, i => 0.016 * i],
  jupiter: [-9.4, i => 0.005 * i],
  saturn: [-8.88, () => 0],
  uranus: [-7.19, () => 0],
  neptune: [-6.87, () => 0],
  pluto: [-1.0, () => 0],
};

/** Magnitude of a body (heliocentric position p, km) seen from point from (km); null when no formula applies. */
export function apparentMagnitude(id: string, p: V3, from: V3): number | null {
  const toObs = sub(from, p);
  const d = length(toObs), r = length(p);
  if (id === 'sun') return -26.74 + 5 * Math.log10(d / AU_KM);
  const phase = Math.acos(Math.max(-1, Math.min(1, dot(sub([0, 0, 0], p), toObs) / (r * d)))) / DEG;
  if (id === 'moon') {
    // At the mean distance from the Earth (384 400 km); farther or nearer by the inverse square.
    return -12.73 + 0.026 * phase + 4e-9 * phase ** 4 + 5 * Math.log10(d / 384400);
  }
  const f = PLANETS[id];
  if (!f) return null;
  return f[0] + 5 * Math.log10((r / AU_KM) * (d / AU_KM)) + f[1](phase);
}

/** Magnitude at 1000 km, half lit, taken for a satellite whose brightness nobody lists: that of Aqua or Fermi. */
export const USUAL_SATELLITE = 5.5;

/** Magnitude of a sunlit satellite as a matte ball; std: at 1000 km, half lit. sunDir: unit vector to the Sun; km. */
export function satelliteMagnitude(std: number, pos: V3, from: V3, sunDir: V3): number {
  const toObs = sub(from, pos), d = length(toObs);
  const phase = Math.acos(Math.max(-1, Math.min(1, dot(sunDir, toObs) / d)));
  const lit = Math.sin(phase) + (Math.PI - phase) * Math.cos(phase); // half lit: 1
  return std + 5 * Math.log10(d / 1000) - 2.5 * Math.log10(Math.max(1e-3, lit));
}
