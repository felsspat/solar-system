// Meteor showers: how many are seen when and where, single meteors in the air, and the stream of dust the Earth passes through. Pure computation.
import data from '../data/showers.json';
import { type Conic, GM_SUN, conicFromState, conicPosition } from './conic';
import { AU_KM, DEG, type V3, add, dot, eclipticFromEquatorial, equatorialDirection, length, scale, sub } from './math';
import { type Observer, type Place, type SkyNow, SkyModel, altAz, artificialFromSqm, separation, skyNow } from './sky';
import type { SolarSystem } from './system';

export type Shower = (typeof data.showers)[number] & { parent?: string };
export const SHOWERS = data.showers as Shower[];
export const showerOf = (code: string) => SHOWERS.find(s => s.code === code);

/** Where the Sun stands in front of the stars, degrees along the ecliptic (J2000): by it showers come back every year. */
export const solarLongitude = (earth: V3) => ((Math.atan2(-earth[1], -earth[0]) / DEG) + 360) % 360;
const turn = (a: number) => ((a + 540) % 360) - 180;

/** The moment nearest to a day at which the Sun stands at a longitude. */
export function dayOfLongitude(earthAt: (days: number) => V3, longitude: number, near: number): number {
  let d = near;
  for (let k = 0; k < 8; k++) d -= turn(solarLongitude(earthAt(d)) - longitude) / 0.9856;
  return d;
}

/** Meteors an hour with the radiant overhead under a perfect sky, at a longitude of the Sun. */
export function zenithRate(s: Shower, longitude: number): number {
  const d = turn(longitude - s.peak);
  return s.zhr * 10 ** (-(d < 0 ? s.b[0] : s.b[1]) * Math.abs(d));
}

/** Direction the meteors come from (it moves a little from day to day), ecliptic J2000. */
export function radiant(s: Shower, longitude: number): V3 {
  const d = Math.max(-25, Math.min(25, turn(longitude - s.peak)));
  return eclipticFromEquatorial(equatorialDirection(s.ra + s.drift[0] * d, s.dec + s.drift[1] * d));
}

/** Faintest star seen halfway up the sky, all around: what counts for meteors. */
export function meteorLimit(s: SkyNow): number {
  const all = [0, 60, 120, 180, 240, 300].map(az => {
    const v = (p: { alt: number; az: number }): V3 => [Math.cos(p.alt * DEG) * Math.cos(p.az * DEG), Math.cos(p.alt * DEG) * Math.sin(p.az * DEG), Math.sin(p.alt * DEG)];
    const dir = v({ alt: 50, az });
    return SkyModel.limitAgainst(s.model.brightness(50, separation(dir, v(s.moon)), separation(dir, v(s.sun))).total) - s.model.extinction(50);
  });
  return all.reduce((a, b) => a + b) / all.length;
}

export interface ShowerNow { shower: Shower; dir: V3; alt: number; az: number; /** Seen by one person in an hour. */ rate: number }

/** The showers of a moment with more than one meteor in two hours under the best sky; the system stands at that moment. */
export function showersNow(system: SolarSystem, s: SkyNow): ShowerNow[] {
  const lon = solarLongitude(system.pos[system.get('earth')!.index]), limit = meteorLimit(s);
  return SHOWERS.filter(x => zenithRate(x, lon) > 0.5).map(shower => {
    const dir = radiant(shower, lon), { alt, az } = altAz(s.observer, dir);
    return { shower, dir, alt, az, rate: alt > 0 ? zenithRate(shower, lon) * Math.sin(alt * DEG) * shower.r ** (limit - 6.5) : 0 };
  });
}

/** When, within half a day, most of a shower is seen at a place. Moves the system's time. */
export function bestOfShower(system: SolarSystem, place: Place, days: number, sqm: number, code: string): (ShowerNow & { days: number }) | null {
  let best: (ShowerNow & { days: number }) | null = null;
  for (let k = -72; k <= 72; k++) {
    const d = days + k / 144;
    system.update(d);
    const now = showersNow(system, skyNow(system, place, 2000 + d / 365.25, artificialFromSqm(sqm))).find(x => x.shower.code === code);
    if (now && now.rate > (best?.rate ?? 0)) best = { ...now, days: d };
  }
  return best;
}

