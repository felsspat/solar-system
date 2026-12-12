// Exoplanet systems. Measured: size of the orbit (a or period), often eccentricity and inclination against the sky.
// Unknown and assumed here (the panel says so): the orientation of the orbit around the line of sight, the argument of
// periastron, and where on the orbit the planet is now (a fixed phase from the planet's name).
import type { ExoplanetData, StarData } from '../data/types';
import { AU_KM, DEG, LY_KM, type V3, cross, normalize, scale, add } from './math';
import { type Ellipse, eccentricAnomaly, pointOnEllipse } from './orbit';

export const EARTH_RADIUS_KM = 6371.0;
export const SUN_RADIUS_KM = 695700;

export const starPosKm = (s: StarData): V3 => [s.pos[0] * LY_KM, s.pos[1] * LY_KM, s.pos[2] * LY_KM];

/** Semi-major axis in AU, from the table or from the period and the star's mass (Kepler's third law). */
export function semiMajorAxisAu(p: ExoplanetData, star: StarData): number | null {
  if (p.a) return p.a;
  if (p.period) return Math.cbrt((star.mass ?? 1) * (p.period / 365.25) ** 2);
  return null;
}

export function periodDays(p: ExoplanetData, star: StarData): number | null {
  if (p.period) return p.period;
  if (p.a) return 365.25 * Math.sqrt(p.a ** 3 / (star.mass ?? 1));
  return null;
}

/** Radius in km and whether it is estimated (from the mass, with a simple mass–radius relation). */
export function planetRadius(p: ExoplanetData): { km: number; estimated: boolean } | null {
  if (p.radius) return { km: p.radius * EARTH_RADIUS_KM, estimated: false };
  if (!p.mass) return null;
  // Chen & Kipping (2017), rough: rocky up to ~2 Me, then Neptunes, then giants of about Jupiter's size.
  const re = p.mass < 2 ? p.mass ** 0.28 : p.mass < 130 ? 0.8 * p.mass ** 0.59 : 11.2;
  return { km: re * EARTH_RADIUS_KM, estimated: true };
}

/** Stable pseudo-random number in [0, 1) from a name. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/** Orbit of the planet relative to its star; null when even the size of the orbit is unknown. */
export function exoEllipse(p: ExoplanetData, star: StarData, days: number): Ellipse | null {
  const aAu = semiMajorAxisAu(p, star);
  if (!aAu) return null;
  const a = aAu * AU_KM;
  const e = Math.min(p.e ?? 0, 0.95);
  // Line of sight (Sun → star); the sky plane is perpendicular to it. Inclination 90° = edge-on.
  const los = normalize(starPosKm(star));
  const ref = Math.abs(los[2]) > 0.99 ? ([1, 0, 0] as V3) : ([0, 0, 1] as V3);
  const u = normalize(cross(los, ref));
  const v = cross(los, u);
  const inc = (p.i ?? (p.method === 'Transit' ? 89 : 60)) * DEG;
  // Orbit normal tilted from the line of sight by the inclination (towards u); nodes along v.
  const normal = add(scale(los, -Math.cos(inc)), scale(u, Math.sin(inc)));
  const P = v;
  const Q = normalize(cross(normal, P));
  const period = periodDays(p, star) ?? 365.25;
  const M = 2 * Math.PI * (hash01(p.name) + days / period);
  return { a, b: a * Math.sqrt(1 - e * e), e, P, Q, E: eccentricAnomaly(M, e) };
}

export function exoPosition(p: ExoplanetData, star: StarData, days: number): V3 {
  const el = exoEllipse(p, star, days);
  const s = starPosKm(star);
  return el ? add(s, pointOnEllipse(el, el.E)) : s;
}

/** Rough colour of a planet by size and temperature – only a hint, nobody has seen these surfaces. */
export function exoColor(p: ExoplanetData): [number, number, number] {
  const r = planetRadius(p)?.km ?? EARTH_RADIUS_KM;
  const re = r / EARTH_RADIUS_KM;
  const hot = (p.teq ?? 300) > 1000;
  if (re > 6) return hot ? [0.85, 0.45, 0.3] : [0.85, 0.75, 0.6];
  if (re > 2) return [0.45, 0.65, 0.9];
  return hot ? [0.6, 0.35, 0.25] : [0.6, 0.55, 0.5];
}

/** RGB of a star from its B−V colour index (black body after Ballesteros 2012, tinted towards what eyes see). */
export function starColor(bv: number | undefined): [number, number, number] {
  const b = Math.max(-0.4, Math.min(2.0, bv ?? 0.65));
  const t = 4600 * (1 / (0.92 * b + 1.7) + 1 / (0.92 * b + 0.62));
  return kelvinToRgb(t);
}

export function kelvinToRgb(k: number): [number, number, number] {
  // Tanner Helland's fit of the black-body colours.
  const t = k / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * (t - 60) ** -0.1332047592;
    g = 288.1221695283 * (t - 60) ** -0.0755148492;
    b = 255;
  }
  const c = (v: number) => Math.max(0, Math.min(255, v)) / 255;
  return [c(r), c(g), c(b)];
}
