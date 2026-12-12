// Keplerian orbits: elements at a time, the reference plane, and points on the ellipse (all f64, ecliptic J2000, km).
import type { Orbit, Pole } from '../data/types';
import { DEG, type V3, add, cross, eclipticFromEquatorial, equatorialDirection, normalize, scale } from './math';
import { J2000_JD } from './time';

export interface Elements {
  a: number;
  e: number;
  /** Radians from here on. */
  i: number;
  node: number;
  peri: number;
  M: number;
}

/** Elements at `days` since J2000 (linear rates, as the sources give them). */
export function elementsAt(o: Orbit, days: number): Elements {
  const dt = days - (o.epoch - J2000_JD);
  return {
    a: o.a + (o.da ?? 0) * dt,
    e: Math.min(0.999999, Math.max(0, o.e + (o.de ?? 0) * dt)),
    i: (o.i + (o.di ?? 0) * dt) * DEG,
    node: (o.node + (o.dnode ?? 0) * dt) * DEG,
    peri: (o.peri + (o.dperi ?? 0) * dt) * DEG,
    M: (o.M + o.n * dt) * DEG,
  };
}

/** Basis (X, Y, Z) of the reference plane in ecliptic coordinates; X points to the plane's ascending node on the ICRF equator. */
export type Basis = [V3, V3, V3];
const ECLIPTIC: Basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

export function planeFromPole(raDeg: number, decDeg: number): Basis {
  const p = equatorialDirection(raDeg, decDeg);
  const node = Math.abs(p[2]) > 0.999999 ? ([1, 0, 0] as V3) : normalize(cross([0, 0, 1], p));
  const y = cross(p, node);
  return [eclipticFromEquatorial(node), eclipticFromEquatorial(y), eclipticFromEquatorial(p)];
}

export function referencePlane(o: Orbit, parentPole: Pole | undefined): Basis {
  if (o.frame === 'ecliptic') return ECLIPTIC;
  if (o.frame === 'equator') return parentPole ? planeFromPole(parentPole.ra, parentPole.dec) : ECLIPTIC;
  return planeFromPole(o.frame.ra, o.frame.dec);
}

/** Solves Kepler's equation M = E − e sin E (radians). */
export function eccentricAnomaly(M: number, e: number): number {
  const m = ((M % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  let E = e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let k = 0; k < 50; k++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-14) break;
  }
  return E + (M - m);
}

/** Ellipse in space: point(E) = a(cos E − e)·P + b sin E·Q, relative to the parent. */
export interface Ellipse {
  a: number;
  b: number;
  e: number;
  P: V3;
  Q: V3;
  /** Eccentric anomaly of the body now. */
  E: number;
}

export function ellipse(el: Elements, plane: Basis): Ellipse {
  const cO = Math.cos(el.node), sO = Math.sin(el.node);
  const cw = Math.cos(el.peri), sw = Math.sin(el.peri);
  const ci = Math.cos(el.i), si = Math.sin(el.i);
  const p: V3 = [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si];
  const q: V3 = [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si];
  const toEcl = (v: V3): V3 => add(add(scale(plane[0], v[0]), scale(plane[1], v[1])), scale(plane[2], v[2]));
  return { a: el.a, b: el.a * Math.sqrt(1 - el.e * el.e), e: el.e, P: toEcl(p), Q: toEcl(q), E: eccentricAnomaly(el.M, el.e) };
}

export function pointOnEllipse(o: Ellipse, E: number): V3 {
  const x = o.a * (Math.cos(E) - o.e), y = o.b * Math.sin(E);
  return [o.P[0] * x + o.Q[0] * y, o.P[1] * x + o.Q[1] * y, o.P[2] * x + o.Q[2] * y];
}

/** Normal of the orbital plane (direction of the angular momentum). */
export const orbitNormal = (o: Ellipse): V3 => normalize(cross(o.P, o.Q));
