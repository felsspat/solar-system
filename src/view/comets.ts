// Comets: the whole orbit as a line (closed or open) and, near the Sun, coma and tails as soft glowing points.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Line, LineBasicMaterial, Points, ShaderMaterial } from 'three';
import { DUST_AGES, DUST_SIZES, activity, tail } from '../astro/comets';
import { type Conic, conicPoint, trueAnomaly } from '../astro/conic';
import { AU_KM, type V3, length, scale, sub } from '../astro/math';
import type { Body } from '../astro/system';
import { relative } from './convert';

/** Open orbits are drawn out to here, km. */
const FAR = 150 * AU_KM;
const EVEN = 360, CLOSE = 60;

export class CometOrbit {
  readonly line: Line;
  private pos = new Float32Array((2 * EVEN + 2 * CLOSE + 3) * 3);
  private conic: Conic | null = null;
  /** Points of the whole orbit (true anomalies and places): computed once for an orbit. */
  private nus: number[] = [];
  private points = new Float64Array();

  constructor(color: number) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    this.line = new Line(geo, new LineBasicMaterial({ color, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    this.line.visible = false;
  }

  /** body: where the comet is (the curve is shifted by the small blend difference so that it meets it). */
  update(c: Conic, body: V3, origin: V3, strength: number) {
    if (c !== this.conic) {
      this.conic = c;
      this.nus = anomalies(c);
      this.points = Float64Array.from(this.nus.flatMap(nu => conicPoint(c, nu)));
    }
    const { nus, points, pos } = this;
    const nu0 = trueAnomaly(c, body), at = conicPoint(c, nu0);
    // Dense around the comet, so the line is smooth from close up.
    const close = [nu0], lo = nus[0], hi = nus[nus.length - 1];
    for (let k = 1; k <= CLOSE; k++) {
      for (const s of [-1, 1]) {
        const nu = nu0 + s * 0.02 * 0.75 ** k;
        if (nu > lo && nu < hi) close.push(nu);
      }
    }
    close.sort((a, b) => a - b);
    const dx = body[0] - at[0] - origin[0], dy = body[1] - at[1] - origin[1], dz = body[2] - at[2] - origin[2];
    let n = 0;
    // three coordinates (x, z, -y)
    const put = (x: number, y: number, z: number) => {
      pos[n++] = x + dx;
      pos[n++] = z + dz;
      pos[n++] = -(y + dy);
    };
    // Both lists are in order: merged.
    for (let k = 0, m = 0; k < nus.length || m < close.length;) {
      if (m < close.length && (k === nus.length || close[m] < nus[k])) put(...conicPoint(c, close[m++]));
      else {
        put(points[3 * k], points[3 * k + 1], points[3 * k + 2]);
        k++;
      }
    }
    this.line.geometry.setDrawRange(0, n / 3);
    this.line.geometry.attributes.position.needsUpdate = true;
    (this.line.material as LineBasicMaterial).opacity = strength;
    this.line.visible = true;
  }
}

/** True anomalies along the orbit: evenly by angle (good near the Sun), and more towards the far part. */
function anomalies(c: Conic): number[] {
  // Open orbits (and very long ellipses) end at FAR; cos ν there from the conic's equation.
  const cosFar = ((c.q * (1 + c.e)) / FAR - 1) / c.e;
  const max = cosFar <= -1 ? Math.PI : Math.acos(cosFar);
  // Half-angle tangent: the distance grows like its square, so equal steps in asinh space out the far part.
  const top = Math.asinh(Math.min(1e4, Math.tan(Math.min(max, Math.PI - 1e-4) / 2)));
  const out: number[] = [];
  for (let k = 0; k < EVEN; k++) {
    const u = (2 * k) / (EVEN - 1) - 1;
    out.push(max * u, 2 * Math.atan(Math.sinh(top * u)));
  }
  return out.sort((a, b) => a - b);
}

const ION = 200;
const COUNT = 1 + DUST_AGES * DUST_SIZES + ION;
const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float size;
  attribute vec4 tint;
  uniform float focal;
  varying vec4 vTint;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float px = size * focal / max(-mv.z, 1e-6);
    float shown = clamp(px, 2.0, 400.0);
    // Never smaller than two pixels, but then fainter by as much; from inside a puff dissolves.
    vTint = vec4(tint.rgb, tint.a * min(1.0, px * px / (shown * shown) + 0.04) * smoothstep(2500.0, 400.0, px));
    gl_PointSize = shown;
    #include <logdepthbuf_vertex>
  }
`;
const fragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float strength;
  varying vec4 vTint;
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(gl_PointCoord - 0.5) * 2.0;
    if (r > 1.0) discard;
    float a = vTint.a * (1.0 - r) * (1.0 - r);
    gl_FragColor = vec4(vTint.rgb, a * strength); // additive blending multiplies by a
  }
`;
const COMA = new Color(0.75, 1.0, 0.85), DUST = new Color(1.0, 0.9, 0.72), PLASMA = new Color(0.45, 0.65, 1.0);

export class CometTail {
  readonly points: Points;
  private pos = new Float32Array(COUNT * 3);
  private size = new Float32Array(COUNT);
  private tint = new Float32Array(COUNT * 4);
  private material: ShaderMaterial;
  private computed = NaN;
  private active = false;

