// Spacecraft as bodies of the solar system. Around the Earth: SGP4 from CelesTrak's mean elements (satellite.js), turned
// with the Earth (TEME → Earth-fixed by Greenwich sidereal time, then our IAU Earth frame), so their place over the
// ground is right. Far out: positions sampled from JPL Horizons, between samples a Catmull–Rom curve.
import { eciToEcf, gstime, json2satrec, propagate } from 'satellite.js';
import type { OMMJsonObject } from 'satellite.js';
import type { BodyData, WikiLink } from '../data/types';
import { type V3, add, scale, sub } from './math';
import type { Axes, SampledPath } from './paths';
import type { SolarSystem } from './system';
import { J2000_JD, dateFromDays, daysFromDate } from './time';

export type CraftKind = 'station' | 'telescope' | 'earth' | 'weather' | 'probe' | 'rover' | 'helicopter' | 'crewed' | 'apollo';

export interface CraftInfo {
  kind: CraftKind;
  /** Earth satellites: NORAD number, epoch of the elements (ISO), standard magnitude if known. */
  norad?: number;
  epoch?: string;
  stdMag?: number | null;
  /** Earth satellites: time for one orbit, minutes. */
  periodMin?: number;
  /** Earth satellites: the way of the last revolution (until `days`), and the axes its coordinates count along at that time. */
  revolution?: (days: number, system: SolarSystem) => { path: SampledPath; axes: Axes } | null;
  /** Far out: Horizons id and the span of the samples (days since J2000). */
  horizons?: string;
  from?: number;
  to?: number;
  /** Stays at a small body (Hera at Didymos): since when there is a fine path relative to it, and that path. */
  near?: NearPath;
  /** Far out: the sampled positions relative to `centre`. */
  path?: SampledPath;
  centre?: 'sun' | 'earth';
  /** Passes of planets, in order. */
  flybys?: Flyby[];
  /** Its path is loaded only when needed (src/astro/missions.ts). */
  mission?: import('./missions').Mission;
  /** On Mars: everything about the rover (src/astro/rovers.ts). */
  rover?: import('./rovers').RoverData;
  /** On the Moon: where Apollo landed (same file). */
  apollo?: import('./rovers').ApolloSite;
}

/** Satellites are shown this many days around the day of their elements: farther off the place means nothing (and SGP4 needs long). */
const SGP4_DAYS = 365;
/** Passing a planet: the fine path takes over from the one around the Sun during this many days at its ends. */
const BLEND = 0.15;

/** A probe's pass of a planet or asteroid, or its arrival there. */
export interface Flyby {
  /** Our id of the planet; asteroids we do not have: only a name. */
  body?: string;
  name?: string;
  /** Time of the closest point (days since J2000), distance from the centre, km. */
  days: number;
  km: number;
  arrival?: boolean;
  /** Not a pass: the time spent around the planet (missions); whole: so short that all of its path is drawn. */
  orbit?: boolean;
  whole?: boolean;
  /** The path relative to the planet, every 5 minutes, for half a day before and after. */
  path?: SampledPath;
}

/** Positions relative to a small body (ecliptic J2000, km). */
export interface NearPath extends SampledPath {
  /** Our id of the body. */
  body: string;
}

/** Equally spaced positions: x, y, z in km, one after the other; jd0 and step in days. */
interface Samples {
  jd0: number;
  step: number;
  xyz: number[];
}

export interface SpacecraftFile {
  fetched: string;
  earth: { id: string; name: string; kind: CraftKind; norad: number; stdMag: number | null; omm: OMMJsonObject; wiki?: WikiLink }[];
  deep: ({ id: string; name: string; kind: CraftKind; horizons: string; centre: 'sun' | 'earth'; near?: Samples & { body: string };
    flybys?: ({ body?: string; name?: string; jd: number; km: number; arrival?: boolean } & Partial<Samples>)[]; wiki?: WikiLink } & Samples)[];
}

/** Catmull–Rom through equally spaced samples; t in sample units. */
function sample(xyz: number[], t: number): V3 {
  const n = xyz.length / 3;
  const i = Math.min(n - 2, Math.max(0, Math.floor(t)));
  const u = t - i;
  const p = (k: number, c: number) => xyz[Math.min(n - 1, Math.max(0, k)) * 3 + c];
  const out: V3 = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const p0 = p(i - 1, c), p1 = p(i, c), p2 = p(i + 1, c), p3 = p(i + 2, c);
    out[c] = 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
  }
  return out;
}

/** Span and curve of equally spaced samples. */
export function curve(s: Samples): SampledPath {
  const from = s.jd0 - J2000_JD;
  const to = from + (s.xyz.length / 3 - 1) * s.step;
  return { from, to, step: s.step, xyz: s.xyz, at: (days: number) => (days < from || days > to ? null : sample(s.xyz, (days - from) / s.step)) };
}

