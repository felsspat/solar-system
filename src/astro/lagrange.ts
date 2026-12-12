// Lagrange points as bodies: five for every pair of known masses (Sun and planet, planet and moon …). Where the pull of
// both and the turning together balance, something can keep its place relative to both. Computed from the smaller one's
// (its system's barycentre's) orbit at the time, in the circular restricted three-body problem: L1–L3 on the line through both (exact roots), L4/L5
// 60° ahead/behind on the orbit. The orbits are slightly elliptic, so the real points shift by about that much (~2 %).
import type { BodyData } from '../data/types';
import { type V3, add, cross, dot, scale } from './math';
import { orbitNormal } from './orbit';
import type { Body, SolarSystem } from './system';

export interface LagrangeInfo {
  /** The smaller body of the pair; the other one is what it orbits. */
  of: string;
  point: 1 | 2 | 3 | 4 | 5;
}

/** Turns v by angle a (radians) about the unit axis n (Rodrigues). */
function turn(v: V3, n: V3, a: number): V3 {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(scale(v, c), scale(cross(n, v), s)), scale(n, dot(n, v) * (1 - c)));
}

/** L4 and L5 are stable only while the smaller body has less than about 1/26 of the total mass (not so for Charon). */
export const MU_STABLE = (1 - Math.sqrt(23 / 27)) / 2;

/** Share of the smaller body (with its moons) in the mass of the pair. */
export function massShare(b: Body): number {
  const m = (b.gm ?? 0) + b.children.reduce((s, c) => s + (c.gm ?? 0), 0);
  return m / (m + b.parentBody!.gm!);
}

/** Position of a Lagrange point relative to the larger body, km. */
export function lagrangePoint(system: SolarSystem, info: LagrangeInfo): V3 | null {
  const planet = system.get(info.of)!;
  // The orbit in the tables is that of the planet's barycentre (Earth + Moon; Jupiter + moons): the pair's partner.
  const r = system.rel[planet.index];
  const el = system.ellipses[planet.index];
  if (!el || !Number.isFinite(r[0])) return null;
  const mu = massShare(planet);
  if (info.point >= 4) return turn(r, orbitNormal(el), ((info.point === 4 ? 60 : -60) * Math.PI) / 180);
  const hill = Math.cbrt(mu / 3);
  const start = info.point === 1 ? 1 - hill : info.point === 2 ? 1 + hill : -(1 + (5 * mu) / 12);
  // The masses do not change, so neither does the root.
  const key = info.of + info.point;
  let k = roots.get(key);
  if (k === undefined) roots.set(key, (k = collinear(mu, start)));
  return scale(r, k);
}

const roots = new Map<string, number>();

/**
 * L1–L3 exactly: the root of the force balance on the Sun–planet line in the turning frame (units of the Sun–planet
 * distance, measured from the Sun), found by Newton's method from the textbook estimate.
 */
export function collinear(mu: number, start: number): number {
  // x from the barycentre: Sun at −μ, planet at 1 − μ.
  const f = (x: number) => x - ((1 - mu) * (x + mu)) / Math.abs(x + mu) ** 3 - (mu * (x - 1 + mu)) / Math.abs(x - 1 + mu) ** 3;
  let x = start - mu;
  for (let k = 0; k < 50; k++) {
    const h = 1e-9, d = (f(x + h) - f(x - h)) / (2 * h);
    const step = f(x) / d;
    x -= step;
    if (Math.abs(step) < 1e-15) break;
  }
  return x + mu;
}

/** The eight planets with the Sun, and the Earth with the Moon: listed on the left; the others appear with their body. */
export const isMainPair = (b: { kind: string; id: string }) => b.kind === 'planet' || b.id === 'moon';

/** Spacecraft and moons in our data that stay at a Lagrange point. */
export const AT_LAGRANGE: Record<string, string> = {
  'sc-170': 'earth-l2', 'sc-680': 'earth-l2', 'sc-211': 'earth-l2',
  'sc-21': 'earth-l1', 'sc-92': 'earth-l1', 'sc-8': 'earth-l1', 'sc-78': 'earth-l1', 'sc-156': 'earth-l1', 'sc-43': 'earth-l1', 'sc-231': 'earth-l1',
  hektor: 'jupiter-l4',
  telesto: 'tethys-l4', calypso: 'tethys-l5', helene: 'dione-l4', polydeuces: 'dione-l5',
};

/** The points of every body whose mass, orbit and parent's mass are known. */
export function lagrangeBodies(bodies: BodyData[]): BodyData[] {
  const byId = new Map(bodies.map(b => [b.id, b]));
  const out: BodyData[] = [];
  for (const b of bodies) {
    const parent = b.parent ? byId.get(b.parent) : undefined;
    if (!b.gm || !b.orbit || !parent?.gm) continue;
    for (const point of [1, 2, 3, 4, 5] as const) {
      const info: LagrangeInfo = { of: b.id, point };
      out.push({
        id: `${b.id}-l${point}`, name: `${parent.name}–${b.name} L${point}`, nameDe: `${parent.nameDe ?? parent.name}–${b.nameDe ?? b.name} L${point}`,
        kind: 'lagrange', parent: parent.id, radius: null, lagrange: info, wiki: { en: 'Lagrange point', de: 'Lagrange-Punkte' },
        track: (_days: number, system: SolarSystem) => lagrangePoint(system, info),
      });
    }
  }
  return out;
}
