// The wind 10 m above the ground as NOAA's weather model GFS forecasts it for a few hours ahead (scripts/build-wind.mjs), on a grid of half a
// degree; and that of the day before, every three hours, to go with the clouds of 24 hours.
import { dateFromDays, daysFromDate } from './time';

export interface WindFile {
  /** For when it holds (ISO). */
  time: string;
  /** When the model's run started (ISO). */
  run: string;
  /** 720 columns from 0° eastwards, 361 rows from 90° N to 90° S. */
  width: number;
  height: number;
  /** m/s per step of the stored numbers. */
  step: number;
  /** Signed bytes, base64: first all eastward parts (u), then all northward ones (v). */
  grid: string;
  /** The day before: a gzipped file next to this one with one grid as above (raw bytes) for each time (ISO). */
  day?: { file: string; times: string[] };
}
/** Shown for this long before and after its time, hours. The page gets a new one every three hours. */
const HOURS = 6;

/** Anything with wind at a place: eastward and northward m/s into `out`. */
export interface WindField {
  at(lat: number, lon: number, out?: [number, number]): [number, number];
}

/** Bilinear on one grid; `a` and `b` are the starts of u and v in `g`. */
function sample(g: Int8Array, a: number, b: number, w: number, h: number, lat: number, lon: number): [number, number] {
  const y = Math.min(h - 1.000001, Math.max(0, ((90 - lat) / 180) * (h - 1)));
  const x = ((((lon / 360) * w) % w) + w) % w;
  const y0 = Math.floor(y), x0 = Math.floor(x), fy = y - y0, fx = x - x0, x1 = (x0 + 1) % w;
  const r = y0 * w, s = r + w;
  const mix = (o: number) => (g[o + r + x0] * (1 - fx) + g[o + r + x1] * fx) * (1 - fy) + (g[o + s + x0] * (1 - fx) + g[o + s + x1] * fx) * fy;
  return [mix(a), mix(b)];
}

export class Wind implements WindField {
  readonly time: number;
  readonly run: number;
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly day: { file: string; times: number[] } | null;
  private grid: Int8Array;
  constructor(file: WindFile) {
    this.time = daysFromDate(Date.parse(file.time));
    this.run = daysFromDate(Date.parse(file.run));
    this.width = file.width;
    this.height = file.height;
    this.step = file.step;
    this.grid = Int8Array.from(atob(file.grid), c => (c.charCodeAt(0) << 24) >> 24);
    if (this.grid.length !== 2 * this.width * this.height) throw new Error('wind: grid of wrong size');
    this.day = file.day ? { file: file.day.file, times: file.day.times.map(t => daysFromDate(Date.parse(t))) } : null;
  }
  covers(days: number) {
    return Math.abs(days - this.time) < HOURS / 24;
  }
  get date() {
    return new Date(dateFromDays(this.time));
  }
  /** Eastward and northward wind (m/s) at a place (degrees), between the grid's points; into `out` if given. */
  at(lat: number, lon: number, out: [number, number] = [0, 0]): [number, number] {
    const [u, v] = sample(this.grid, 0, this.width * this.height, this.width, this.height, lat, lon);
    out[0] = u * this.step;
    out[1] = v * this.step;
    return out;
  }
  /** The day before from the bytes of `day.file` (unpacked). */
  dayFrom(bytes: Int8Array): WindDay {
    return new WindDay(this, bytes);
  }
}

/** The wind of the day before, every three hours; between them it is blended. Set the moment first (`set`). */
export class WindDay implements WindField {
  readonly times: number[];
  private k = 0;
  private share = 0;
  constructor(private like: Wind, private grids: Int8Array) {
    this.times = like.day!.times;
    if (grids.length !== this.times.length * 2 * like.width * like.height) throw new Error('wind: day of wrong size');
  }
  covers(days: number) {
    return days >= this.times[0] && days <= this.times[this.times.length - 1];
  }
  set(days: number) {
    const t = this.times;
    let k = 0;
    while (k < t.length - 2 && t[k + 1] <= days) k++;
    this.k = k;
    this.share = Math.min(1, Math.max(0, (days - t[k]) / (t[k + 1] - t[k])));
  }
  at(lat: number, lon: number, out: [number, number] = [0, 0]): [number, number] {
    const { width: w, height: h, step } = this.like, n = w * h, a = this.k * 2 * n, b = a + 2 * n;
    const [u0, v0] = sample(this.grids, a, a + n, w, h, lat, lon), [u1, v1] = sample(this.grids, b, b + n, w, h, lat, lon);
    out[0] = (u0 + (u1 - u0) * this.share) * step;
    out[1] = (v0 + (v1 - v0) * this.share) * step;
    return out;
  }
}
