// Rovers on Mars as bodies: a fixed place (planetocentric latitude, east longitude) on the turning Mars ellipsoid,
// known from the landing on (they stay where they stopped).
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

export function roverBodies(file: RoversFile): BodyData[] {
  return file.rovers.map(r => {
    const from = daysFromDate(Date.parse(r.landed + 'T00:00:00Z'));
    return {
      id: r.id, name: r.name, kind: 'spacecraft', parent: 'mars', radius: null, wiki: r.wiki,
      craft: { kind: r.kind, rover: r },
      track: (days: number, system: SolarSystem) => {
        if (days < from) return null;
        const mars = system.get('mars')!;
        const f = system.frame(mars);
        const p = surfacePoint(mars, r.lat, r.lon);
        return add(add(scale(f.x, p[0]), scale(f.y, p[1])), scale(f.z, p[2]));
      },
    } satisfies BodyData;
  });
}
