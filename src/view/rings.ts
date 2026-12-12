// The faint rings of Jupiter, Uranus and Neptune: places and widths are real (src/data/rings.json), the brightness is not. In
// truth they are as dark as coal and mostly so thin that nobody would see them; here they are lifted so that they show, the
// order from dense to thin kept.
import { Color, DoubleSide, Mesh, MeshBasicMaterial, RingGeometry, Vector3 } from 'three';
import data from '../data/rings.json';

export interface ThinRing { name: string; radius: number; width: number; depth: number }
export const RINGS = data as unknown as Record<string, { color: [number, number, number]; rings: ThinRing[] } | undefined>;

/** How strongly a ring is drawn (0 … 1) for its optical depth: a factor of 10 thinner takes only a third away. */
export const ringStrength = (depth: number) => 0.8 * Math.min(1, depth) ** 0.17;

export function thinRings(id: string): Mesh | null {
  const set = RINGS[id];
  if (!set) return null;
  const { rings } = set;
  const inner = Math.min(...rings.map(r => r.radius - r.width / 2)) * 0.99, outer = Math.max(...rings.map(r => r.radius + r.width / 2)) * 1.01;
  // The corners of the outer edge must lie outside the last ring.
  const geometry = new RingGeometry(inner * 0.995, outer, 256, 1);
  const material = new MeshBasicMaterial({ color: new Color(...set.color), side: DoubleSide, transparent: true, depthWrite: false });
  const n = rings.length;
  material.onBeforeCompile = shader => {
    shader.uniforms.ring = { value: rings.map(r => new Vector3(r.radius, r.width, ringStrength(r.depth))) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 ringPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nringPlace = position.xy;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 ringPlace;\nuniform vec3 ring[${n}];`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float at = length(ringPlace), px = max(fwidth(at), 1e-3), gap = 1.0;
        for (int k = 0; k < ${n}; k++) {
          // Never thinner than a line of one and a half pixels; such lines are dimmer, the more the ring is below that.
          float line = 1.5 * px, half_ = 0.5 * max(ring[k].y, line);
          float soft = max(px, ring[k].y > 500.0 ? 0.3 * ring[k].y : 0.0); // the broad ones are dust with soft edges
          float cover = 1.0 - smoothstep(half_ - 0.5 * soft, half_ + 0.5 * soft, abs(at - ring[k].x));
          gap *= 1.0 - cover * ring[k].z * pow(min(1.0, ring[k].y / line), 0.35);
        }
        diffuseColor.a *= 1.0 - gap;`);
  };
  material.customProgramCacheKey = () => `thin-rings-${n}`;
  const mesh = new Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2; // RingGeometry lies in xy; the equator is the local xz plane
  mesh.renderOrder = 1;
  return mesh;
}
