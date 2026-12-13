// What happens when: perihelia of comets, probes passing planets, planets meeting in the sky. All computed from the data
// of the viewer itself, so the list always fits what the view shows.
import type { BodyData } from '../data/types';
import { type V3, sub } from './math';
import { SHOWERS, dayOfLongitude } from './meteors';
import { ellipse, elementsAt, pointOnEllipse, referencePlane } from './orbit';
import { type Place, altAz, observer, separation } from './sky';
import type { SolarSystem } from './system';
import { daysFromDate } from './time';

export type EventType = 'shower' | 'solar' | 'lunar' | 'perihelion' | 'flyby' | 'arrival' | 'conjunction' | 'opposition' | 'elongation';
export type EventKind = 'meteor' | 'comet' | 'probe' | 'sky' | 'eclipse';

export interface SkyEvent {
  /** Also the address: ?event=<key>. */
  key: string;
  kind: EventKind;
  type: EventType;
  /** Days since J2000. */
  days: number;
  /** Our ids: the comet; the probe and the planet; the planets. */
  bodies: string[];
  /** An asteroid passed that is not among our bodies. */
  name?: string;
  /** Meteors (src/astro/meteors.ts). */
  shower?: string;
  /** Distance from the Sun (perihelion) or from the centre of what is passed, km. */
  km?: number;
  /** Between two planets, or from the Sun. */
  degrees?: number;
  /** Venus: seen in the evening (east of the Sun) or in the morning. */
  evening?: boolean;
  /** Eclipses (src/astro/eclipses.ts): how deep at most, as a share of the Sun's or Moon's diameter. */
  eclipse?: 'total' | 'annular' | 'partial';
  magnitude?: number;
  /** Where on Earth an eclipse of the Sun is largest, degrees. */
  lat?: number;
  lon?: number;
}

const event = (e: Omit<SkyEvent, 'key'>): SkyEvent => ({ ...e, key: [e.type, ...e.bodies, ...(e.name ? [e.name.toLowerCase()] : []), ...(e.shower ? [e.shower] : []), Math.round(e.days)].join('-') });

/** Every time a comet is closest to the Sun within the years of the data. */
export function cometEvents(bodies: BodyData[]): SkyEvent[] {
  const out: SkyEvent[] = [];
  const from = daysFromDate(Date.UTC(1980, 0, 1)), to = daysFromDate(Date.UTC(2071, 0, 1));
  for (const b of bodies) {
    if (!b.comet) continue;
    let last = -Infinity;
    for (let d = from; d < to; d += 100) {
      const tp = nearest(b.comet.conicAt(d), d);
      if (Math.abs(tp - d) > 120 || tp - last < 200 || tp < from || tp > to) continue;
      const c = b.comet.conicAt(tp);
      last = nearest(c, tp);
      out.push(event({ kind: 'comet', type: 'perihelion', days: last, bodies: [b.id], km: c.q }));
    }
  }
  return out;
}

/** The perihelion nearest to a day (closed orbits: any round). */
function nearest(c: { q: number; e: number; tp: number }, days: number): number {
  if (c.e >= 1) return c.tp;
  const period = 365.256898 * (c.q / (1 - c.e) / 149597870.7) ** 1.5;
  return c.tp + period * Math.round((days - c.tp) / period);
}

/** Passes and arrivals of the probes (found by scripts/build-satellites.mjs). */
export function probeEvents(bodies: BodyData[]): SkyEvent[] {
  return bodies.flatMap(b => (b.craft?.flybys ?? []).filter(f => !f.orbit || f.arrival).map(f =>
    event({ kind: 'probe', type: f.arrival ? 'arrival' : 'flyby', days: f.days, bodies: f.body ? [b.id, f.body] : [b.id], name: f.name, km: f.km })));
}

const EYE = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'];
/** Meetings closer than this count; the pair must be this far from the Sun to be seen. */
const CLOSE = 1.2, CLEAR = 15;

