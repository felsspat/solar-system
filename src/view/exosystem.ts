// One exoplanet system in 3D: the star as a glowing sphere, its planets as plain spheres with their orbits.
import { Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type PerspectiveCamera, PointLight, SphereGeometry } from 'three';
import { exoColor, exoEllipse, planetRadius, starColor, starPosKm, SUN_RADIUS_KM } from '../astro/exo';
import { add, type V3 } from '../astro/math';
import { pointOnEllipse } from '../astro/orbit';
import type { ExoplanetData, StarData } from '../data/types';
import { relative } from './convert';
import { OrbitLine } from './orbits';

const sphere = new SphereGeometry(1, 48, 24);

export class ExoSystemView {
  readonly group = new Group();
  readonly light = new PointLight(0xffffff, 2.5, 0, 0);
  private starMesh: Mesh;
  private planets: { data: ExoplanetData; mesh: Mesh; orbit: OrbitLine }[] = [];
  /** Positions this frame (heliocentric km), for labels. */
  readonly positions = new Map<ExoplanetData, V3>();

  constructor(readonly star: StarData) {
    const c = starColor(star.ci);
    this.starMesh = new Mesh(sphere, new MeshBasicMaterial({ color: new Color(...c).multiplyScalar(1.2) }));
    this.starMesh.scale.setScalar((star.radius ?? 1) * SUN_RADIUS_KM);
    this.group.add(this.starMesh);
    this.light.color.setRGB(...c);
    this.group.add(this.light);
    for (const p of star.planets ?? []) {
      const r = planetRadius(p)?.km ?? 6371;
      const mesh = new Mesh(sphere, new MeshStandardMaterial({ color: new Color(...exoColor(p)), roughness: 1, metalness: 0 }));
      mesh.scale.setScalar(r);
      const orbit = new OrbitLine(0x6fa8dc);
      this.group.add(mesh, orbit.line);
      this.planets.push({ data: p, mesh, orbit });
    }
  }

  update(days: number, origin: V3, _camera: PerspectiveCamera, focus: ExoplanetData | null) {
    const s = starPosKm(this.star);
    relative(s, origin, this.starMesh.position);
    this.light.position.copy(this.starMesh.position);
    for (const p of this.planets) {
      const el = exoEllipse(p.data, this.star, days);
      if (!el) {
        p.mesh.visible = false;
        p.orbit.hide();
        continue;
      }
      const pos = add(s, pointOnEllipse(el, el.E));
      this.positions.set(p.data, pos);
      relative(pos, origin, p.mesh.position);
      p.mesh.visible = true;
      p.orbit.update(el, s, pos, origin, p.data === focus ? 0.9 : 0.5);
    }
  }

  dispose() {
    for (const p of this.planets) {
      p.orbit.dispose();
      (p.mesh.material as MeshStandardMaterial).dispose();
    }
    (this.starMesh.material as MeshBasicMaterial).dispose();
    this.light.dispose();
  }
}
