// The way of a spacecraft as a line. Around the Sun: simply its positions. For one that circles Sun–Earth L1 or L2 (Webb) the
// way around the Earth says nothing (it goes round once a year with the Earth); seen in the frame that turns with the
// Sun–Earth line it is the halo orbit around the point. So those positions are kept in that frame, in units of the
// Sun–Earth distance, and drawn with the line as it is now.
import type { Orbit } from '../data/types';
import { type V3, add, cross, dot, length, scale } from './math';
import { ellipse, elementsAt, orbitNormal, pointOnEllipse, referencePlane } from './orbit';

/** Equally spaced positions (x, y, z one after the other) and the curve through them. */
export interface SampledPath {
  /** Days since J2000. */
  from: number;
  to: number;
  step: number;
  xyz: number[];
  /** Unevenly spaced ones: the day of each (step is then only the mean). */
  times?: number[];
  /** null outside the span. */
  at: (days: number) => V3 | null;
}

/** Axes a path's coordinates count along (not of unit length: they carry the unit too). */
export type Axes = [V3, V3, V3];
export const ECLIPTIC_AXES: Axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

/** Axes that turn with a planet: away from the Sun, along the orbit, north; as long as its distance from the Sun. */
export function turningAxes(orbit: Orbit, days: number): Axes {
  const el = ellipse(elementsAt(orbit, days), referencePlane(orbit, undefined));
  const r = pointOnEllipse(el, el.E);
  const n = orbitNormal(el);
  return [r, cross(n, r), scale(n, length(r))];
}

export const fromAxes = (axes: Axes, p: V3): V3 => add(add(scale(axes[0], p[0]), scale(axes[1], p[1])), scale(axes[2], p[2]));

/** Positions relative to a planet → coordinates along the axes that turn with it (its orbit around the Sun). */
export function turningPath(xyz: number[], from: number, step: number, orbit: Orbit): number[] {
  const out: number[] = [];
  for (let k = 0; k < xyz.length / 3; k++) {
    const axes = turningAxes(orbit, from + k * step);
    const p: V3 = [xyz[3 * k], xyz[3 * k + 1], xyz[3 * k + 2]];
    for (const a of axes) out.push(dot(p, a) / dot(a, a));
  }
  return out;
}
