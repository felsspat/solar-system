// Spacecraft as bodies of the solar system. Around the Earth: SGP4 from CelesTrak's mean elements (satellite.js), turned
// with the Earth (TEME → Earth-fixed by Greenwich sidereal time, then our IAU Earth frame), so their place over the
// ground is right. Far out: positions sampled from JPL Horizons, between samples a Catmull–Rom curve.
import { eciToEcf, gstime, json2satrec, propagate } from 'satellite.js';
import type { OMMJsonObject } from 'satellite.js';
import type { BodyData, WikiLink } from '../data/types';
import { type V3, add, scale, sub } from './math';
import type { SampledPath } from './paths';
import type { SolarSystem } from './system';
import { J2000_JD, dateFromDays } from './time';

export type CraftKind = 'station' | 'telescope' | 'earth' | 'weather' | 'probe' | 'rover' | 'helicopter';

export interface CraftInfo {
  kind: CraftKind;
  /** Earth satellites: NORAD number, epoch of the elements (ISO), standard magnitude if known. */
  norad?: number;
  epoch?: string;
  stdMag?: number | null;
  /** Earth satellites: time for one orbit, minutes. */
  periodMin?: number;
  /** Far out: Horizons id and the span of the samples (days since J2000). */
  horizons?: string;
  from?: number;
  to?: number;
  /** Stays at a small body (Hera at Didymos): since when there is a fine path relative to it, and that path. */
  near?: NearPath;
  /** Far out: the sampled positions relative to `centre`. */
  path?: SampledPath;
  centre?: 'sun' | 'earth';
  /** On Mars: everything about the rover (src/astro/rovers.ts). */
  rover?: import('./rovers').RoverData;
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
  deep: ({ id: string; name: string; kind: CraftKind; horizons: string; centre: 'sun' | 'earth'; near?: Samples & { body: string }; wiki?: WikiLink } & Samples)[];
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

export function spacecraftBodies(file: SpacecraftFile): BodyData[] {
  const out: BodyData[] = [];
  for (const s of file.earth) {
    const satrec = json2satrec(s.omm);
    out.push({
      id: s.id, name: s.name, kind: 'spacecraft', parent: 'earth', radius: null, wiki: s.wiki,
      craft: { kind: s.kind, norad: s.norad, epoch: s.omm.EPOCH + 'Z', stdMag: s.stdMag, periodMin: 1440 / Number(s.omm.MEAN_MOTION) },
      track: (days: number, system: SolarSystem) => {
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
    out.push({
      // One that stays at a small body belongs to it; on the way there its path is the one around the Sun.
      id: s.id, name: s.name, kind: 'spacecraft', parent: near?.body ?? s.centre, radius: null, wiki: s.wiki,
      craft: { kind: s.kind, horizons: s.horizons, from: far.from, to: near?.to ?? far.to, near, path: far, centre: s.centre },
      track: near
        ? (days: number, system: SolarSystem) => {
          const close = near.at(days);
          if (close) return close;
          const p = far.at(days);
          return p && days < near.from ? sub(p, system.rel[system.get(near.body)!.index]) : null;
        }
        : far.at,
    });
  }
  return out;
}
