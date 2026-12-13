// Everything the camera can fly to: a body of the solar system, a star, or an exoplanet.
import { exoPosition, planetRadius, semiMajorAxisAu, starPosKm, SUN_RADIUS_KM } from './astro/exo';
import { activity } from './astro/comets';
import type { Flyby } from './astro/spacecraft';
import { AU_KM, type V3, length, sub } from './astro/math';
import type { Body, SolarSystem } from './astro/system';
import type { ExoplanetData, StarData } from './data/types';
import { lang } from './i18n';

export type Target =
  | { type: 'body'; body: Body }
  | { type: 'star'; star: StarData }
  | { type: 'exo'; star: StarData; planet: ExoplanetData };

export function targetKey(t: Target): string {
  if (t.type === 'body') return 'body=' + t.body.id;
  if (t.type === 'star') return 'star=' + t.star.name;
  return 'planet=' + t.planet.name;
}

export function bodyName(b: Body | { name: string; nameDe?: string }): string {
  return lang === 'de' && b.nameDe ? b.nameDe : b.name;
}

export function targetName(t: Target): string {
  if (t.type === 'body') return bodyName(t.body);
  if (t.type === 'star') return t.star.name;
  return t.planet.name;
}

/** The pass of a planet a probe is in at this time (within half a day of the closest point). */
export const flybyNow = (b: Body, days: number): Flyby | null =>
  b.craft?.flybys?.find(f => f.path && days >= f.path.from && days <= f.path.to) ?? null;

export function targetPosition(t: Target, system: SolarSystem, days: number): V3 {
  if (t.type === 'body') return system.pos[t.body.index];
  if (t.type === 'star') return starPosKm(t.star);
  return exoPosition(t.planet, t.star, days);
}

/** Radius in km (for the closest the camera may come); small default when unknown. */
export function targetRadius(t: Target): number {
  if (t.type === 'body' && t.body.comet?.nucleus) return 2.7; // not a ball: its farthest point
  if (t.type === 'body') return t.body.radiusEq ?? t.body.radius ?? 1;
  if (t.type === 'star') return (t.star.radius ?? 1) * SUN_RADIUS_KM;
  return planetRadius(t.planet)?.km ?? 6000;
}

/** A good camera distance on arrival: the whole body, or a star's whole planetary system. */
export function arrivalDistance(t: Target, system: SolarSystem, days: number): number {
  if (t.type === 'star') {
    const widest = Math.max(0, ...(t.star.planets ?? []).map(p => semiMajorAxisAu(p, t.star) ?? 0));
    return widest > 0 ? widest * AU_KM * 3 : 3 * AU_KM;
  }
  if (t.type === 'body' && t.body.kind === 'star') return 40 * AU_KM;
  // Spacecraft: near the Earth the Earth in view; far out a wide look around.
  if (t.type === 'body' && t.body.lagrange) {
    // Far enough to see the point with its planet (L3–L5 are far from it: the lines between all five).
    const d = length(sub(system.pos[t.body.index], system.pos[system.get(t.body.lagrange.of)!.index]));
    return d * (t.body.lagrange.point <= 2 ? 3 : 3.4);
  }
  // At a small body: its path there (tens of km) in view.
  if (t.type === 'body' && t.body.craft?.near?.at(days)) return Math.max(5, length(system.rel[t.body.index]) * 4);
  // A comet with a tail: the tail in view; one far out: its place among the planets' orbits.
  if (t.type === 'body' && t.body.comet) {
    const r = length(system.pos[t.body.index]);
    return activity(t.body.comet, r) > 0.05 ? 1.8e8 : r * 1.6;
  }
  // Passing a planet: both in view.
  const fly = t.type === 'body' ? flybyNow(t.body, days) : null;
  if (fly) return Math.max(length(fly.path!.at(days)!) * 5, (system.get(fly.body!)!.radius ?? 0) * 6);
  // Around the Sun: far enough back to see the path with the planets' orbits. At Sun–Earth L1 or L2: with the Earth.
  const path = t.type === 'body' ? t.body.craft?.path : undefined;
  if (t.type === 'body' && path && system.known(t.body)) {
    return t.body.craft!.centre === 'earth' ? 4.5e6 : Math.max(3 * AU_KM, length(system.pos[t.body.index]) * 1.6);
  }
  if (t.type === 'body' && t.body.kind === 'spacecraft') return t.body.parent === 'earth' ? 3.6 * Math.cbrt(398600 * ((t.body.craft!.periodMin ?? 90) * 60 / (2 * Math.PI)) ** 2) /* from the period the size of the orbit: all of it in view */ : t.body.parent === 'mars' ? 40 : t.body.craft!.apollo ? 0.9 : 2e7;
  return targetRadius(t) * 4;
}
