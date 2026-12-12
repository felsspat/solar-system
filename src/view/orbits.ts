// Orbit lines. Each frame the visible ones are rebuilt in f64 relative to the focus, starting exactly at the body and
// running backwards along its path, dense near the body (so the line meets it even from close up) and fading out.
import { BufferAttribute, BufferGeometry, Color, Line, LineBasicMaterial } from 'three';
import type { V3 } from '../astro/math';
import { type Axes, ECLIPTIC_AXES, type SampledPath } from '../astro/paths';
import { type Ellipse, pointOnEllipse } from '../astro/orbit';

const POINTS = 384;
/** How far back along the orbit each point lies: dense near the body. Sines and cosines once for all lines and frames. */
const BACK = Float64Array.from({ length: POINTS }, (_, k) => (k / (POINTS - 1)) ** 2);
const COS = BACK.map(u => Math.cos(u * 2 * Math.PI * 0.995)), SIN = BACK.map(u => Math.sin(u * 2 * Math.PI * 0.995));
/** Paths of spacecraft: between this many samples before and after now, this many points per sample. */
const DENSE_SPAN = 6, DENSE = 24;

export class OrbitLine {
  readonly line: Line;
  /** Brightness the colours were last written for. */
  private strength = -1;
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
    const { a, b, e, P, Q } = el, pos = this.pos;
    const cosE = Math.cos(el.E), sinE = Math.sin(el.E);
    for (let k = 0, j = 0; k < POINTS; k++) {
      // pointOnEllipse at E − back, written out: this runs for hundreds of lines in every frame.
      const x = a * (cosE * COS[k] + sinE * SIN[k] - e), y = b * (sinE * COS[k] - cosE * SIN[k]);
      // three coordinates (x, z, -y)
      pos[j++] = cx + P[0] * x + Q[0] * y;
      pos[j++] = cz + P[2] * x + Q[2] * y;
      pos[j++] = -(cy + P[1] * x + Q[1] * y);
    }
    const g = this.line.geometry;
    g.attributes.position.needsUpdate = true;
    if (Math.abs(strength - this.strength) > 0.004) {
      this.strength = strength;
      for (let k = 0; k < POINTS; k++) this.col.set([this.color.r, this.color.g, this.color.b, strength * (1 - 0.85 * BACK[k])], k * 4);
      g.attributes.color.needsUpdate = true;
    }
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

/**
 * The way of a spacecraft: no ellipse, but sampled positions. Flown: bright, fading with age; ahead: faint. Near the
 * spacecraft there are more points, so the line is a curve (and meets it) from close up too.
 */
export class PathLine {
  readonly line: Line;
  private pos: Float32Array;
  private col: Float32Array;
  private color: Color;

  constructor(color: number | string, samples: number) {
    this.color = new Color(color);
    const points = samples + 2 * DENSE_SPAN * DENSE + 4;
    this.pos = new Float32Array(points * 3);
    this.col = new Float32Array(points * 4);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new BufferAttribute(this.col, 4));
    this.line = new Line(geo, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  /**
   * from, to: the part shown (days since J2000); body: where the spacecraft is now (null: not on this path any more);
   * center: what the path is relative to; origin: render origin; axes: what the path's coordinates count along;
   * oldest: brightness where the part flown begins.
   */
  update(path: SampledPath, from: number, to: number, days: number, body: V3 | null, center: V3, origin: V3, axes: Axes = ECLIPTIC_AXES, oldest = 0.2) {
    from = Math.max(from, path.from);
    to = Math.min(to, path.to);
    const cx = center[0] - origin[0], cy = center[1] - origin[1], cz = center[2] - origin[2];
    const [a, b, c] = axes;
    const past = Math.max(1e-6, days - from);
    let n = 0;
    const point = (x: number, y: number, z: number, alpha: number) => {
      // three coordinates (x, z, -y)
      this.pos[n * 3] = x;
      this.pos[n * 3 + 1] = z;
      this.pos[n * 3 + 2] = -y;
      this.col[n * 4] = this.color.r;
      this.col[n * 4 + 1] = this.color.g;
      this.col[n * 4 + 2] = this.color.b;
      this.col[n * 4 + 3] = alpha;
      n++;
    };
    const put = (d: number, x: number, y: number, z: number) =>
      point(cx + a[0] * x + b[0] * y + c[0] * z, cy + a[1] * x + b[1] * y + c[1] * z, cz + a[2] * x + b[2] * y + c[2] * z,
        d <= days ? oldest + (0.9 - oldest) * (1 - (days - d) / past) : 0.22);
    const { xyz, step, times } = path;
    // Number of the sample at a time, and back; between two samples in proportion.
    const index = (d: number) => {
      if (!times) return (d - path.from) / step;
      let lo = 0, hi = times.length - 1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (times[m] <= d) lo = m;
        else hi = m;
      }
      return lo + (d - times[lo]) / (times[hi] - times[lo]);
    };
    const time = (k: number) => {
      if (!times) return path.from + k * step;
      const i = Math.min(times.length - 2, Math.floor(k));
      return times[i] + (k - i) * (times[i + 1] - times[i]);
    };
    const now = index(days);
    const first = Math.ceil(index(from) - 1e-9), last = Math.floor(index(to) + 1e-9);
    let placed = !body;
    const place = () => {
      if (placed) return;
      placed = true;
      point(body![0] - origin[0], body![1] - origin[1], body![2] - origin[2], 0.9);
    };
    for (let k = first; k <= last; k++) {
      if (k >= now) place();
      put(time(k), xyz[3 * k], xyz[3 * k + 1], xyz[3 * k + 2]);
      if (k === last || Math.abs(k + 0.5 - now) > DENSE_SPAN) continue;
      for (let j = 1; j < DENSE; j++) {
        const t = k + j / DENSE;
        if (t >= now) place();
        const d = time(t), p = path.at(d);
        if (p) put(d, p[0], p[1], p[2]);
      }
    }
    if (days <= path.to) place();
    const g = this.line.geometry;
    g.setDrawRange(0, n);
    // Only what is drawn goes to the graphics card: the buffers hold the whole path.
    for (const [a, size] of [[g.attributes.position, 3], [g.attributes.color, 4]] as [BufferAttribute, number][]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * size);
      a.needsUpdate = true;
    }
    this.line.visible = n > 1;
  }

  hide() {
    this.line.visible = false;
  }
}