/** The peaks of the meteor showers, every year. */
export function showerEvents(bodies: BodyData[], from: number, to: number): SkyEvent[] {
  const o = bodies.find(b => b.id === 'earth')!.orbit!, out: SkyEvent[] = [];
  const earthAt = (d: number) => {
    const el = ellipse(elementsAt(o, d), referencePlane(o, undefined));
    return pointOnEllipse(el, el.E);
  };
  for (const s of SHOWERS) for (let d = dayOfLongitude(earthAt, s.peak, from); d < to; d = dayOfLongitude(earthAt, s.peak, d + 365.25)) {
    if (d >= from) out.push(event({ kind: 'meteor', type: 'shower', days: d, bodies: [], shower: s.code }));
  }
  return out;
}

/** Planets as seen from the Earth: close meetings, oppositions, and Venus at its farthest from the Sun. */
export function planetEvents(bodies: BodyData[], from: number, to: number): SkyEvent[] {
  const orbits = new Map(bodies.filter(b => b.orbit).map(b => [b.id, b.orbit!]));
  const place = (id: string, d: number): V3 => {
    const o = orbits.get(id)!, el = ellipse(elementsAt(o, d), referencePlane(o, undefined));
    return pointOnEllipse(el, el.E);
  };
  const seen = (id: string, d: number): V3 => (id === 'sun' ? sub([0, 0, 0], place('earth', d)) : sub(place(id, d), place('earth', d)));
  const gap = (a: string, b: string, d: number) => separation(seen(a, d), seen(b, d));
  const days: number[] = [];
  for (let d = from; d <= to; d++) days.push(d);
  const table = new Map(['sun', ...EYE].map(id => [id, days.map(d => seen(id, d))]));
  const out: SkyEvent[] = [];
  /** Smallest values of a function known on every day, refined in between. */
  const minima = (a: string, b: string, sign: number, found: (d: number, value: number) => void) => {
    const A = table.get(a)!, B = table.get(b)!;
    const v = days.map((_, k) => sign * separation(A[k], B[k]));
    for (let k = 1; k < v.length - 1; k++) {
      if (v[k] > v[k - 1] || v[k] >= v[k + 1]) continue;
      let lo = days[k - 1], hi = days[k + 1];
      while (hi - lo > 0.002) {
        const x = lo + (hi - lo) / 3, y = hi - (hi - lo) / 3;
        if (sign * gap(a, b, x) < sign * gap(a, b, y)) hi = y;
        else lo = x;
      }
      found((lo + hi) / 2, gap(a, b, (lo + hi) / 2));
    }
  };
  EYE.forEach((a, i) => {
    for (const b of EYE.slice(i + 1)) {
      minima(a, b, 1, (d, degrees) => {
        if (degrees < CLOSE && gap(a, 'sun', d) > CLEAR) out.push(event({ kind: 'sky', type: 'conjunction', days: d, bodies: [a, b], degrees }));
      });
    }
  });
  for (const id of ['mars', 'jupiter', 'saturn']) {
    minima(id, 'sun', -1, (d, degrees) => {
      if (degrees > 150) out.push(event({ kind: 'sky', type: 'opposition', days: d, bodies: [id] }));
    });
  }
  minima('venus', 'sun', -1, (d, degrees) => {
    const v = seen('venus', d), s = seen('sun', d);
    if (degrees > 40) out.push(event({ kind: 'sky', type: 'elongation', days: d, bodies: ['venus'], degrees, evening: s[0] * v[1] - s[1] * v[0] > 0 }));
  });
  return out;
}

/**
 * When, within half a day of an event, its planets stand highest in a dark enough sky at a place; null when they are not
 * up in the dark there. Moves the system's time.
 */
export function bestView(system: SolarSystem, place: Place, days: number, ids: string[]): { days: number; alt: number; az: number } | null {
  let best: { days: number; alt: number; az: number } | null = null;
  for (let k = -72; k <= 72; k++) {
    const d = days + k / 144;
    system.update(d);
    const o = observer(system, place);
    const look = (id: string) => altAz(o, sub(system.pos[system.get(id)!.index], o.pos));
    if (look('sun').alt > -9) continue;
    const all = ids.map(look), low = all.reduce((a, b) => (b.alt < a.alt ? b : a));
    if (low.alt > (best?.alt ?? 4)) best = { days: d, ...low };
  }
  return best;
}

export const heightKm = (b: BodyData, km: number) => km - (b.radiusEq ?? b.radius ?? 0);
