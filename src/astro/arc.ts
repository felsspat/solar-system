// Flights near a planet, e.g. from one rover on Mars to another: along an arc around it, never through it. All points relative
// to the planet's centre, km.
import { type V3, add, cross, dot, length, normalize, rotate, scale, sub } from './math';

const mix = (a: number, b: number, e: number) => a + (b - a) * e;

/** Direction between two directions, e from 0 to 1, along the great circle. */
export function between(a: V3, b: V3, e: number): V3 {
  const u = normalize(a), v = normalize(b);
  let axis = cross(u, v);
  if (length(axis) < 1e-9) {
    if (dot(u, v) > 0) return u;
    axis = cross(u, Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]); // opposite sides: any way round
  }
  return rotate(u, normalize(axis), Math.atan2(length(cross(u, v)), dot(u, v)) * e);
}

/** Where a flight starts or ends: the point looked at, the camera, and the height of the ground there (distance from the centre). */
export interface ArcEnd { look: V3; camera: V3; ground: number }

const LOWEST = 0.3; // km above the ground

/** Point looked at and camera at e (0 … 1). hump: how much higher than the ends the camera rises on the way (natural log). */
export function arc(from: ArcEnd, to: ArcEnd, e: number, hump: number): { look: V3; camera: V3 } {
  const r0 = length(from.look), r1 = length(to.look);
  // The centre itself has no direction: then straight out to the other end, or straight in.
  const look = scale(between(r0 > 1 ? from.look : to.look, r1 > 1 ? to.look : from.look, e), mix(r0, r1, e));
  const height = (x: ArcEnd) => Math.log(Math.max(LOWEST, length(x.camera) - x.ground));
  const h = Math.exp(mix(height(from), height(to), e) + hump * Math.sin(Math.PI * e));
  return { look, camera: scale(between(from.camera, to.camera, e), mix(from.ground, to.ground, e) + h) };
}

/** Moves a camera that would be inside a sphere straight out to just above it; returns the shift. */
export function pushOut(camera: V3, ground: number): V3 {
  const r = length(camera), lack = ground + LOWEST - r;
  return lack > 0 && r > 0 ? scale(camera, lack / r) : [0, 0, 0];
}

/**
 * Yaw (angle around the ecliptic's north) to look at a body from, so that its day side is seen: the one given if the Sun lights
 * enough of what is seen, else turned towards the Sun on the same side. sun: direction from the body to the Sun.
 */
export function litYaw(yaw: number, sun: V3): number {
  const towards = Math.atan2(sun[1], sun[0]), off = Math.atan2(Math.sin(yaw - towards), Math.cos(yaw - towards));
  return Math.abs(off) <= 1.3 ? yaw : towards + (off < 0 ? -0.85 : 0.85);
}

/** Angle between two points as seen from the centre, radians (0 if one of them is the centre). */
export const apart = (a: V3, b: V3) => (length(a) < 1 || length(b) < 1 ? 0 : 2 * Math.asin(Math.min(1, length(sub(normalize(a), normalize(b))) / 2)));

/** A direction that turns along with a body: given in its axes before, returned in its axes now. */
export function carried(v: V3, before: { x: V3; y: V3; z: V3 }, now: { x: V3; y: V3; z: V3 }): V3 {
  return add(add(scale(now.x, dot(v, before.x)), scale(now.y, dot(v, before.y))), scale(now.z, dot(v, before.z)));
}
