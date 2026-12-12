// The Moon's place from a lunar theory: the main terms of ELP-2000/82 (M. Chapront-Touzé, J. Chapront 1983) as tabulated
// by J. Meeus, Astronomical Algorithms, 2nd ed. (1998), ch. 47: good to about 10″ in longitude and 4″ in latitude.
// Plus the Moon's turning with its librations (IAU WGCCRE 2015, Archinal et al. 2018).
import { DEG, type V3, cross, dot, length, normalize, scale, sub } from './math';
import type { Ellipse } from './orbit';

/** Longitude (1e-6 degrees, sine) and distance (1e-3 km, cosine): multiples of D, M, M′, F, then both coefficients. */
// prettier-ignore
const LR = [
  0,0,1,0,6288774,-20905355, 2,0,-1,0,1274027,-3699111, 2,0,0,0,658314,-2955968, 0,0,2,0,213618,-569925,
  0,1,0,0,-185116,48888, 0,0,0,2,-114332,-3149, 2,0,-2,0,58793,246158, 2,-1,-1,0,57066,-152138,
  2,0,1,0,53322,-170733, 2,-1,0,0,45758,-204586, 0,1,-1,0,-40923,-129620, 1,0,0,0,-34720,108743,
  0,1,1,0,-30383,104755, 2,0,0,-2,15327,10321, 0,0,1,2,-12528,0, 0,0,1,-2,10980,79661,
  4,0,-1,0,10675,-34782, 0,0,3,0,10034,-23210, 4,0,-2,0,8548,-21636, 2,1,-1,0,-7888,24208,
  2,1,0,0,-6766,30824, 1,0,-1,0,-5163,-8379, 1,1,0,0,4987,-16675, 2,-1,1,0,4036,-12831,
  2,0,2,0,3994,-10445, 4,0,0,0,3861,-11650, 2,0,-3,0,3665,14403, 0,1,-2,0,-2689,-7003,
  2,0,-1,2,-2602,0, 2,-1,-2,0,2390,10056, 1,0,1,0,-2348,6322, 2,-2,0,0,2236,-9884,
  0,1,2,0,-2120,5751, 0,2,0,0,-2069,0, 2,-2,-1,0,2048,-4950, 2,0,1,-2,-1773,4130,
  2,0,0,2,-1595,0, 4,-1,-1,0,1215,-3958, 0,0,2,2,-1110,0, 3,0,-1,0,-892,3258,
  2,1,1,0,-810,2616, 4,-1,-2,0,759,-1897, 0,2,-1,0,-713,-2117, 2,2,-1,0,-700,2354,
  2,1,-2,0,691,0, 2,-1,0,-2,596,0, 4,0,1,0,549,-1423, 0,0,4,0,537,-1117,
  4,-1,0,0,520,-1571, 1,0,-2,0,-487,-1739, 2,1,0,-2,-399,0, 0,0,2,-2,-381,-4421,
  1,1,1,0,351,0, 3,0,-2,0,-340,0, 4,0,-3,0,330,0, 2,-1,2,0,327,0,
  0,2,1,0,-323,1165, 1,1,-1,0,299,0, 2,0,3,0,294,0, 2,0,-1,-2,0,8752,
];
/** Latitude (1e-6 degrees, sine): multiples of D, M, M′, F, then the coefficient. */
// prettier-ignore
const B = [
  0,0,0,1,5128122, 0,0,1,1,280602, 0,0,1,-1,277693, 2,0,0,-1,173237, 2,0,-1,1,55413, 2,0,-1,-1,46271,
  2,0,0,1,32573, 0,0,2,1,17198, 2,0,1,-1,9266, 0,0,2,-1,8822, 2,-1,0,-1,8216, 2,0,-2,-1,4324,
  2,0,1,1,4200, 2,1,0,-1,-3359, 2,-1,-1,1,2463, 2,-1,0,1,2211, 2,-1,-1,-1,2065, 0,1,-1,-1,-1870,
  4,0,-1,-1,1828, 0,1,0,1,-1794, 0,0,0,3,-1749, 0,1,-1,1,-1565, 1,0,0,1,-1491, 0,1,1,1,-1475,
  0,1,1,-1,-1410, 0,1,0,-1,-1344, 1,0,0,-1,-1335, 0,0,3,1,1107, 4,0,0,-1,1021, 4,0,-1,1,833,
  0,0,1,-3,777, 4,0,-2,1,671, 2,0,0,-3,607, 2,0,2,-1,596, 2,-1,1,-1,491, 2,0,-2,1,-451,
  0,0,3,-1,439, 2,0,2,1,422, 2,0,-3,-1,421, 2,1,-1,1,-366, 2,1,0,1,-351, 4,0,0,1,331,
  2,-1,1,1,315, 2,-2,0,-1,302, 0,0,1,3,-283, 2,1,1,-1,-229, 1,1,0,-1,223, 1,1,0,1,223,
  0,1,-2,-1,-220, 2,1,-1,-1,-220, 1,0,1,1,-185, 2,-1,-2,-1,181, 0,1,2,1,-177, 4,0,-2,-1,176,
  4,-1,-1,-1,166, 1,0,1,-1,-164, 4,0,1,-1,132, 1,0,-1,-1,-119, 4,-1,0,-1,115, 2,-2,0,1,107,
];

/** The series' polynomials hold for some thousand years around now; beyond, the mean orbit has to do. */
export const THEORY_DAYS = 3000 * 365.25;

