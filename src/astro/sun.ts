// What happens on the Sun: groups of spots and flares as NOAA reports them (scripts/build-sun.mjs), for any moment of the last 30
// days. Pure computation. Longitudes are Carrington's, the same as our IAU axes of the Sun (checked in tests/sun.test.ts).
import { DEG, type V3 } from './math';
import { daysFromDate } from './time';

export interface SunFile {
  time: string;
  /** [day (its 0:00 UTC), latitude, longitude, area in millionths of the hemisphere, spots, length in degrees, degrees from the middle (east > 0)] */
  regions: { id: number; days: [string, number, number, number, number, number, number][] }[];
  /** [begin, maximum, end, class, group] */
  flares: [string, string, string, string, number][];
}
export interface Group { id: number; lat: number; lon: number; area: number; spots: number; extent: number }
export interface Spot { dir: V3; radius: number }
export interface Flare {
  begin: number; max: number; end: number;
  /** e.g. C9.8, and the same as a number: C1 = 0, M1 = 1, X1 = 2. */
  name: string; strength: number;
  group: number; lat: number; lon: number;
}

/** Axes of the body: x prime meridian, y 90° east, z north. */
export const onSun = (lat: number, lon: number): V3 =>
  [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];

export const flareStrength = (name: string) => 'CMX'.indexOf(name[0]) + Math.log10(+name.slice(1));

