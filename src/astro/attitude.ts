// How spacecraft lie in space. Stations: along the way they fly, underside to the Earth, as they really do. Voyager: dish to the
// Earth, also Cassini and Juno (which spins); Webb: shield to the Sun; Hubble: cells to the Sun; Rosetta and OSIRIS-REx: cameras to what they circle; Orion: engine to the Sun, as it does while
// coasting; how those are turned around that axis is assumed.
import { type V3, cross, dot, length, normalize, scale, sub } from './math';
import { SUN_KM, cover, EARTH_KM } from './shadow';

/** Directions (ecliptic) of a model's own axes x, y, z (right-handed, as in three.js). */
export type Attitude = [V3, V3, V3];

/** z along a direction exactly, y as near as possible to another one. */
const along = (z: V3, near: V3): Attitude => {
  const w = normalize(z), x = normalize(cross(near, w));
  return [x, cross(w, x), w];
};

/** Station: x the way it flies (across the line to the Earth), y away from the Earth, z to the right. */
export function flying(rel: V3, velocity: V3): Attitude {
  const up = normalize(rel), forward = normalize(sub(velocity, scale(up, dot(velocity, up))));
  return [forward, up, cross(forward, up)];
}

/** Rosetta: cameras (−y) to what it looks at (up: away from that), its wings' length (z) at right angles to the Sun. */
export function facing(up: V3, toSun: V3): Attitude {
  const y = normalize(up), s = cross(y, normalize(toSun)), z = normalize(length(s) > 1e-3 ? s : cross(y, [0, 0, 1]));
  return [cross(y, z), y, z];
}

/** Solar wings of a station: turned around the truss (z) and around their length (x). sun: direction in the model's axes. */
export function wingAngles(sun: V3, cells: 'pY' | 'mY' | 'pZ'): { truss: number; length: number } {
  const across = Math.hypot(sun[0], sun[1]);
  // Around the truss: the wings' length at right angles to the Sun, their y towards it. Then around their length.
  const truss = Math.atan2(sun[1], sun[0]) - Math.PI / 2;
  // Cells in the model towards (Blender's axes) +Z = our y, +Y = our −z, −Y = our z.
  const at = cells === 'pZ' ? 0 : cells === 'pY' ? -Math.PI / 2 : Math.PI / 2;
  return { truss, length: Math.atan2(sun[2], across) - at };
}

const DISH = ['voyager', 'cassini', 'juno'];
/** Attitude of the models whose axis points somewhere. In the models' axes (three.js): Blender's +Z is y, −Y is z. */
export function pointing(model: 'hubble' | 'webb' | 'voyager' | 'cassini' | 'juno' | 'orion', toSun: V3, toEarth: V3): Attitude {
  const north: V3 = [0, 0, 1];
  // y away from the Sun (Webb's mirror, Hubble's opening, Orion's tip), or to the Earth (the probes' dishes).
  const y = normalize(DISH.includes(model) ? toEarth : scale(toSun, -1));
  const [a, b] = along(y, north);
  return [a, y, scale(b, -1)];
}

/** Share of sunlight that reaches a place near the Earth (rel: from its centre, toSun: from the Earth to the Sun), 0–1. */
export function sunlight(rel: V3, toSun: V3): number {
  const sun = sub(toSun, rel), r = length(rel);
  if (r <= EARTH_KM || dot(rel, toSun) > 0) return 1;
  const sep = Math.acos(Math.max(-1, Math.min(1, -dot(sun, rel) / (length(sun) * r))));
  return 1 - cover(Math.asin(SUN_KM / length(sun)), Math.asin(EARTH_KM / r), sep).area;
}
