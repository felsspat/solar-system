// A person on other worlds: weight, jump and age, from mass, size and orbit of the body alone. Pure computation.
import type { BodyData } from '../data/types';
import type { Body } from './system';

/** How high someone jumps on the Earth, metres (the middle of the body, not what the feet clear over a rope). */
export const JUMP = 0.4;

/** Pull at the surface (mean radius), m/s²; null when mass or size are unknown. Without the spin, which takes up to a tenth from Jupiter and Saturn. */
export const gravity = (b: BodyData): number | null => (b.gm && b.radius ? (b.gm / b.radius ** 2) * 1000 : null);

export interface Jump {
  /** Metres and seconds until landing. Null: faster than the escape speed, never comes down. */
  height: number;
  seconds: number;
}

/** A jump with the push that gives `high` metres on the Earth. */
export function jump(b: BodyData, earth: BodyData, high = JUMP): Jump | null {
  const v2 = 2 * gravity(earth)! * high, R = b.radius! * 1000, GM = b.gm! * 1e9, escape2 = (2 * GM) / R;
  if (v2 >= escape2) return null;
  const height = (R * v2) / (escape2 - v2), g = GM / R ** 2;
  if (height < R / 1000) return { height, seconds: (2 * Math.sqrt(v2)) / g };
  // High enough that the pull fades on the way: a very thin ellipse.
  const a = (R + height) / 2, E = Math.acos(1 - R / a);
  return { height, seconds: 2 * Math.sqrt(a ** 3 / GM) * (Math.PI - E + Math.sin(E)) };
}

/** Length of the year there, days: once around the Sun, for moons with their planet. Null: the Sun itself. */
export function yearDays(b: Body): number | null {
  let top = b;
  while (top.parentBody && top.parentBody.kind !== 'star') top = top.parentBody;
  const o = top.orbit;
  return o && top.parentBody ? 360 / (o.n + (o.dperi ?? 0) + (o.dnode ?? 0)) : null;
}

/** Age in years of a world, and the day of the next whole one (ms). */
export function ageOn(yearDays: number, born: number, now: number): { years: number; next: number } {
  const years = (now - born) / 864e5 / yearDays;
  return { years, next: born + (Math.floor(years) + 1) * yearDays * 864e5 };
}

/** Nothing to stand on: gas, or glowing. */
export const noGround = (b: BodyData) => b.kind === 'star' || ['jupiter', 'saturn', 'uranus', 'neptune'].includes(b.id);
