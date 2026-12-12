// Eclipses of the Sun and the Moon, found from the viewer's own Earth and Moon: every new and full moon is tried.
import type { BodyData } from '../data/types';
import type { SkyEvent } from './events';
import { DEG, type V3, add, cross, dot, length, normalize, scale, sub } from './math';
import { moonPosition } from './moon';
import { ellipse, elementsAt, pointOnEllipse, referencePlane } from './orbit';
import { type Cover, EARTH_KM, moonInShadow, sunBehindMoon } from './shadow';
import { type Place, altAz, observer } from './sky';
import { type SolarSystem, poleFrame } from './system';

const FLAT = 1 / 298.257223563;
/** Mean new moon near J2000 (days since J2000) and the time from one to the next (Meeus ch. 49). */
const NEW_MOON = 5.09766, LUNATION = 29.530588861;

/** Finds the lowest value of a function with one dip between a and b. */
function lowest(f: (d: number) => number, a: number, b: number): number {
  while (b - a > 1e-5) {
    const x = a + (b - a) / 3, y = b - (b - a) / 3;
    if (f(x) < f(y)) b = y;
    else a = x;
  }
  return (a + b) / 2;
}

/** All eclipses of the Sun, and those of the Moon that reach the dark part of the shadow (the others no one notices). */
export function eclipseEvents(bodies: BodyData[], from: number, to: number): SkyEvent[] {
  const earth = bodies.find(b => b.id === 'earth')!, moonBody = bodies.find(b => b.id === 'moon')!;
  const share = moonBody.gm! / (moonBody.gm! + earth.gm!);
  /** Sun and Moon from the Earth's centre. */
  const at = (d: number): { sun: V3; moon: V3 } => {
    const el = ellipse(elementsAt(earth.orbit!, d), referencePlane(earth.orbit!, undefined));
    const moon = moonPosition(d);
    return { moon, sun: sub(scale(moon, share), pointOnEllipse(el, el.E)) };
  };
  const out: SkyEvent[] = [];
  const first = Math.floor((from - NEW_MOON) / LUNATION), last = Math.ceil((to - NEW_MOON) / LUNATION);
  for (let k = first; k <= last; k += 0.5) {
    const mean = NEW_MOON + LUNATION * k;
    // Only near a node of its orbit the Moon comes close enough to the line Sun–Earth.
    const F = (93.272095 + 13.229350449 * mean) * DEG;
    if (Math.abs(Math.sin(F)) > 0.4) continue;
    const solar = Number.isInteger(k);
    /** Distance of the Earth's centre from the line Sun–Moon, or of the Moon from the shadow's axis. */
    const miss = (d: number) => {
      const { sun, moon } = at(d);
      return solar ? length(cross(moon, normalize(sub(moon, sun)))) : length(cross(moon, normalize(sun)));
    };
    const days = lowest(miss, mean - 0.8, mean + 0.8);
    if (days < from || days > to) continue;
    const { sun, moon } = at(days);
    if (solar) {
      const { lat, lon, pos } = underAxis(earth, days, sun, moon);
      const c = sunBehindMoon(sub(sun, pos), sub(moon, pos));
      if (c.kind !== 'none') out.push(event('solar', days, c.kind, c.magnitude, { lat, lon }));
    } else {
      const { umbra } = moonInShadow(sun, moon);
      if (umbra > 0) out.push(event('lunar', days, umbra >= 1 ? 'total' : 'partial', umbra));
    }
  }
  return out;
}

const event = (type: 'solar' | 'lunar', days: number, eclipse: 'total' | 'annular' | 'partial', magnitude: number, where?: { lat: number; lon: number }): SkyEvent =>
  ({ key: `${type}-${Math.round(days)}`, kind: 'eclipse', type, days, bodies: ['moon'], eclipse, magnitude, ...where });

/** Where the axis of the Moon's shadow meets the Earth (or the place nearest to it): degrees, and km from the centre. */
function underAxis(earth: BodyData, days: number, sun: V3, moon: V3): { lat: number; lon: number; pos: V3 } {
  const f = poleFrame(earth.pole!, days);
  // Turned into the Earth's frame and stretched along the axis the Earth is a ball of radius 1.
  const ball = (v: V3): V3 => [dot(v, f.x) / EARTH_KM, dot(v, f.y) / EARTH_KM, dot(v, f.z) / (EARTH_KM * (1 - FLAT))];
  const m = ball(moon), u = normalize(sub(m, ball(sun)));
  const along = dot(m, u), near = add(m, scale(u, -along)), miss = length(near);
  const p = miss < 1 ? add(near, scale(u, -Math.sqrt(1 - miss * miss))) : scale(near, 1 / miss);
  return {
    lat: Math.atan2(p[2], (1 - FLAT) * Math.hypot(p[0], p[1])) / DEG, lon: Math.atan2(p[1], p[0]) / DEG,
    pos: add(add(scale(f.x, p[0] * EARTH_KM), scale(f.y, p[1] * EARTH_KM)), scale(f.z, p[2] * EARTH_KM * (1 - FLAT))),
  };
}

export interface LocalView {
  days: number;
  alt: number;
  az: number;
  /** The Sun as covered then. */
  cover?: Cover;
}

/** The eclipse of the Sun at a place: when it is largest there with the Sun up; null when there is none. Moves the system's time. */
export function solarEclipseAt(system: SolarSystem, place: Place, days: number): LocalView | null {
  const moon = system.get('moon')!.index;
  const look = (d: number): LocalView => {
    system.update(d);
    const o = observer(system, place), sun = sub([0, 0, 0], o.pos);
    return { days: d, ...altAz(o, sun), cover: sunBehindMoon(sun, sub(system.pos[moon], o.pos)) };
  };
  let best: LocalView | null = null;
  // Within about 3 hours of the middle the shadow has passed every place; first in steps of 5 minutes, then finer.
  for (const step of [5, 0.5]) {
    const around: number = best ? best.days : days, span = best ? 10 : 210;
    for (let m = -span; m <= span; m += step) {
      const v = look(around + m / 1440);
      if (v.alt > 0 && v.cover!.magnitude > (best?.cover!.magnitude ?? 0)) best = v;
    }
  }
  return best;
}

/** The eclipse of the Moon at a place: the moment nearest to its middle with the Moon in the dark shadow and up. Moves the system's time. */
export function lunarEclipseAt(system: SolarSystem, place: Place, days: number): LocalView | null {
  const moon = system.get('moon')!.index, earth = system.get('earth')!.index;
  for (let m = 0; m <= 120; m += 5) {
    for (const d of m ? [days - m / 1440, days + m / 1440] : [days]) {
      system.update(d);
      const centre = system.pos[earth];
      if (moonInShadow(scale(centre, -1), sub(system.pos[moon], centre)).umbra <= 0) continue;
      const o = observer(system, place), v = altAz(o, sub(system.pos[moon], o.pos));
      if (v.alt > 3) return { days: d, ...v };
    }
  }
  return null;
}