  constructor(readonly body: Body) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.pos, 3));
    geo.setAttribute('size', new BufferAttribute(this.size, 1));
    geo.setAttribute('tint', new BufferAttribute(this.tint, 4));
    this.material = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, uniforms: { focal: { value: 1 }, strength: { value: 1 } }, transparent: true, depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  /** focalPx: pixels per unit of size/distance (device pixels). */
  update(days: number, pos: V3, origin: V3, focalPx: number, shown: boolean, strength = 1) {
    const s = shown ? activity(this.body.comet!, length(pos)) : 0;
    if (s <= 0.01) {
      this.points.visible = false;
      return;
    }
    if (!(Math.abs(days - this.computed) < 0.05)) this.compute(days, s);
    this.points.visible = this.active;
    relative(pos, origin, this.points.position);
    this.material.uniforms.focal.value = focalPx;
    this.material.uniforms.strength.value = strength;
  }

  private compute(days: number, s: number) {
    this.computed = days;
    const t = tail(this.body.comet!, days);
    this.active = !!t;
    if (!t) return;
    let n = 0;
    const put = (p: V3, size: number, c: Color, alpha: number) => {
      this.pos.set([p[0], p[2], -p[1]], 3 * n);
      this.size[n] = size;
      this.tint.set([c.r, c.g, c.b, alpha], 4 * n);
      n++;
    };
    put([0, 0, 0], 4e5 + 1.2e6 * s, COMA, 0.9);
    t.dust.forEach((d, j) => {
      // As wide as the way to the neighbours (next age, next grain size), so the puffs melt into one veil.
      const k = j % DUST_SIZES, i = (j - k) / DUST_SIZES;
      const gap = (o: number) => length(sub(t.dust[o].p, d.p));
      const size = 8e5 + 2.4 * Math.max(gap(i + 1 < DUST_AGES ? j + DUST_SIZES : j - DUST_SIZES), gap(k + 1 < DUST_SIZES ? j + 1 : j - 1));
      // Finer grains spread over a larger area: thinner. Old ones too.
      put(d.p, size, DUST, 0.3 * Math.sqrt(s) * (1 - d.age) ** 1.5 * (1 - 0.6 * d.beta) * Math.min(1, 4e6 / size) ** 0.5);
    });
    for (let k = 0; k < ION; k++) {
      const u = ((k + 1) / ION) ** 1.6;
      put(scale(t.ion.dir, u * t.ion.length), 8e5 + 0.06 * u * t.ion.length, PLASMA, 0.2 * Math.sqrt(s) * (1 - u) ** 1.5);
    }
    for (const a of ['position', 'size', 'tint']) this.points.geometry.attributes[a].needsUpdate = true;
  }
}
