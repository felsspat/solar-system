// When a satellite can be seen from a place: up high enough, lit by the Sun, while the sky there is dark. Pure computation.
import { add, dot, length, scale, sub } from './math';
import { satelliteMagnitude } from './magnitude';
import { type Place, altAz, observer } from './sky';
import type { Body, SolarSystem } from './system';

export interface Moment { days: number; alt: number; az: number }
export interface Pass {
  /** First and last moment it is seen, and the highest in between. */
  start: Moment;
  top: Moment;
  end: Moment;
  /** Brightest magnitude on the way. */
  mag: number;
  /** It goes out (or lights up) on the way, at the edge of the Earth's shadow. */
  intoShadow: boolean;
}

/** Lowest height above the horizon that counts, and how far the Sun has to be down, degrees. */
export const LOWEST = 10, DARK = -6;

/**
 * The passes in the days after `from`; system: Sun, Earth and Moon only (its time is moved). Its track must be computable without
 * being part of that system (spacecraft.ts: SGP4 and the Earth's axes).
 */
export function visiblePasses(system: SolarSystem, sat: Body, std: number, place: Place, from: number, days: number): Pass[] {
  const earth = system.get('earth')!.index;
  const look = (d: number) => {
    system.update(d);
    const o = observer(system, place), rel = sat.track!(d, system);
    if (!rel) return null;
    const centre = system.pos[earth], pos = add(centre, rel), sun = scale(centre, -1 / length(centre));
    const along = dot(rel, sun), off = length(sub(rel, scale(sun, along)));
    return { days: d, ...altAz(o, sub(pos, o.pos)), dark: altAz(o, scale(centre, -1)).alt < DARK, lit: along > 0 || off > 6371,
      mag: satelliteMagnitude(std, pos, o.pos, sun) };
  };
  const out: Pass[] = [], minute = 1 / 1440, until = from + days;
  for (let d = from; d < until;) {
    const v = look(d);
    if (!v) return out;
    if (!v.dark) { d += 4 * minute; continue; }
    if (v.alt < 0) { d += minute; continue; }
    // It is up: through the whole pass in steps of 10 seconds.
    const seen: NonNullable<typeof v>[] = [];
    let lost = false, last = false;
    d -= 4 * minute;
    for (let up = false; ; d += minute / 6) {
      const w = look(d);
      if (!w) return out;
      if (w.alt > 0) up = true;
      else if (up) break;
      const high = w.alt >= LOWEST && w.dark && w.days >= from;
      if (high && w.lit) seen.push(w);
      if (high && w.lit !== last && (seen.length > 1 || !w.lit) && seen.length) lost = true;
      last = w.lit;
    }
    if (seen.length >= 6) {
      const m = (x: (typeof seen)[number]): Moment => ({ days: x.days, alt: x.alt, az: x.az });
      out.push({ start: m(seen[0]), top: m(seen.reduce((a, b) => (b.alt > a.alt ? b : a))), end: m(seen[seen.length - 1]),
        mag: Math.min(...seen.map(x => x.mag)), intoShadow: lost });
    }
    d += 5 * minute;
  }
  return out;
}
