// Small double-precision vector helpers. Everything astronomical stays in f64 (plain numbers);
// only positions relative to the camera's focus go to the GPU as f32.

export type V3 = [number, number, number];

export const DEG = Math.PI / 180;
export const AU_KM = 149597870.7;
export const LY_KM = 9460730472580.8;
export const PC_LY = 3.261563777;
/** Obliquity of the ecliptic at J2000 (IAU 2006). */
export const OBLIQUITY = 23.4392911 * DEG;

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: V3): V3 => {
  const l = length(a);
  return l > 0 ? scale(a, 1 / l) : [0, 0, 1];
};

/** Equatorial (ICRF/J2000) → ecliptic J2000. */
export function eclipticFromEquatorial(v: V3): V3 {
  const c = Math.cos(OBLIQUITY), s = Math.sin(OBLIQUITY);
  return [v[0], c * v[1] + s * v[2], -s * v[1] + c * v[2]];
}

/** Unit vector (equatorial) from right ascension and declination in degrees. */
export function equatorialDirection(raDeg: number, decDeg: number): V3 {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

/** Rotates v about the unit axis k by angle (Rodrigues). */
export function rotate(v: V3, k: V3, angle: number): V3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  return add(add(scale(v, c), scale(cross(k, v), s)), scale(k, dot(k, v) * (1 - c)));
}

export const wrapDeg = (d: number) => ((d % 360) + 360) % 360;
