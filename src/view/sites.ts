// Sharper pictures of the ground where the Mars rovers are (scripts/build-mars-sites.py) and where Apollo landed
// (scripts/build-moon-sites.py): patches on the turning sphere,
// each size inside the next coarser one, loaded only when you come close.
import { BufferAttribute, BufferGeometry, MathUtils, Mesh, MeshStandardMaterial, type PerspectiveCamera, Vector3, type WebGLRenderer } from 'three';
import { surfacePoint } from '../astro/rovers';
import type { Body } from '../astro/system';
import { loadTexture, TEXTURE_BASE } from './bodies';

export interface SiteView {
  file: string;
  /** Middle and half the width and height, degrees (planetocentric latitude, east longitude). */
  lon: number;
  lat: number;
  half: number;
  /** Half the width, where it is another number of degrees than half the height. */
  halfLon?: number;
  /** Metres per pixel. */
  metres: number;
  from?: 'ctx' | 'hirise';
}
export interface Site { id: string; views: SiteView[] }

/** Above the ellipsoid, km. The sphere's flat faces lie below it (up to 1.8 km), so the patches always cover them. */
const LIFT = 0.02;
export const TRACK_LIFT = 0.025;
/** Part of the half width over which a patch fades into what is below. */
const FADE = 0.2;
const GRID = 48;
/** How bright the pictures are at night, seen from near. */
const GLOW = 0.75;

/** A patch relative to its middle (km, the sphere's local axes: x prime meridian, y north, z = −90° east). */
export function patch(body: Pick<Body, 'radius' | 'radiusEq' | 'radiusPolar'>, v: SiteView) {
  const local = (lat: number, lon: number) => {
    const [x, y, z] = surfacePoint(body, lat, lon, LIFT);
    return new Vector3(x, z, -y);
  };
  const a = body.radiusEq ?? body.radius ?? 1, b = body.radiusPolar ?? a;
  const middle = local(v.lat, v.lon);
  const n = (GRID + 1) ** 2;
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), uv = new Float32Array(n * 2), color = new Float32Array(n * 4);
  const index: number[] = [];
  const up = new Vector3();
  for (let j = 0, k = 0; j <= GRID; j++) {
    for (let i = 0; i <= GRID; i++, k++) {
      const s = (2 * i) / GRID - 1, t = (2 * j) / GRID - 1; // −1 … 1, east and north
      const p = local(v.lat + t * v.half, v.lon + s * (v.halfLon ?? v.half));
      up.set(p.x / a / a, p.y / b / b, p.z / a / a).normalize().toArray(normal, k * 3);
      p.sub(middle).toArray(position, k * 3);
      uv.set([i / GRID, j / GRID], k * 2);
      const ease = (x: number) => { const e = Math.min(1, (1 - Math.abs(x)) / FADE); return e * e * (3 - 2 * e); };
      color.set([1, 1, 1, ease(s) * ease(t)], k * 4);
      if (i < GRID && j < GRID) index.push(k, k + 1, k + GRID + 2, k, k + GRID + 2, k + GRID + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('color', new BufferAttribute(color, 4));
  geometry.setIndex(index);
  return { geometry, middle };
}

export class SitePatch {
  readonly mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  private readonly width: number;
  private state: 'none' | 'loading' | 'shown' = 'none';
  private readonly place = new Vector3();
  private readonly up = new Vector3();
  private readonly sun = new Vector3();

  constructor(readonly body: Body, private view: SiteView, level: number, private renderer: WebGLRenderer) {
    const { geometry, middle } = patch(body, view);
    this.width = ((2 * view.half * Math.PI) / 180) * (body.radiusEq ?? body.radius ?? 1);
    this.mesh = new Mesh(geometry, new MeshStandardMaterial({ roughness: 1, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true, transparent: true, depthWrite: false }));
    this.mesh.position.copy(middle);
    this.mesh.renderOrder = -0.9 + level * 0.1; // finer ones on top, all below the driven paths
    this.mesh.visible = false;
  }

  /** Call after the planet has been placed. */
  update(camera: PerspectiveCamera, focalPx: number, planetVisible: boolean, sun: Vector3) {
    const planet = this.mesh.parent!;
    let px = 0;
    if (planetVisible) {
      planet.updateWorldMatrix(true, false);
      this.place.copy(this.mesh.position).applyMatrix4(planet.matrixWorld);
      const away = this.place.distanceTo(camera.position);
      px = (this.width / Math.max(0.1, away)) * focalPx;
      // At night there would be nothing to see, on the Moon for two weeks: near the ground the picture shines by itself.
      const up = this.up.copy(this.mesh.position).normalize().transformDirection(planet.matrixWorld);
      const high = up.dot(this.sun.copy(sun).sub(this.place).normalize());
      const near = 1 - MathUtils.smoothstep(Math.log(away), Math.log(40), Math.log(400));
      this.mesh.material.emissiveIntensity = GLOW * near * (1 - MathUtils.smoothstep(high, -0.05, 0.35));
    }
    if (this.state === 'none' && px > 120) {
      this.state = 'loading';
      const material = this.mesh.material;
      loadTexture(`${TEXTURE_BASE}${this.body.id}/${this.view.file}`, this.renderer, t => {
        material.map = material.emissiveMap = t;
        material.needsUpdate = true;
        this.state = 'shown';
      }, 2400);
    } else if (this.state === 'shown' && px < 40) {
      // Far away again: give the memory back (the browser still has the file).
      this.mesh.material.map?.dispose();
      this.mesh.material.map = this.mesh.material.emissiveMap = null;
      this.state = 'none';
    }
    this.mesh.visible = this.state === 'shown' && px > 60;
  }
}