// ---------- single meteors ----------

export interface Meteor {
  /** First and last point, km from the eye: east, north, up. */
  from: V3;
  to: V3;
  seconds: number;
  mag: number;
  /** How much brighter than the faintest that could be seen there, magnitudes. */
  margin: number;
}

/**
 * A made-up meteor of a shower that can be seen: somewhere in the air around, flying exactly away from the radiant at the shower's speed, as
 * bright as the shower's many faint and few bright ones are. radiant: alt/az; limitAt: faintest star there.
 */
export function makeMeteor(s: Shower, at: { alt: number; az: number }, limitAt: (alt: number, az: number) => number, rnd: () => number): Meteor | null {
  const c = Math.cos(at.alt * DEG), way: V3 = [-c * Math.sin(at.az * DEG), -c * Math.cos(at.az * DEG), -Math.sin(at.alt * DEG)];
  if (at.alt < 1) return null;
  for (let k = 0; k < 500; k++) {
    const far = 450 * Math.sqrt(rnd()), dir = 2 * Math.PI * rnd();
    // Faster ones light up higher; the ground falls away below the horizon with the distance.
    const from: V3 = [far * Math.sin(dir), far * Math.cos(dir), 80 + 0.5 * s.v + 8 * (rnd() - 0.5) - (far * far) / 12742];
    const M = 7 + Math.log(1 - rnd()) / Math.log(s.r);
    const deep = 14 + 2.2 * Math.max(0, 6 - M);
    const long = Math.min(deep / -way[2], 70), to = add(from, scale(way, long)), middle = scale(add(from, to), 0.5), d = length(middle);
    const alt = Math.asin(middle[2] / d) / DEG, az = ((Math.atan2(middle[0], middle[1]) / DEG) + 360) % 360;
    if (alt < 2) continue;
    const mag = M + 5 * Math.log10(d / 100), margin = limitAt(alt, az) - mag;
    if (margin > 0) return { from, to, seconds: long / s.v, mag, margin };
  }
  return null;
}

/** East, north, up → our axes. */
export const fromEye = (o: Observer, p: V3): V3 => add(add(scale(o.east, p[0]), scale(o.north, p[1])), scale(o.up, p[2]));

// ---------- the stream ----------

/**
 * The orbit of the dust: it meets the Earth at the peak from the radiant; how fast follows from its period (the measured speed is too
 * rough for long orbits). speed: km/s relative to the Earth, before the Earth pulls it in.
 */
export function streamOrbit(s: Shower, earthAt: (days: number) => V3, near: number): { conic: Conic; days: number; speed: number } {
  const days = dayOfLongitude(earthAt, s.peak, near), r = earthAt(days);
  const earth = scale(sub(earthAt(days + 0.05), earthAt(days - 0.05)), 10); // km/day
  const u = scale(radiant(s, s.peak), -1), a = s.years ** (2 / 3) * AU_KM;
  const fast2 = GM_SUN * (2 / length(r) - 1 / a), b = dot(earth, u);
  const speed = -b + Math.sqrt(Math.max(0, b * b - dot(earth, earth) + fast2));
  return { conic: conicFromState(r, add(earth, scale(u, speed)), days, GM_SUN), days, speed: speed / 86400 };
}

/** Days before and after the perihelion within a distance from the Sun; half the period when the whole orbit is. */
export function within(c: Conic, years: number, km: number): number {
  const half = (years * 365.25) / 2;
  if ((c.q * (1 + c.e)) / (1 - c.e) <= km) return half;
  let lo = 0, hi = half;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    if (length(conicPosition(c, c.tp + m)) < km) lo = m;
    else hi = m;
  }
  return lo;
}

/** Thickness of a stream, km: what the Earth crosses while it lasts (Jenniskens 1994, eq. 9). */
export const thickness = (s: Shower) => (0.0152 / ((s.b[0] + s.b[1]) / 2)) * AU_KM;