/** Geocentric ecliptic longitude, latitude (degrees, mean ecliptic and equinox of the date) and distance (km). */
export function moonOfDate(days: number): { lon: number; lat: number; km: number } {
  const T = days / 36525, T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  const L = 218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000;
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000;
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000;
  const Mm = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000;
  const F = 93.272095 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000;
  // The Earth's orbit gets rounder: terms with the Sun's anomaly M shrink.
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const ecc = [1, E, E * E];
  const sin = (deg: number) => Math.sin((deg % 360) * DEG);
  let l = 3958 * sin(119.75 + 131.849 * T) + 1962 * sin(L - F) + 318 * sin(53.09 + 479264.29 * T);
  let b = -2235 * sin(L) + 382 * sin(313.45 + 481266.484 * T) + 175 * sin(119.75 + 131.849 * T - F)
    + 175 * sin(119.75 + 131.849 * T + F) + 127 * sin(L - Mm) - 115 * sin(L + Mm);
  let r = 0;
  for (let k = 0; k < LR.length; k += 6) {
    const a = ((LR[k] * D + LR[k + 1] * M + LR[k + 2] * Mm + LR[k + 3] * F) % 360) * DEG, f = ecc[Math.abs(LR[k + 1])];
    l += LR[k + 4] * f * Math.sin(a);
    r += LR[k + 5] * f * Math.cos(a);
  }
  for (let k = 0; k < B.length; k += 5) {
    b += B[k + 4] * ecc[Math.abs(B[k + 1])] * sin(B[k] * D + B[k + 1] * M + B[k + 2] * Mm + B[k + 3] * F);
  }
  // Meeus' mean longitude contains the light time (−0.70″): taken out again, our places are geometric.
  return { lon: (((L + l / 1e6 + 0.7 / 3600) % 360) + 360) % 360, lat: b / 1e6, km: 385000.56 + r / 1000 };
}

/** Geocentric place of the Moon, ecliptic J2000, km. */
export function moonPosition(days: number): V3 {
  const { lon, lat, km } = moonOfDate(days);
  // Ecliptic and equinox of the date → J2000 (Meeus ch. 21, IAU 1976 precession).
  const t = -days / 36525, T = -t;
  const sec = DEG / 3600;
  const eta = ((47.0029 - 0.06603 * T + 0.000598 * T * T) * t + (-0.03302 + 0.000598 * T) * t * t + 0.00006 * t ** 3) * sec;
  const Pi = 174.876384 * DEG + (3289.4789 * T + 0.60622 * T * T - (869.8089 + 0.50491 * T) * t + 0.03536 * t * t) * sec;
  const p = ((5029.0966 + 2.22226 * T - 0.000042 * T * T) * t + (1.11113 - 0.000042 * T) * t * t - 0.000006 * t ** 3) * sec;
  const l = lon * DEG, b = lat * DEG;
  const A = Math.cos(eta) * Math.cos(b) * Math.sin(Pi - l) - Math.sin(eta) * Math.sin(b);
  const C = Math.cos(b) * Math.cos(Pi - l);
  const S = Math.cos(eta) * Math.sin(b) + Math.sin(eta) * Math.cos(b) * Math.sin(Pi - l);
  const l0 = p + Pi - Math.atan2(A, C), cb = Math.sqrt(Math.max(0, 1 - S * S));
  return [km * cb * Math.cos(l0), km * cb * Math.sin(l0), km * S];
}

/**
 * The ellipse that fits the place and speed at this moment (osculating; mu in km³/s²): for the line of the orbit. The
 * Sun's pull changes it all the time.
 */
export function osculating(position: (days: number) => V3, days: number, mu: number): Ellipse {
  const h = 0.01, r = position(days);
  const v = scale(sub(position(days + h), position(days - h)), 1 / (2 * h * 86400));
  const d = length(r), a = 1 / (2 / d - dot(v, v) / mu);
  const ev = sub(scale(r, dot(v, v) / mu - 1 / d), scale(v, dot(r, v) / mu));
  const e = length(ev), P = normalize(ev), Q = cross(normalize(cross(r, v)), P), b = a * Math.sqrt(1 - e * e);
  return { a, b, e, P, Q, E: Math.atan2(dot(r, Q) / b, dot(r, P) / a + e) };
}

// Pole and prime meridian: angles E1–E13 (degrees, degrees per day) and the terms with them.
// prettier-ignore
const ANGLES: [number, number][] = [
  [125.045, -0.0529921], [250.089, -0.1059842], [260.008, 13.0120009], [176.625, 13.3407154], [357.529, 0.9856003],
  [311.589, 26.4057084], [134.963, 13.064993], [276.617, 0.3287146], [34.226, 1.7484877], [15.134, -0.1589763],
  [119.743, 0.0036096], [239.961, 0.1643573], [25.053, 12.9590088],
];
const RA = [-3.8787, -0.1204, 0.07, -0.0172, 0, 0.0072, 0, 0, 0, -0.0052, 0, 0, 0.0043];
const DEC = [1.5419, 0.0239, -0.0278, 0.0068, 0, -0.0029, 0.0009, 0, 0, 0.0008, 0, 0, -0.0009];
const W = [3.561, 0.1208, -0.0642, 0.0158, 0.0252, -0.0066, -0.0047, -0.0046, 0.0028, 0.0052, 0.004, 0.0019, -0.0044];

/** What the periodic terms add to the Moon's pole (right ascension, declination) and prime meridian, degrees. */
export function moonWobble(days: number): { ra: number; dec: number; w: number } {
  const out = { ra: 0, dec: 0, w: 0 };
  ANGLES.forEach(([e0, rate], k) => {
    const e = ((e0 + rate * days) % 360) * DEG;
    out.ra += RA[k] * Math.sin(e);
    out.dec += DEC[k] * Math.cos(e);
    out.w += W[k] * Math.sin(e);
  });
  return out;
}
