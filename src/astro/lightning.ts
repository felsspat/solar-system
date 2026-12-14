// Lightning as three weather satellites saw it in 20 minutes (scripts/build-lightning.mjs): place, moment, brightness and size of each flash.
import { dateFromDays, daysFromDate } from './time';

export interface LightningFile {
  /** First and last moment (ISO). */
  from: string;
  to: string;
  /** Eight bytes per flash, in order of time, base64: latitude, longitude (int16), time (uint16), energy, radius (uint8). */
  flashes: string;
  /** With Meteosat-12: Europe and Africa too. */
  meteosat?: boolean;
  /** Samples of the last 30 hours, to go with the moving clouds. */
  day?: LightningFile;
}
/** Shown for this long before and after, hours: storms move on. The page gets new ones every three hours. */
const HOURS = 6;
const BYTES = 8;

export class Lightning {
  readonly count: number;
  readonly day: Lightning | null;
  readonly meteosat: boolean;
  /** The stretch of time, days since J2000. */
  readonly from: number;
  readonly to: number;
  /** Degrees. */
  readonly lat: Float32Array;
  readonly lon: Float32Array;
  /** Seconds since `from`. */
  readonly at: Float32Array;
  /** 0 … 1, logarithmic. */
  readonly strength: Float32Array;
  /** Of the cloud lit up, km. */
  readonly radius: Float32Array;

  constructor(file: LightningFile) {
    this.meteosat = !!file.meteosat;
    this.day = file.day ? new Lightning(file.day) : null;
    this.from = daysFromDate(Date.parse(file.from));
    this.to = daysFromDate(Date.parse(file.to));
    const v = new DataView(Uint8Array.from(atob(file.flashes), c => c.charCodeAt(0)).buffer), n = (this.count = Math.floor(v.byteLength / BYTES));
    [this.lat, this.lon, this.at, this.strength, this.radius] = Array.from({ length: 5 }, () => new Float32Array(n));
    for (let k = 0, o = 0; k < n; k++, o += BYTES) {
      this.lat[k] = (v.getInt16(o, true) / 32767) * 90;
      this.lon[k] = (v.getInt16(o + 2, true) / 32767) * 180;
      this.at[k] = (v.getUint16(o + 4, true) / 65536) * this.seconds;
      this.strength[k] = v.getUint8(o + 6) / 255;
      this.radius[k] = v.getUint8(o + 7);
    }
  }
  get seconds() {
    return (this.to - this.from) * 86400;
  }
  get perMinute() {
    return this.count / (this.seconds / 60);
  }
  covers(days: number) {
    return days > this.from - HOURS / 24 && days < this.to + HOURS / 24;
  }
  /** Can the satellites see this place? GOES: from New Zealand to West Africa; Meteosat: 65° around 0° N 0° E. */
  reaches(lat: number, lon: number) {
    const rad = Math.PI / 180;
    return (Math.abs(lat) < 55 && (lon < -20 || lon > 170)) || (this.meteosat && Math.cos(lat * rad) * Math.cos(lon * rad) > Math.cos(65 * rad));
  }
  get date() {
    return new Date(dateFromDays(this.to));
  }
  /** Middle of the stormiest region (cells of 10°) among the places allowed, null if there is none. */
  best(allowed: (lat: number, lon: number) => boolean): { lat: number; lon: number; count: number } | null {
    const cells = new Map<number, { lat: number; lon: number; count: number }>();
    for (let k = 0; k < this.count; k++) {
      if (!allowed(this.lat[k], this.lon[k])) continue;
      const key = Math.floor((this.lat[k] + 90) / 10) * 100 + Math.floor((this.lon[k] + 180) / 10), c = cells.get(key) ?? { lat: 0, lon: 0, count: 0 };
      c.lat += this.lat[k];
      c.lon += this.lon[k];
      c.count++;
      cells.set(key, c);
    }
    let top: { lat: number; lon: number; count: number } | null = null;
    for (const c of cells.values()) if (c.count > (top?.count ?? 0)) top = c;
    return top && { lat: top.lat / top.count, lon: top.lon / top.count, count: top.count };
  }
}
