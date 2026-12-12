// Comets and interstellar visitors. Their orbits change from year to year (Jupiter; gas streaming off), so the data hold
// one set of orbital elements per year (JPL Horizons); in between we blend the places two neighbouring sets give.
// Tails: directions and shape are computed, length and brightness only estimated (see tail()).
import type { BodyData, WikiLink } from '../data/types';
import { type Conic, GM_SUN, conicFromElements, conicFromState, conicPosition } from './conic';
import { AU_KM, type V3, add, dot, length, normalize, scale, sub } from './math';
import { type Nucleus, nucleus } from './nucleus';
import { J2000_JD } from './time';

export interface CometsFile {
  generated: string;
  comets: {
    id: string; name: string; nameDe?: string; designation: string; class: string; radius: number | null; rotationHours: number | null;
    m1: number | null; k1: number | null; /** Seen: JD and magnitude. */ seen?: [number, number]; jd0: number; step: number; sets: number[]; wiki?: WikiLink;
  }[];
}

export interface CometInfo {
  /** Came from another star: an open orbit far from the parabola. */
  interstellar: boolean;
  /** The orbit at a time (the yearly set nearest to it). */
  conicAt: (days: number) => Conic;
  position: (days: number) => V3;
  /** Total brightness law: m = m1 + k1 · log10(r), at 1 AU from the Earth. */
  m1: number | null;
  k1: number | null;
  /** Shape and turning, where a probe has been. */
  nucleus?: Nucleus;
  /** An observed magnitude; H (at 1 AU from Sun and Earth) follows from it when first needed. */
  seen?: { days: number; mag: number; H?: number };
}

/**
 * Apparent magnitude (the whole comet) from a place: from an observed magnitude where we have one, with the usual law for
 * comets (10 log r), else from JPL's brightness law. null when neither is known. Outbursts and dust lit from behind (much
 * brighter) are not in it.
 */
export function cometMagnitude(info: CometInfo, days: number, from: V3, earth: (days: number) => V3): number | null {
  const law = (d: number, eye: V3, k: number) => {
    const p = info.position(d);
    return 5 * Math.log10(length(sub(p, eye)) / AU_KM) + k * Math.log10(length(p) / AU_KM);
  };
  if (info.seen) {
    info.seen.H ??= info.seen.mag - law(info.seen.days, earth(info.seen.days), 10);
    return info.seen.H + law(days, from, 10);
  }
  return info.m1 == null || info.k1 == null ? null : info.m1 + law(days, from, info.k1);
}

export function cometBodies(file: CometsFile): BodyData[] {
  return file.comets.map((c): BodyData => {
    const n = c.sets.length / 6;
    const from = c.jd0 - J2000_JD;
    const conics = Array.from({ length: n }, (_, k) => {
      const [q, e, i, node, peri, tp] = c.sets.slice(6 * k, 6 * k + 6);
      return conicFromElements(q, e, i, node, peri, tp - J2000_JD);
    });
    const position = (days: number): V3 => {
      const t = Math.min(n - 1, Math.max(0, (days - from) / c.step)); // beyond the data: the first or last set
      const k = Math.min(n - 2, Math.floor(t));
      const u = t - k, w = u * u * (3 - 2 * u);
      if (w === 0) return conicPosition(conics[k], days);
      if (w === 1) return conicPosition(conics[k + 1], days);
      return add(scale(conicPosition(conics[k], days), 1 - w), scale(conicPosition(conics[k + 1], days), w));
    };
    const info: CometInfo = {
      nucleus: nucleus(c.id), interstellar: c.sets[1] > 1.05, position, m1: c.m1, k1: c.k1, seen: c.seen && { days: c.seen[0] - J2000_JD, mag: c.seen[1] },
      conicAt: days => conics[Math.min(n - 1, Math.max(0, Math.round((days - from) / c.step)))],
    };
    return {
      id: c.id, name: c.name, nameDe: c.nameDe, designation: c.designation, kind: 'comet', class: c.class, parent: 'sun',
      radius: c.radius, rotationHours: c.rotationHours, wiki: c.wiki, comet: info, track: position,
    };
  });
}

/**
 * How active a comet is now, 0 … 1, from its brightness law and the distance from the Sun: beyond about 4 AU it is too
 * cold for water ice to turn to gas. Only for the picture.
 */
export function activity(info: CometInfo, sunKm: number): number {
  if (info.m1 == null || info.k1 == null) return 0;
  const r = sunKm / AU_KM;
  const m = info.m1 + info.k1 * Math.log10(r);
  const cold = Math.min(1, Math.max(0, (6 - r) / 3));
  return cold * Math.min(1, Math.max(0, (16 - m) / 12));
}

/** Speed of the solar wind, km/day (typical 400 km/s). */
const WIND = 400 * 86400;
export const DUST_AGES = 60, DUST_SIZES = 14;

export interface Tail {
  /** Dust: places relative to the nucleus, km; for every age (0 … 1 of the oldest) all grain sizes (β rising). */
  dust: { p: V3; age: number; beta: number }[];
  /** Plasma tail: direction (unit) and length, km. */
  ion: { dir: V3; length: number };
}

/**
 * Dust tail after Finson & Probstein (1968): grains leave the nucleus and then fly on their own orbits, on which sunlight
 * pushes them away from the Sun – as if its pull were weaker by the share β (the smaller the grain, the larger). Where
 * grains of many ages and sizes are now makes the curved fan. The plasma tail is carried off by the solar wind: straight
 * away from the Sun, a little aslant because the comet moves.
 */
export function tail(info: CometInfo, days: number): Tail | null {
  const r = info.position(days);
  const s = activity(info, length(r));
  if (s <= 0.01) return null;
  const oldest = 15 + 75 * s; // days
  const dust: Tail['dust'] = [];
  const velocity = (d: number) => scale(sub(info.position(d + 0.02), info.position(d - 0.02)), 25); // km/day
  // The blend of two orbits is not exactly one orbit: measure the grains against where a grain without pressure would be.
  for (let i = 0; i < DUST_AGES; i++) {
    const age = ((i + 1) / DUST_AGES) ** 1.5;
    const t0 = days - age * oldest;
    const r0 = info.position(t0), v0 = velocity(t0);
    const still = conicPosition(conicFromState(r0, v0, t0, GM_SUN), days);
    for (let k = 0; k < DUST_SIZES; k++) {
      const beta = 0.02 * 40 ** (k / (DUST_SIZES - 1)); // 0.02 … 0.8
      const gm = GM_SUN * (1 - beta);
      dust.push({ p: sub(conicPosition(conicFromState(r0, v0, t0, gm), days, gm), still), age, beta });
    }
  }
  const out = normalize(r), v = velocity(days);
  const across = sub(v, scale(out, dot(v, out)));
  return { dust, ion: { dir: normalize(sub(scale(out, WIND), across)), length: s * 0.6 * AU_KM } };
}
