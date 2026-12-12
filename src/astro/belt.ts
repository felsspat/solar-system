// The cloud of asteroids (scripts/build-belt.mjs): some 13 000 known ones as points, each on its own orbit. The view
// solves Kepler's equation on the graphics card; here are the orbits and the mean anomalies at a time.
import type { Orbit } from '../data/types';
import { AU_KM, DEG, type V3 } from './math';
import { ellipse, elementsAt, pointOnEllipse } from './orbit';
import { J2000_JD } from './time';

export interface BeltFile {
  /** JD of the mean anomalies. */
  epoch: number;
  hMax: number;
  /** Six numbers each: a (AU), e, inclination, node, argument of perihelion, mean anomaly (degrees). */
  belt: number[];
  trojans: number[];
}

/** Mean motion (radians/day) of a body without mass at 1 AU (Gauss' constant). */
const GAUSS = 0.01720209895;
/** Period in which a Jupiter trojan swings around L4 or L5 (small swings), days. */
const SWING = 148 * 365.25;

export class Belt {
  readonly count: number;
  readonly trojansFrom: number;
  /** a·P and b·Q of every orbit, km (heliocentric, ecliptic), and e: place = aP (cos E − e) + bQ sin E. */
  readonly P: V3[] = [];
  readonly Q: V3[] = [];
  readonly e: number[] = [];
  private M0: number[] = [];
  private n: number[] = [];
  /** Trojans: longitude ahead of Jupiter (degrees) at the epoch, of the point they swing around, and speed (degrees/day). */
  private swing: { ahead: number; center: number; rate: number; peri: number }[] = [];
  private epoch: number;

  constructor(file: BeltFile, private jupiter: Orbit) {
    const all = [...file.belt, ...file.trojans];
    this.count = all.length / 6;
    this.trojansFrom = file.belt.length / 6;
    this.epoch = file.epoch - J2000_JD;
    const J = this.jupiterLongitude(this.epoch), nJ = jupiter.n + (jupiter.dperi ?? 0) + (jupiter.dnode ?? 0);
    for (let k = 0; k < this.count; k++) {
      const [a, e, i, node, peri, M] = all.slice(6 * k, 6 * k + 6);
      const el = ellipse({ a: a * AU_KM, e, i: i * DEG, node: node * DEG, peri: peri * DEG, M: M * DEG }, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
      this.P.push([el.P[0] * el.a, el.P[1] * el.a, el.P[2] * el.a]);
      this.Q.push([el.Q[0] * el.b, el.Q[1] * el.b, el.Q[2] * el.b]);
      this.e.push(e);
      this.M0.push(M * DEG);
      this.n.push(GAUSS / a ** 1.5);
      if (k >= this.trojansFrom) {
        const ahead = wrap(node + peri + M - J);
        this.swing.push({ ahead, center: ahead > 0 ? 60 : -60, rate: GAUSS / a ** 1.5 / DEG - nJ, peri: node + peri });
      }
    }
  }

  private jupiterLongitude(days: number): number {
    const j = elementsAt(this.jupiter, days);
    return (j.node + j.peri + j.M) / DEG;
  }

  /**
   * Mean anomalies (radians, −π … π) at a time. Trojans: on an undisturbed orbit each would drift away from L4 or L5 within
   * decades; Jupiter makes them swing around the point instead. A plain harmonic swing that starts with the place and
   * the speed of the epoch (so near today it is the orbit itself).
   */
  anomalies(days: number, out: Float32Array = new Float32Array(this.count)): Float32Array {
    const dt = days - this.epoch;
    for (let k = 0; k < this.trojansFrom; k++) out[k] = wrapRad(this.M0[k] + this.n[k] * dt);
    const J = this.jupiterLongitude(days), w = (2 * Math.PI) / SWING, c = Math.cos(w * dt), s = Math.sin(w * dt) / w;
    this.swing.forEach((t, k) => {
      out[this.trojansFrom + k] = wrapRad((J + t.center + (t.ahead - t.center) * c + t.rate * s - t.peri) * DEG);
    });
    return out;
  }

  /** Where one of them is (km, heliocentric); the view does the same on the graphics card. */
  place(k: number, days: number): V3 {
    const M = this.anomalies(days)[k], e = this.e[k];
    let E = M;
    for (let j = 0; j < 8; j++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    return pointOnEllipse({ a: 1, b: 1, e, P: this.P[k], Q: this.Q[k], E }, E);
  }
}

const wrap = (deg: number) => ((deg % 360) + 540) % 360 - 180;
const wrapRad = (r: number) => r - 2 * Math.PI * Math.round(r / (2 * Math.PI));
