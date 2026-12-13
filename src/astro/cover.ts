// How cloudy it was over a place in the newest picture of the weather satellites (clouds.cover.json, scripts/build-clouds.mjs).
import { daysFromDate } from './time';

export interface CoverFile {
  /** When the picture was taken, ISO. */
  time: string;
  /** From this latitude north to the same south, cells per degree. */
  to: number;
  perDegree: number;
  /** From north to south, each from 180° W eastwards; a digit: tenths of cloud, '-': nothing seen. */
  rows: string[];
}

export type Cover = 'clear' | 'some' | 'cloudy';

/** Older pictures say nothing about now. */
const HOURS = 8;

/** Cloud 0 … 1 around a place, mixed from the four nearest cells; null where the satellites do not see well. */
export function cloudAt(f: CoverFile, lat: number, lon: number): number | null {
  const n = f.perDegree, cols = 360 * n;
  const y = (f.to - lat) * n - 0.5, x = (lon + 180) * n - 0.5;
  if (Math.abs(lat) > f.to) return null;
  let sum = 0, weight = 0;
  for (const [r, c] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    const row = Math.floor(y) + r, digit = f.rows[row]?.[(((Math.floor(x) + c) % cols) + cols) % cols];
    if (digit == null || digit === '-') continue;
    const w = (1 - Math.abs(y - row)) * (1 - Math.abs(x - Math.floor(x) - c));
    sum += (w * (+digit + 0.5)) / 10;
    weight += w;
  }
  return weight > 0.4 ? sum / weight : null;
}

/** What to say about a place now (days since J2000), and when the picture was taken. */
export function coverAt(f: CoverFile, lat: number, lon: number, now: number): { cover: Cover; time: number } | null {
  const time = daysFromDate(Date.parse(f.time)), cloud = cloudAt(f, lat, lon);
  if (cloud == null || !(now - time < HOURS / 24)) return null;
  return { cover: cloud < 0.2 ? 'clear' : cloud < 0.55 ? 'some' : 'cloudy', time };
}