/** Samples of a satellite's revolution on a circle. */
export const PER_REVOLUTION = 120;
/** On an eccentric orbit more, as the satellite runs much faster near the Earth than on average (Chandra, e = 0.76: 660). */
export function perRevolution(e: number) {
  return Math.round(PER_REVOLUTION * Math.max(1, Math.sqrt((1 + e) / (1 - e) ** 3) / 2));
}

export function spacecraftBodies(file: SpacecraftFile): BodyData[] {
  const out: BodyData[] = [];
  for (const s of file.earth) {
    const satrec = json2satrec(s.omm);
    const epoch = daysFromDate(Date.parse(s.omm.EPOCH + 'Z'));
    // SGP4's axes do not turn with the Earth, so in them the way is a closed curve: computed for a while, then used as it is.
    const per = perRevolution(Number(s.omm.ECCENTRICITY) || 0), period = 1 / Number(s.omm.MEAN_MOTION), step = period / per;
    let path: SampledPath | null = null;
    const revolution = (days: number, system: SolarSystem) => {
      if (Math.abs(days - epoch) > SGP4_DAYS - 1) return null;
      if (!path || days - period < path.from + step || days > path.to - 2 * step) { // the curve is poor at its very ends
        const from = days - 1.25 * period, xyz: number[] = [];
        for (let k = 0; k <= per * 1.5; k++) {
          const p = propagate(satrec, new Date(dateFromDays(from + k * step)))?.position;
          if (!p || !Number.isFinite(p.x)) return null;
          xyz.push(p.x, p.y, p.z);
        }
        path = curve({ jd0: from + J2000_JD, step, xyz });
      }
      const f = system.frame(system.get('earth')!), turned = gstime(new Date(dateFromDays(days)));
      const axis = (x: number, y: number, z: number): V3 => {
        const e = eciToEcf({ x, y, z }, turned);
        return add(add(scale(f.x, e.x), scale(f.y, e.y)), scale(f.z, e.z));
      };
      return { path, axes: [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)] as Axes };
    };
    out.push({
      id: s.id, name: s.name, kind: 'spacecraft', parent: 'earth', radius: null, wiki: s.wiki,
      craft: { kind: s.kind, norad: s.norad, epoch: s.omm.EPOCH + 'Z', stdMag: s.stdMag, periodMin: 1440 / Number(s.omm.MEAN_MOTION), revolution },
      track: (days: number, system: SolarSystem) => {
        if (Math.abs(days - epoch) > SGP4_DAYS) return null;
        const date = new Date(dateFromDays(days));
        const pv = propagate(satrec, date);
        if (!pv || !pv.position || !Number.isFinite(pv.position.x)) return null;
        const ecf = eciToEcf(pv.position, gstime(date));
        const f = system.frame(system.get('earth')!);
        return add(add(scale(f.x, ecf.x), scale(f.y, ecf.y)), scale(f.z, ecf.z));
      },
    });
  }
  for (const s of file.deep) {
    const far = curve(s);
    const near = s.near && { body: s.near.body, ...curve(s.near) };
    const flybys = (s.flybys ?? []).map((f): Flyby => ({
      body: f.body, name: f.name, days: f.jd - J2000_JD, km: f.km, arrival: f.arrival,
      path: f.xyz && curve({ jd0: f.jd0!, step: f.step!, xyz: f.xyz }),
    }));
    // Around the Sun, and near a planet along the fine path relative to it: our planets are a little off their true places
    // (JPL's approximate elements), so only that puts the probe at the right height above them.
    const around = (days: number, system: SolarSystem): V3 | null => {
      const p = far.at(days);
      const f = flybys.find(f => f.path && days > f.path.from && days < f.path.to);
      if (!p || !f) return p;
      const u = Math.min(1, (days - f.path!.from) / BLEND, (f.path!.to - days) / BLEND), w = u * u * (3 - 2 * u);
      const planet = system.place(system.get(f.body!)!) /* computed just before the probes */;
      return add(scale(p, 1 - w), scale(add(planet, f.path!.at(days)!), w));
    };
    out.push({
      // One that stays at a small body belongs to it; on the way there its path is the one around the Sun.
      id: s.id, name: s.name, kind: 'spacecraft', parent: near?.body ?? s.centre, radius: null, wiki: s.wiki,
      craft: { kind: s.kind, horizons: s.horizons, from: far.from, to: near?.to ?? far.to, near, path: far, centre: s.centre, flybys },
      track: near
        ? (days: number, system: SolarSystem) => {
          const close = near.at(days);
          if (close) return close;
          const p = around(days, system);
          return p && days < near.from ? sub(p, system.rel[system.get(near.body)!.index]) : null;
        }
        : around,
    });
  }
  return out;
}