/** The same for the same numbers, 0 … 1. */
export function chance(a: number, b: number, c = 0): number {
  const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

const day = (s: string) => daysFromDate(Date.parse(s.length > 10 ? `${s}Z` : `${s}T00:00Z`));
/** Seen first or last near the edge of the disk, a group was there before or after: it is kept this long (days), else 1. */
const BEHIND = 3;

interface Track { id: number; lat: number; lon0: number; drift: number; t0: number; from: number; to: number; before: number; after: number;
  steps: { t: number; area: number }[]; spots: number; extent: number }

export class SunActivity {
  readonly from: number;
  readonly to: number;
  readonly flares: Flare[];
  private tracks: Track[];

  constructor(file: SunFile) {
    this.tracks = file.regions.map(r => {
      // The reports jump by a degree or two from day to day; a straight line through them does not.
      const t = r.days.map(d => day(d[0])), n = t.length;
      const lon = r.days.map(d => d[2] + 360 * Math.round((r.days[0][2] - d[2]) / 360));
      const t0 = t.reduce((a, b) => a + b, 0) / n, lon0 = lon.reduce((a, b) => a + b, 0) / n;
      const tt = t.reduce((a, b) => a + (b - t0) ** 2, 0);
      const drift = n < 4 ? 0 : t.reduce((a, b, k) => a + (b - t0) * (lon[k] - lon0), 0) / tt;
      // Those past the edge are listed for another day without spots: what they had stays.
      const steps = r.days.filter(d => d[3] > 0).map(d => ({ t: day(d[0]), area: d[3] }));
      return { id: r.id, lat: r.days.reduce((a, d) => a + d[1], 0) / n, lon0, drift, t0, from: t[0] - 1, to: t[n - 1],
        before: r.days[0][6] > 60 ? BEHIND : 0.5, after: r.days[n - 1][6] < -60 ? BEHIND : 1, steps,
        spots: Math.max(...r.days.map(d => d[4])), extent: Math.max(...r.days.map(d => d[5])) };
    });
    this.from = Math.min(...this.tracks.map(r => r.from));
    this.to = Math.max(...this.tracks.map(r => r.to)) + 1;
    this.flares = file.flares.flatMap(([begin, max, end, name, id]) => {
      const r = this.tracks.find(x => x.id === id);
      return r ? [{ begin: day(begin), max: day(max), end: day(end), name, strength: flareStrength(name), group: id, lat: r.lat, lon: r.lon0 + r.drift * (day(max) - r.t0) }] : [];
    });
  }

  /** Do the reports cover this moment? */
  covers(days: number) {
    return days >= this.from && days <= this.to;
  }

  groups(days: number): Group[] {
    if (!this.covers(days)) return [];
    return this.tracks.flatMap(r => {
      if (!r.steps.length) return [];
      const fade = Math.min(1, Math.max(0, (days - r.from + r.before) / r.before), Math.max(0, 1 - (days - r.to) / r.after));
      const k = r.steps.findIndex(s => s.t > days);
      const a = r.steps[k < 0 ? r.steps.length - 1 : Math.max(0, k - 1)], b = r.steps[k < 0 ? r.steps.length - 1 : k];
      const area = fade * (b.t > a.t ? a.area + ((b.area - a.area) * (days - a.t)) / (b.t - a.t) : a.area);
      return area > 0.5 ? [{ id: r.id, lat: r.lat, lon: r.lon0 + r.drift * (days - r.t0), area, spots: r.spots, extent: r.extent }] : [];
    });
  }

  /** Flares going on or just over (their loops glow for a while). */
  flaresAt(days: number): Flare[] {
    return this.flares.filter(f => days > f.begin && days < f.max + AFTER);
  }

  /** The one worth showing first: the strongest of the last three days reported, else the last one. */
  get best(): Flare | null {
    const last = this.flares.filter(f => f.max > this.to - 4);
    return last.reduce<Flare | null>((a, f) => (a && a.strength >= f.strength ? a : f), null) ?? this.flares.at(-1) ?? null;
  }
}
/** How long after its maximum something of a flare is drawn, days. */
export const AFTER = 100 / 1440;

/**
 * The single spots of a group. Reported are only the place, total area, number and length of the group; the arrangement is made up, as
 * usual on the Sun: a large one ahead (west) and nearer to the equator, a second one at the end, small ones between.
 */
export function spotsOf(g: Group): Spot[] {
  const n = Math.min(9, Math.max(1, g.spots)), long = n > 1 ? Math.max(1.5, g.extent) : 0;
  const share = Array.from({ length: n }, (_, k) => (k === 0 ? 1 : k === 1 ? 0.45 : 0.1 + 0.15 * chance(g.id, k)));
  const sum = share.reduce((a, b) => a + b, 0), side = g.lat < 0 ? -1 : 1;
  return share.map((s, k) => {
    const x = k === 0 ? 0.5 : k === 1 ? -0.5 : chance(g.id, k, 1) - 0.5;
    const lat = g.lat - side * x * long * 0.15 + (k > 1 ? (chance(g.id, k, 2) - 0.5) * long * 0.4 : 0);
    // Area in millionths of the hemisphere (2π): a disk of radius r has π r².
    return { dir: onSun(lat, g.lon + (x * long) / Math.cos(g.lat * DEG)), radius: Math.sqrt((2e-6 * g.area * s) / sum) };
  });
}

/**
 * A flare as it is drawn, all from its times and its class: flash (0 … 1; NOAA's end is where half of it is gone), loops that light up
 * after the maximum and grow, and from about C4 a cloud thrown out. Sizes in radii of the Sun; typical ones, not measured.
 */
export function flareLook(f: Flare, days: number) {
  const min = (days - f.max) * 1440, rise = Math.max(1, (f.max - f.begin) * 1440), fall = Math.max(3, (f.end - f.max) * 1440);
  const up = Math.min(1, Math.max(0, 1 + min / rise));
  const size = 0.03 * (1 + 0.7 * f.strength);
  const gone = Math.min(1, Math.max(0, (AFTER * 1440 - min) / 20));
  const flash = min < 0 ? up * up : 2 ** (-min / fall);
  const loops = min < 0 ? up ** 3 * 0.6 : Math.min(1, 0.6 + min / 10) * 2 ** (-min / (4 * fall + 12)) * gone;
  const age = min + 0.4 * rise, speed = (300 * (1 + 0.5 * f.strength) * 60) / 695700; // radii per minute
  const height = age > 0 ? 0.03 + speed * age * Math.min(1, age / 12) : 0;
  return { size, flash: flash * gone, loops, loopHeight: size * (1 + Math.min(1.2, Math.max(0, min) / 40)),
    cloud: f.strength > 0.6 && age > 0 ? Math.min(1, age / 4) * (1 + 2.2 * height) ** -1.5 * gone : 0, cloudHeight: height };
}

/**
 * Prominences: where they stand is made up (nobody reports their heights), but they behave like real ones: 20 000 to 80 000 km high, up
 * to 200 000 km long, lasting days, turning with the Sun.
 */
export const PROMINENCES = 20;
export function prominence(k: number, days: number) {
  const life = 7 + 8 * chance(k, 1), x = days / life + chance(k, 2), n = Math.floor(x);
  const r = (c: number) => chance(k + 1, n, c);
  const lat = (r(3) < 0.5 ? -1 : 1) * (12 + 45 * r(4)), lon = 360 * r(5);
  const long = 6 + 12 * r(6), turn = (r(7) - 0.5) * 1.4;
  const at = (s: number) => onSun(lat + s * long * Math.sin(turn), lon + (s * long * Math.cos(turn)) / Math.cos(lat * DEG));
  return { a: at(-0.5), b: at(0.5), height: 0.03 + 0.085 * r(8) ** 1.6, strength: Math.min(1, 5 * Math.sin(Math.PI * (x - n))) };
}
