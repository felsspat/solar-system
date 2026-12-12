// Orbit lines. Each frame the visible ones are rebuilt in f64 relative to the focus, starting exactly at the body and
// running backwards along its path, dense near the body (so the line meets it even from close up) and fading out.
import { BufferAttribute, BufferGeometry, Color, Line, LineBasicMaterial } from 'three';
import type { V3 } from '../astro/math';
import type { NearPath } from '../astro/spacecraft';
import { type Ellipse, pointOnEllipse } from '../astro/orbit';

const POINTS = 384;
/** Path of a spacecraft at a small body: days shown behind it and ahead of it, points per day. */
const PATH_BACK = 14, PATH_AHEAD = 7, PATH_PER_DAY = 24;

export class OrbitLine {
  readonly line: Line;
  private pos = new Float32Array(POINTS * 3);
  private col = new Float32Array(POINTS * 4);
  private color = new Color();

  constructor(color: number | Color) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new BufferAttribute(this.col, 4));
    this.line = new Line(geo, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.color.set(color);
  }

  /**
   * center: the point the ellipse is relative to (parent, or barycentre); body: where the body really is (the curve is
   * shifted so it passes through it). origin: render origin. strength: 0..1 brightness.
   */
  update(el: Ellipse, center: V3, body: V3, origin: V3, strength: number) {
    const start = pointOnEllipse(el, el.E);
    const sx = body[0] - (center[0] + start[0]), sy = body[1] - (center[1] + start[1]), sz = body[2] - (center[2] + start[2]);
    const cx = center[0] - origin[0] + sx, cy = center[1] - origin[1] + sy, cz = center[2] - origin[2] + sz;
    for (let k = 0; k < POINTS; k++) {
      const s = k / (POINTS - 1);
      const u = s * s; // dense near the body
      const p = pointOnEllipse(el, el.E - u * 2 * Math.PI * 0.995);
      // three coordinates (x, z, -y)
      this.pos[k * 3] = cx + p[0];
      this.pos[k * 3 + 1] = cz + p[2];
      this.pos[k * 3 + 2] = -(cy + p[1]);
      const fade = strength * (1 - 0.85 * u);
      this.col[k * 4] = this.color.r;
      this.col[k * 4 + 1] = this.color.g;
      this.col[k * 4 + 2] = this.color.b;
      this.col[k * 4 + 3] = fade;
    }
    const g = this.line.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    this.line.visible = true;
  }

  hide() {
    this.line.visible = false;
  }

  dispose() {
    this.line.geometry.dispose();
    (this.line.material as LineBasicMaterial).dispose();
  }
}

/** The way a spacecraft took near a small body, relative to it: no ellipse, but sampled positions. Ahead: fainter. */
export class PathLine {
  readonly line: Line;
  private pos = new Float32Array(((PATH_BACK + PATH_AHEAD) * PATH_PER_DAY + 2) * 3);
  private col = new Float32Array((this.pos.length / 3) * 4);
  private color: Color;

  constructor(color: number | string) {
    this.color = new Color(color);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new BufferAttribute(this.col, 4));
    this.line = new Line(geo, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  /** center: where the small body is; origin: render origin. */
  update(path: NearPath, days: number, center: V3, origin: V3) {
    const from = Math.max(path.from, days - PATH_BACK), to = Math.min(path.to, days + PATH_AHEAD);
    let n = 0;
    const put = (d: number, alpha: number) => {
      const p = path.at(d);
      if (!p) return;
      // three coordinates (x, z, -y)
      this.pos.set([center[0] - origin[0] + p[0], center[2] - origin[2] + p[2], -(center[1] - origin[1] + p[1])], n * 3);
      this.col.set([this.color.r, this.color.g, this.color.b, alpha], n * 4);
      n++;
    };
    const step = 1 / PATH_PER_DAY;
    // Fixed times, so the line does not flicker as time runs; the spacecraft's own place in between, so the line meets it.
    for (let k = Math.ceil(from / step); k * step < days; k++) put(k * step, 0.15 + 0.75 * (1 - (days - k * step) / PATH_BACK));
    put(days, 0.9);
    for (let k = Math.floor(days / step) + 1; k * step <= to; k++) put(k * step, 0.22);
    const g = this.line.geometry;
    g.setDrawRange(0, n);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    this.line.visible = true;
  }

  hide() {
    this.line.visible = false;
  }
}
