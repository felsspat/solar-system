// Rovers on Mars as bodies: a fixed place (planetocentric latitude, east longitude) on the turning Mars ellipsoid,
// known from the landing on (they stay where they stopped). The places where Apollo landed on the Moon work the same way.
import type { BodyData, WikiLink } from '../data/types';
import { type V3, add, scale } from './math';
import type { Body, SolarSystem } from './system';
import { daysFromDate } from './time';

export interface RoverData {
  id: string;
  name: string;
  kind: 'rover' | 'helicopter';
  landed: string;
  ended: string | null;
  commons: string;
  lat: number;
  lon: number;
  source: 'nasa' | 'mer' | 'wikidata';
  /** NASA's latest place: mission day, its Earth date, distance driven (helicopter: flown) and flights. */
  sol?: number;
  date?: string;
  distKm?: number;
  flights?: number;
  /** Path as lon, lat pairs (degrees). */
  track?: number[];
  wiki?: WikiLink;
}

export interface RoversFile {
  fetched: string;
  rovers: RoverData[];
}

/** Point on a body's ellipsoid at planetocentric latitude and east longitude (degrees), in its body axes, km. */
export function surfacePoint(body: Pick<Body, 'radius' | 'radiusEq' | 'radiusPolar'>, lat: number, lon: number, lift = 0): V3 {
  const a = body.radiusEq ?? body.radius ?? 1, b = body.radiusPolar ?? a;
  const la = (lat * Math.PI) / 180, lo = (lon * Math.PI) / 180;
  const r = (a * b) / Math.hypot(b * Math.cos(la), a * Math.sin(la)) + lift;
  return [r * Math.cos(la) * Math.cos(lo), r * Math.cos(la) * Math.sin(lo), r * Math.sin(la)];
}

/** A place where Apollo landed (src/data/apollo.json). */
export interface ApolloSite {
  id: string;
  mission: string;
  lat: number;
  lon: number;
  /** Touchdown and start back, ISO. */
  landed: string;
  left: string;
  /** The two on the ground, then the one who stayed in orbit. */
  crew: string[];
  walks: number;
  minutes: number;
  /** Samples. */
  kg: number;
  /** Distance driven. */
  km?: number;
  /** What else stands there. */
  things: { lat: number; lon: number; de: string; en: string }[];
  wiki: WikiLink;
  where: { de: string; en: string };
}

/** Stands on the ground of a planet or moon and turns with it. */
export const onGround = (b: Pick<Body, 'craft'>) => !!(b.craft?.rover || b.craft?.apollo);

/** A fixed place on a body's ground from a time on, relative to its centre. */
const standing = (id: string, lat: number, lon: number, from: number) => (days: number, system: SolarSystem): V3 | null => {
  if (days < from) return null;
  const body = system.get(id)!, f = system.frame(body), p = surfacePoint(body, lat, lon);
  return add(add(scale(f.x, p[0]), scale(f.y, p[1])), scale(f.z, p[2]));
};

export const apolloBodies = (sites: ApolloSite[]): BodyData[] => sites.map(s => ({
  id: s.id, name: `Apollo ${s.mission} (landing site)`, nameDe: `Apollo ${s.mission} (Landeplatz)`, kind: 'spacecraft', parent: 'moon', radius: null, wiki: s.wiki,
  craft: { kind: 'apollo', apollo: s },
  track: standing('moon', s.lat, s.lon, daysFromDate(Date.parse(s.landed))),
}));

export function roverBodies(file: RoversFile): BodyData[] {
  return file.rovers.map(r => ({
    id: r.id, name: r.name, kind: 'spacecraft', parent: 'mars', radius: null, wiki: r.wiki,
    craft: { kind: r.kind, rover: r },
    track: standing('mars', r.lat, r.lon, daysFromDate(Date.parse(r.landed + 'T00:00:00Z'))),
  }));
}
