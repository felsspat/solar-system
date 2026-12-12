import { Quaternion, Matrix4, Vector3 } from 'three';
import type { V3 } from '../astro/math';
import type { Frame } from '../astro/system';

/** Ecliptic (x, y, z north) → three.js (x, y up, z): ecliptic north is "up" on screen. */
export function toThree(v: V3, out = new Vector3()): Vector3 {
  return out.set(v[0], v[2], -v[1]);
}

/** Position relative to the render origin (the camera's focus), computed in f64 before it becomes f32. */
export function relative(p: V3, origin: V3, out = new Vector3()): Vector3 {
  return out.set(p[0] - origin[0], p[2] - origin[2], -(p[1] - origin[1]));
}

const m = new Matrix4();
const a = new Vector3(), b = new Vector3(), c = new Vector3();
/**
 * Rotation of a sphere mesh for a body frame. three's SphereGeometry has its poles on local +y and longitude 0 of an
 * equirectangular map (the map's centre) on local +x, east towards −z. So: local x → prime meridian, local y → north
 * pole, local z → −(90° east).
 */
export function frameQuaternion(f: Frame, out = new Quaternion()): Quaternion {
  toThree(f.x, a);
  toThree(f.z, b);
  toThree(f.y, c).negate();
  m.makeBasis(a, b, c);
  return out.setFromRotationMatrix(m);
}
