// The solar system at a given time: positions (heliocentric, ecliptic J2000, km) and orientations of every body.
import type { BodyData, Pole } from '../data/types';
import { DEG, type V3, add, cross, dot, eclipticFromEquatorial, equatorialDirection, normalize, rotate, scale, sub } from './math';
import { THEORY_DAYS, moonPosition, moonWobble, osculating } from './moon';
import { type Ellipse, elementsAt, ellipse, orbitNormal, pointOnEllipse, referencePlane } from './orbit';

export interface Body extends BodyData {
  index: number;
  parentBody: Body | null;
  children: Body[];
  /** Depth in the tree: Sun 0, planets 1, moons 2. */
  depth: number;
}

/** Orientation of a body: x to its prime meridian, z to its north pole (ecliptic coordinates). */
export interface Frame {
  x: V3;
  y: V3;
  z: V3;
}

/** Orientation from the IAU's pole and prime meridian; wobble: periodic terms added to them (degrees). */
export function poleFrame(pole: Pole, d: number, wobble = { ra: 0, dec: 0, w: 0 }): Frame {
  const T = d / 36525;
  const ra = pole.ra + (pole.dra ?? 0) * T + wobble.ra;
  const p = equatorialDirection(ra, pole.dec + (pole.ddec ?? 0) * T + wobble.dec);
  // IAU: W counts from the equator's node on the ICRF equator, at right ascension α0 + 90° (also when the drifting
  // pole passes beyond 90° declination, where a cross product would flip it).
  const node: V3 = [-Math.sin(ra * DEG), Math.cos(ra * DEG), 0];
  const z = eclipticFromEquatorial(p);
  const x = eclipticFromEquatorial(rotate(node, p, (pole.w0 + pole.wd * d + (pole.w2 ?? 0) * d * d + wobble.w) * DEG));
  return { x, y: cross(z, x), z };
}

export class SolarSystem {
  readonly bodies: Body[];
  readonly byId = new Map<string, Body>();
  days = NaN;
  /** Heliocentric positions, km. */
  readonly pos: V3[];
  /** Position relative to the parent (or to the barycentre for barycentric orbits), km. */
  readonly rel: V3[];
  readonly ellipses: (Ellipse | null)[];

  constructor(data: BodyData[]) {
    const bodies = data.map((d, index) => ({ ...d, index, parentBody: null, children: [], depth: 0 }) as Body);
    for (const b of bodies) this.byId.set(b.id, b);
    for (const b of bodies) {
      if (!b.parent) continue;
      const p = this.byId.get(b.parent);
      if (!p) throw new Error(`unknown parent ${b.parent} of ${b.id}`);
      b.parentBody = p;
      p.children.push(b);
    }
    // Parents before children, so one pass computes absolute positions.
    const ordered: Body[] = [];
    const visit = (b: Body, depth: number) => {
      b.depth = depth;
      ordered.push(b);
      for (const c of b.children) visit(c, depth + 1);
    };
    for (const b of bodies) if (!b.parentBody) visit(b, 0);
    ordered.forEach((b, k) => (b.index = k));
    this.bodies = ordered;
    this.pos = ordered.map(() => [0, 0, 0]);
    this.rel = ordered.map(() => [0, 0, 0]);
    this.ellipses = ordered.map(() => null);
  }

  get(id: string) {
    return this.byId.get(id);
  }

  /** Adds bodies later (spacecraft are loaded after the start). Their parents must exist; other indices stay. */
  add(data: BodyData[]) {
    for (const d of data) {
      const parentBody = d.parent ? this.byId.get(d.parent) : null;
      if (d.parent && !parentBody) throw new Error(`unknown parent ${d.parent} of ${d.id}`);
      const b = { ...d, index: this.bodies.length, parentBody: parentBody ?? null, children: [], depth: parentBody ? parentBody.depth + 1 : 0 } as Body;
      this.bodies.push(b);
      this.byId.set(b.id, b);
      parentBody?.children.push(b);
      this.pos.push([NaN, NaN, NaN]); // unknown until the next update
      this.rel.push([NaN, NaN, NaN]);
      this.ellipses.push(null);
    }
    this.days = NaN;
  }

  /** False while a body's position is unknown (a spacecraft outside its data). */
  known(b: Body): boolean {
    return Number.isFinite(this.pos[b.index][0]);
  }

  update(days: number) {
    if (days === this.days) return;
    this.days = days;
    for (const b of this.bodies) {
      if (b.track) {
        this.rel[b.index] = b.track(days, this) ?? [NaN, NaN, NaN];
        continue;
      }
      if (!b.orbit) continue;
      if (b.id === 'moon' && Math.abs(days) < THEORY_DAYS) {
        // Our Moon has a theory of its own: the Sun pulls it up to 5° away from any fixed ellipse.
        this.rel[b.index] = moonPosition(days);
        this.ellipses[b.index] = osculating(moonPosition, days, b.parentBody!.gm! + b.gm!);
        continue;
      }
      const parentPole = b.parentBody?.pole;
      const el = ellipse(elementsAt(b.orbit, days), referencePlane(b.orbit, parentPole));
      this.ellipses[b.index] = el;
      this.rel[b.index] = pointOnEllipse(el, el.E);
    }
    for (const b of this.bodies) {
      if (!b.parentBody) {
        this.pos[b.index] = [0, 0, 0];
        continue;
      }
      const base = this.pos[b.parentBody.index];
      this.pos[b.index] = add(base, this.place(b));
    }
  }

  /** A body relative to its parent, from this.rel (also while the update is still under way). */
  place(b: Body): V3 {
    const p = this.rel[b.index];
    // The tables give the barycentre of planet and moons: the planet sits opposite its moons' mass-weighted offset.
    if (!b.orbit?.barycentric || !b.gm) return p;
    let total = b.gm;
    let offset: V3 = [0, 0, 0];
    for (const c of b.children) {
      if (!c.gm) continue;
      total += c.gm;
      offset = add(offset, scale(this.rel[c.index], c.gm));
    }
    return sub(p, scale(offset, 1 / total));
  }

  /** A place on the ground (latitude, east longitude) from the body's middle, km. */
  ground(b: Body, lat: number, lon: number): V3 {
    const { x, y, z } = this.frame(b), [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180], r = b.radius ?? 1;
    return add(add(scale(x, r * Math.cos(a) * Math.cos(o)), scale(y, r * Math.cos(a) * Math.sin(o))), scale(z, r * Math.sin(a)));
  }

  /** Orientation at the current time. */
  frame(b: Body): Frame {
    const d = this.days;
    if (b.pole) return poleFrame(b.pole, d, b.id === 'moon' ? moonWobble(d) : undefined);
    if (b.comet?.nucleus) return b.comet.nucleus.frame(d);
    const el = this.ellipses[b.index];
    if (b.locked && el) {
      const z = orbitNormal(el);
      const toParent = scale(this.rel[b.index], -1);
      const x = normalize(sub(toParent, scale(z, dot(toParent, z))));
      return { x, y: cross(z, x), z };
    }
    const z: V3 = [0, 0, 1];
    const angle = b.rotationHours ? (2 * Math.PI * d * 24) / b.rotationHours : 0;
    const x: V3 = [Math.cos(angle), Math.sin(angle), 0];
    return { x, y: cross(z, x), z };
  }

  /** Root of the body's tree below the Sun: the planet for a moon, the body itself for a planet. */
  system(b: Body): Body {
    let s = b;
    while (s.parentBody && s.parentBody.parentBody) s = s.parentBody;
    return s;
  }
}
