// How the nucleus of a comet turns, where a probe has measured it: 67P, January 2014 to September 2016 (src/data/nuclei.json, scripts/
// build-nucleus.py). The axis stays, the angle comes from a table, because the gas streaming off made it turn faster. Before and after
// we go on at the first and the last speed: then the direction is only assumed.
import data from '../data/nuclei.json';
import { type Frame, poleFrame } from './system';

export interface Nucleus {
  /** public/models/<model>.glb, km, x to the prime meridian, y to the north pole. */
  model: string;
  mb: number;
  frame: (days: number) => Frame;
  /** Length of a turn at that time, hours. */
  period: (days: number) => number;
  /** Measured then. */
  measured: (days: number) => boolean;
}

interface Entry { model: string; mb: number; pole: number[]; from: number; step: number; rate: number; angles: number[] }

export function nucleus(id: string): Nucleus | undefined {
  const e = (data as Record<string, Entry>)[id];
  if (!e) return undefined;
  const n = e.angles.length, at = (k: number) => e.angles[k] + e.rate * e.step * k;
  /** Angle of the prime meridian, degrees. */
  const turned = (days: number): number => {
    const t = (days - e.from) / e.step;
    if (t <= 0) return at(0) + t * (at(1) - at(0));
    if (t >= n - 1) return at(n - 1) + (t - n + 1) * (at(n - 1) - at(n - 2));
    const k = Math.min(n - 2, Math.floor(t)), u = t - k;
    const a = at(k), b = at(k + 1), before = k ? at(k - 1) : 2 * a - b, after = k < n - 2 ? at(k + 2) : 2 * b - a;
    return a + 0.5 * u * (b - before + u * (2 * before - 5 * a + 4 * b - after + u * (3 * (a - b) + after - before)));
  };
  return {
    model: e.model, mb: e.mb,
    frame: days => poleFrame({ ra: e.pole[0], dec: e.pole[1], w0: turned(days) % 360, wd: 0 }, days),
    period: days => (360 * 24) / (turned(days + 0.5) - turned(days - 0.5)),
    measured: days => days >= e.from && days <= e.from + e.step * (n - 1),
  };
}
