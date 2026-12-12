// The polar lights as NOAA expects them for the next hour (scripts/build-aurora.mjs): how likely they are on a grid of one degree.
import { dateFromDays, daysFromDate } from './time';

export interface AuroraFile {
  /** For when this holds (ISO). */
  time: string;
  /** Planetary K index of the last three hours reported, 0 … 9. */
  kp: number | null;
  /** Percent; rows from 90° N down to 90° S, 360 columns from 0° eastwards; base64. */
  grid: string;
}
/** Shown for this long before and after its time, hours. The page gets a new one every three hours. */
const HOURS = 6;

export class Aurora {
  readonly time: number;
  readonly kp: number | null;
  readonly grid: Uint8Array;
  constructor(file: AuroraFile) {
    this.time = daysFromDate(Date.parse(file.time));
    this.kp = file.kp;
    this.grid = Uint8Array.from(atob(file.grid), c => c.charCodeAt(0));
  }
  covers(days: number) {
    return Math.abs(days - this.time) < HOURS / 24;
  }
  /** Chance (percent) over a place. */
  at(lat: number, lon: number): number {
    return this.grid[Math.round(90 - lat) * 360 + (((Math.round(lon) % 360) + 360) % 360)] ?? 0;
  }
  get date() {
    return new Date(dateFromDays(this.time));
  }
  /** The most likely place on one side of the equator (1 north, −1 south) among those `allowed`. */
  best(side: 1 | -1, allowed: (lat: number, lon: number) => boolean): { lat: number; lon: number; chance: number } | null {
    let top: { lat: number; lon: number; chance: number } | null = null;
    for (let lat = 45; lat < 89; lat++) for (let lon = 0; lon < 360; lon += 3) {
      const chance = this.at(side * lat, lon);
      if (chance > (top?.chance ?? 0) && allowed(side * lat, lon)) top = { lat: side * lat, lon, chance };
    }
    return top;
  }
}
