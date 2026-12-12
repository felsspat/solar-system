// Where a phone points: from its orientation angles to a direction in the sky, and from the magnetic to the true north.
import wmm from '../data/wmm2025.json';
import { DEG, type V3, add, dot, normalize, scale, sub } from './math';

/** Directions east, north, up at the place of the phone. */
export interface Look {
  /** Out of the back of the phone. */
  forward: V3;
  /** Upwards on the screen. */
  up: V3;
}

/**
 * The browser's angles (W3C Device Orientation: turned by alpha about the vertical, beta about the phone's x, gamma about its y
 * axis; degrees) and the turn of the screen's contents → where the back of the phone looks. North is the one alpha counts from.
 */
export function lookOf(alpha: number, beta: number, gamma: number, screenAngle: number): Look {
  const ca = Math.cos(alpha * DEG), sa = Math.sin(alpha * DEG), cb = Math.cos(beta * DEG), sb = Math.sin(beta * DEG);
  const cg = Math.cos(gamma * DEG), sg = Math.sin(gamma * DEG);
  // Columns of Rz(alpha) · Rx(beta) · Ry(gamma): the phone's axes (x right, y to its top, z out of the screen).
  const x: V3 = [ca * cg - sa * sb * sg, sa * cg + ca * sb * sg, -cb * sg];
  const y: V3 = [-sa * cb, ca * cb, sb];
  const z: V3 = [ca * sg + sa * sb * cg, sa * sg - ca * sb * cg, cb * cg];
  const t = screenAngle * DEG;
  return { forward: scale(z, -1), up: add(scale(x, Math.sin(t)), scale(y, Math.cos(t))) };
}

/** Turns a look about the vertical, towards the east (degrees). */
export function turned(l: Look, degrees: number): Look {
  const c = Math.cos(degrees * DEG), s = Math.sin(degrees * DEG);
  const f = (v: V3): V3 => [v[0] * c + v[1] * s, v[1] * c - v[0] * s, v[2]];
  return { forward: f(l.forward), up: f(l.up) };
}

/** Moves from one look towards another by a share k: calms the trembling of the sensors. */
export function blend(a: Look, b: Look, k: number): Look {
  const forward = normalize(add(scale(a.forward, 1 - k), scale(b.forward, k)));
  const up = add(scale(a.up, 1 - k), scale(b.up, k));
  return { forward, up: normalize(sub(up, scale(forward, dot(up, forward)))) };
}

export const altAzOf = (v: V3) => ({ alt: Math.asin(Math.max(-1, Math.min(1, v[2]))) / DEG, az: (Math.atan2(v[0], v[1]) / DEG + 360) % 360 });

/**
 * Declination: how far east of the true north a compass needle points, degrees. World Magnetic Model 2025, made for
 * 2025–2030; height in metres. Meaningless close to the magnetic poles.
 */
export function declination(lat: number, lon: number, height: number, year: number): number {
  const A = 6378.137, F = 1 / 298.257223563, RE = 6371.2;
  const phi = lat * DEG, lam = lon * DEG, e2 = F * (2 - F), h = height / 1000;
  const n0 = A / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const p = (n0 + h) * Math.cos(phi), z = (n0 * (1 - e2) + h) * Math.sin(phi);
  const r = Math.hypot(p, z), s = z / r, c = Math.max(1e-9, p / r); // sine and cosine of the geocentric latitude
  // Schmidt's half-normalised Legendre functions of sin(latitude) and their derivatives by latitude.
  const N = 12, P: number[][] = [[1]], D: number[][] = [[0]];
  for (let n = 1; n <= N; n++) {
    P.push([]);
    D.push([]);
    for (let m = 0; m <= n; m++) {
      if (m === n) {
        const k = n === 1 ? 1 : Math.sqrt((2 * n - 1) / (2 * n));
        P[n][m] = k * c * P[n - 1][m - 1];
        D[n][m] = k * (c * D[n - 1][m - 1] - s * P[n - 1][m - 1]);
      } else {
        const q = Math.sqrt(n * n - m * m), k1 = (2 * n - 1) / q, k2 = n - 1 > m ? Math.sqrt((n - 1) ** 2 - m * m) / q : 0;
        P[n][m] = k1 * s * P[n - 1][m] - (k2 ? k2 * P[n - 2][m] : 0);
        D[n][m] = k1 * (s * D[n - 1][m] + c * P[n - 1][m]) - (k2 ? k2 * D[n - 2][m] : 0);
      }
    }
  }
  let north = 0, east = 0, down = 0;
  for (const [n, m, g0, h0, dg, dh] of wmm.terms) {
    const g = g0 + dg * (year - wmm.epoch), hh = h0 + dh * (year - wmm.epoch), f = (RE / r) ** (n + 2);
    const cm = Math.cos(m * lam), sm = Math.sin(m * lam);
    north -= f * (g * cm + hh * sm) * D[n][m];
    east += (f * m * (g * sm - hh * cm) * P[n][m]) / c;
    down -= f * (n + 1) * (g * cm + hh * sm) * P[n][m];
  }
  // From the geocentric to the plumb-line directions.
  const psi = Math.asin(s) - phi;
  return Math.atan2(east, north * Math.cos(psi) - down * Math.sin(psi)) / DEG;
}
