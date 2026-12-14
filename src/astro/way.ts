// The way to something in the sky: how far it is from where one looks, and in which direction on the screen to turn.
import type { Look } from './compass';
import { DEG, type V3, dot, normalize } from './math';

export interface Way {
  /** From the middle of the picture to it, degrees. */
  off: number;
  /** Where to turn, on the screen: degrees clockwise from its upper edge. */
  turn: number;
}

/** (x east, y north, z up) */
export const enu = (alt: number, az: number): V3 => {
  const c = Math.cos(alt * DEG);
  return [c * Math.sin(az * DEG), c * Math.cos(az * DEG), Math.sin(alt * DEG)];
};

/** A level look to a height and direction (no phone held up: the view is dragged). */
export const levelLook = (alt: number, az: number): Look => ({ forward: enu(alt, az), up: enu(alt + 90, az) });

/** Nearly there: a compass is not more exact than this. */
export const THERE = 6;

export function wayTo(look: Look, to: V3): Way {
  const { forward: f, up: u } = look, t = normalize(to);
  const right: V3 = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
  const off = Math.acos(Math.max(-1, Math.min(1, dot(f, t)))) / DEG;
  let v = t;
  // Far to the side or behind: the shortest way would lead over the head or through the ground. People turn on the spot instead.
  const level = Math.hypot(f[0], f[1]), low = Math.hypot(t[0], t[1]);
  if (level > 0.35 && low > 0.35) {
    const side = f[0] * t[1] - f[1] * t[0], ahead = f[0] * t[0] + f[1] * t[1]; // side > 0: to the left (towards north from east)
    if (Math.atan2(Math.abs(side), ahead) > 50 * DEG) {
      const s = side > 0 ? -1 : 1;
      v = [(s * f[1]) / level, (-s * f[0]) / level, 0];
    }
  }
  return { off, turn: (Math.atan2(dot(v, right), dot(v, u)) / DEG + 360) % 360 };
}

/** First moment in the next hours at which something is above the horizon; alt: its height (degrees) at a time (days). Null: not at all. */
export function nextUp(alt: (days: number) => number, from: number, hours = 24): number | null {
  const step = 10 / 1440;
  for (let d = from; d < from + hours / 24; d += step) {
    if (alt(d + step) <= 0) continue;
    let lo = d, hi = d + step;
    while (hi - lo > 1 / 86400) {
      const m = (lo + hi) / 2;
      if (alt(m) > 0) hi = m;
      else lo = m;
    }
    return hi;
  }
  return null;
}
