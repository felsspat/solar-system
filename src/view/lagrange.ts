// Lines between the Lagrange points of the pair whose point is chosen: L1, L2 and L3 lie on the line through both bodies, L4 and L5
// make a triangle of equal sides with them.
import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments } from 'three';
import type { V3 } from '../astro/math';

/** What is joined: 0 the larger body, 1 to 5 the points, 6 the smaller body. */
export const JOINED = [[3, 0], [0, 1], [1, 6], [6, 2], [0, 4], [4, 6], [0, 5], [5, 6]];

export class LagrangeLines {
  readonly lines: LineSegments;
  private pos = new Float32Array(JOINED.length * 6);

  constructor(color: string) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.lines = new LineSegments(geo, new LineBasicMaterial({ color: new Color(color), transparent: true, opacity: 0.5, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
  }

  /** places: the seven in the order above; null: no lines. */
  update(places: V3[] | null, origin: V3) {
    this.lines.visible = !!places?.every(p => Number.isFinite(p[0]));
    if (!this.lines.visible) return;
    JOINED.flat().forEach((k, n) => {
      const p = places![k];
      this.pos.set([p[0] - origin[0], p[2] - origin[2], origin[1] - p[1]], n * 3);
    });
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
