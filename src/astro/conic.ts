// Orbits of any shape around the Sun, closed or open, by perihelion distance, eccentricity and time of perihelion (for
// comets: the ellipse code in orbit.ts needs a semi-major axis, which a parabola does not have).
import { DEG, type V3, add, cross, dot, length, scale, sub } from './math';
import { eccentricAnomaly } from './orbit';

/** GM of the Sun, km³/day² (DE440). */
export const GM_SUN = 132712440041.279 * 86400 ** 2;

export interface Conic {
  /** Perihelion distance, km. */
  q: number;
  e: number;
  /** Time of perihelion, days since J2000. */
  tp: number;
  /** Towards the perihelion, and 90° ahead in the orbit. */
  P: V3;
  Q: V3;
}

export function conicFromElements(q: number, e: number, iDeg: number, nodeDeg: number, periDeg: number, tp: number): Conic {
  const cO = Math.cos(nodeDeg * DEG), sO = Math.sin(nodeDeg * DEG), cw = Math.cos(periDeg * DEG), sw = Math.sin(periDeg * DEG);
  const ci = Math.cos(iDeg * DEG), si = Math.sin(iDeg * DEG);
  return { q, e, tp, P: [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si], Q: [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si] };
}

/** Hyperbolic anomaly: M = e sinh H − H. Starts above the root (sinh H ≥ H + H³/6), from where Newton falls onto it. */
export function hyperbolicAnomaly(M: number, e: number): number {
  const m = Math.abs(M);
  let H = Math.cbrt((6 * m) / e);
  for (let k = 0; k < 80; k++) {
    const d = (e * Math.sinh(H) - H - m) / (e * Math.cosh(H) - 1);
    H -= d;
    if (Math.abs(d) < 1e-14 * (1 + H)) break;
  }
  return Math.sign(M) * H;
}

/** Place on the orbit at a time, relative to the Sun, km. */
export function conicPosition(c: Conic, days: number, gm = GM_SUN): V3 {
  // Exactly parabolic does not occur in real data; keep clear of the division by zero.
  const e = Math.abs(c.e - 1) < 1e-9 ? 1 + 1e-9 : c.e;
  const a = c.q / Math.abs(1 - e);
  const M = Math.sqrt(gm / a ** 3) * (days - c.tp);
  let x: number, y: number;
  if (e < 1) {
    const E = eccentricAnomaly(M, e);
    x = a * (Math.cos(E) - e);
    y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  } else {
    const H = hyperbolicAnomaly(M, e);
    x = a * (e - Math.cosh(H));
    y = a * Math.sqrt(e * e - 1) * Math.sinh(H);
  }
  return add(scale(c.P, x), scale(c.Q, y));
}

/** Point at a true anomaly (radians). */
export function conicPoint(c: Conic, nu: number): V3 {
  const r = (c.q * (1 + c.e)) / (1 + c.e * Math.cos(nu));
  return add(scale(c.P, r * Math.cos(nu)), scale(c.Q, r * Math.sin(nu)));
}

/** True anomaly of a place (radians, −π … π). */
export const trueAnomaly = (c: Conic, p: V3) => Math.atan2(dot(p, c.Q), dot(p, c.P));

/** The orbit of something at r (km) with velocity v (km/day) at a time, under a pull gm (dust feels less than the Sun's). */
export function conicFromState(r: V3, v: V3, days: number, gm: number): Conic {
  const h = cross(r, v);
  const h2 = dot(h, h);
  const ev = sub(scale(cross(v, h), 1 / gm), scale(r, 1 / length(r)));
  const e = Math.max(length(ev), 1e-12);
  const P = scale(ev, 1 / e);
  const Q = cross(scale(h, 1 / Math.sqrt(h2)), P);
  const q = h2 / gm / (1 + e);
  const a = q / Math.abs(1 - e);
  const nu = Math.atan2(dot(r, Q), dot(r, P));
  let M: number;
  if (e < 1) {
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    M = E - e * Math.sin(E);
  } else {
    const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
    M = e * Math.sinh(H) - H;
  }
  return { q, e, tp: days - M / Math.sqrt(gm / a ** 3), P, Q };
}
