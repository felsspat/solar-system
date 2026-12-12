// How much of the Sun something hides, and how deep the Moon is in the Earth's shadow. Pure geometry.
import { type V3, add, dot, length, scale, sub } from './math';

export const SUN_KM = 695700, MOON_KM = 1737.4, EARTH_KM = 6378.137;
/** The Earth's shadow is that of a ball with its mean radius and 87 km of air (from timings of craters entering it). */
export const SHADOW_KM = 6371 + 87;

export interface Cover {
  /** Share of the Sun's diameter that is covered (the eclipse's magnitude); above 1 when the Moon is the larger one. */
  magnitude: number;
  /** Share of the Sun's area that is covered, 0–1. */
  area: number;
  /** In front of the Sun altogether: 'total', as a ring around the Moon: 'annular'. */
  kind: 'none' | 'partial' | 'annular' | 'total';
}

/** Two disks with radii s (the Sun) and m (in front of it), their centres sep apart (any unit, the same). */
export function cover(s: number, m: number, sep: number): Cover {
  if (sep >= s + m) return { magnitude: 0, area: 0, kind: 'none' };
  if (sep <= Math.abs(m - s)) return m >= s ? { magnitude: m / s, area: 1, kind: 'total' } : { magnitude: m / s, area: (m / s) ** 2, kind: 'annular' };
  const a = Math.acos((sep * sep + s * s - m * m) / (2 * sep * s)), b = Math.acos((sep * sep + m * m - s * s) / (2 * sep * m));
  const lens = s * s * (a - Math.sin(2 * a) / 2) + m * m * (b - Math.sin(2 * b) / 2);
  return { magnitude: (s + m - sep) / (2 * s), area: lens / (Math.PI * s * s), kind: 'partial' };
}

/** What a place sees of the Sun behind the Moon; both as seen from there (vectors in km). */
export function sunBehindMoon(sun: V3, moon: V3): Cover {
  const ds = length(sun), dm = length(moon);
  // The angle from the chord: exact for small angles too.
  const sep = 2 * Math.asin(Math.min(1, length(sub(scale(sun, 1 / ds), scale(moon, 1 / dm))) / 2));
  return cover(Math.asin(SUN_KM / ds), Math.asin(MOON_KM / dm), sep);
}

/** The Moon in the Earth's shadow (vectors from the Earth's centre, km). */
export function moonInShadow(sun: V3, moon: V3): { umbra: number; penumbra: number; axisKm: number } {
  const ds = length(sun), away = scale(sun, -1 / ds);
  const behind = dot(moon, away);
  if (behind <= 0) return { umbra: -Infinity, penumbra: -Infinity, axisKm: Infinity };
  const axisKm = length(add(moon, scale(away, -behind)));
  const r = SHADOW_KM;
  const umbra = r - ((SUN_KM - r) * behind) / ds, penumbra = r + ((SUN_KM + r) * behind) / ds;
  const depth = (edge: number) => (edge + MOON_KM - axisKm) / (2 * MOON_KM);
  /** As shares of the Moon's diameter: above 0 it touches the shadow, from 1 on it is inside altogether. */
  return { umbra: depth(umbra), penumbra: depth(penumbra), axisKm };
}
