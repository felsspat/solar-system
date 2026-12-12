// The sky seen from the ground: a coarse map of sky colour and naked-eye limit (computed on the CPU from
// astro/sky.ts once a second), the glow of the sky, the ground below the horizon, and constellation lines that are
// bright where one can see their stars.
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, DataTexture, LinearFilter, LineBasicMaterial,
  LineSegments, Matrix3, Mesh, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, UnsignedByteType,
} from 'three';
import { type V3, eclipticFromEquatorial, equatorialDirection } from '../astro/math';
import { type Observer, type SkyNow, SkyModel, altAz, direction, separation } from '../astro/sky';
import { toThree } from './convert';

export const SKY_W = 96;
export const SKY_H = 48;
/** The limit is stored in the alpha channel: lim = a · LIM_RANGE + LIM_MIN. */
export const LIM_MIN = -8;
export const LIM_RANGE = 16;

export interface Constellation {
  id: string;
  la: string;
  de: string;
  en: string;
  label: [number, number];
  /** Line strings of points [RA°, Dec°, V mag] (J2000). */
  lines: [number, number, number][][];
}

/** GLSL: alt/az of a three-space direction, and the uv of the sky map. */
export const SKY_GLSL = /* glsl */ `
  uniform mat3 toEnu;
  uniform sampler2D skyMap;
  vec2 skyAltAz(vec3 dir) {
    vec3 e = toEnu * normalize(dir);
    return vec2(asin(clamp(e.z, -1.0, 1.0)), atan(e.x, e.y));
  }
  vec2 skyUv(vec2 altAz) {
    return vec2(fract(altAz.y / (2.0 * PI)), clamp(altAz.x / (0.5 * PI), 0.0, 1.0));
  }
`;

const domeVertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;
const glowFragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  ${SKY_GLSL}
  varying vec3 vDir;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 aa = skyAltAz(vDir);
    if (aa.x < 0.0) discard;
    gl_FragColor = vec4(texture2D(skyMap, skyUv(aa)).rgb, 1.0);
  }
`;
const groundFragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  ${SKY_GLSL}
  varying vec3 vDir;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 aa = skyAltAz(vDir);
    if (aa.x >= 0.0) discard;
    // The ground is lit a little by the sky above it.
    vec3 horizon = texture2D(skyMap, vec2(fract(aa.y / (2.0 * PI)), 0.0)).rgb;
    float fade = smoothstep(-0.12, 0.0, aa.x);
    gl_FragColor = vec4(vec3(0.012, 0.011, 0.01) + horizon * (0.18 + 0.25 * fade), 1.0);
  }
`;

export class SkyView {
  readonly texture: DataTexture;
  private data = new Uint8Array(SKY_W * SKY_H * 4);
  /** Limit (V mag, extinction included) per map cell, for the CPU. */
  private limits = new Float32Array(SKY_W * SKY_H);
  readonly toEnu = new Matrix3();
  readonly glow: Mesh;
  readonly ground: Mesh;
  readonly lines: LineSegments;
  private lineColors: Float32Array;
  private lineDirs: V3[] = [];
  private lineMags: number[] = [];
  /** Per constellation: indices of its line segments (pairs of points). */
  private segmentsOf: number[][] = [];
  now: SkyNow | null = null;
  /** Per constellation: share of its line segments one can see (both stars above the horizon and bright enough). */
  seen: number[] = [];
  /** Per constellation: share of its segments above the horizon. */
  up: number[] = [];

  constructor(readonly constellations: Constellation[]) {
    this.texture = new DataTexture(this.data, SKY_W, SKY_H, RGBAFormat, UnsignedByteType);
    this.texture.wrapS = RepeatWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    const uniforms = { toEnu: { value: this.toEnu }, skyMap: { value: this.texture } };
    const dome = new SphereGeometry(1, 64, 32);
    this.glow = new Mesh(dome, new ShaderMaterial({
      vertexShader: domeVertex, fragmentShader: glowFragment, side: BackSide, depthWrite: false, depthTest: false,
      transparent: true, blending: AdditiveBlending, uniforms,
    }));
    this.glow.renderOrder = -1.5;
    this.ground = new Mesh(dome, new ShaderMaterial({
      // Transparent only to be drawn last, over the Sun's glare and anything else below the horizon.
      vertexShader: domeVertex, fragmentShader: groundFragment, side: BackSide, depthWrite: false, depthTest: false, transparent: true, uniforms,
    }));
    this.ground.renderOrder = 1000;
    for (const m of [this.glow, this.ground]) m.frustumCulled = false;

    // Constellation lines: one segment per pair of neighbouring points.
    const pos: number[] = [];
    constellations.forEach((c, ci) => {
      this.segmentsOf[ci] = [];
      for (const line of c.lines) for (let k = 0; k + 1 < line.length; k++) {
        this.segmentsOf[ci].push(this.lineDirs.length / 2);
        for (const p of [line[k], line[k + 1]]) {
          const d = eclipticFromEquatorial(equatorialDirection(p[0], p[1]));
          this.lineDirs.push(d);
          this.lineMags.push(p[2]);
          const v = toThree(d);
          pos.push(v.x, v.y, v.z);
        }
      }
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    this.lineColors = new Float32Array(pos.length);
    geo.setAttribute('color', new BufferAttribute(this.lineColors, 3));
    this.lines = new LineSegments(geo, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = -1.2;
  }

  /** Turns the map with the observer (every frame). */
  orient(o: Observer) {
    // Rows of the matrix: east, north, up, each as a three-space vector.
    const e = toThree(o.east), n = toThree(o.north), u = toThree(o.up);
    this.toEnu.set(e.x, e.y, e.z, n.x, n.y, n.z, u.x, u.y, u.z);
  }

  /** Recomputes sky colours, limits and which constellation lines show (about once a second). */
  compute(now: SkyNow) {
    this.now = now;
    const { observer: o, model } = now;
    for (let j = 0; j < SKY_H; j++) {
      const alt = ((j + 0.5) / SKY_H) * 90;
      const ext = model.extinction(alt);
      for (let i = 0; i < SKY_W; i++) {
        const az = ((i + 0.5) / SKY_W) * 360;
        const dir = direction(o, alt, az);
        const b = model.brightness(alt, separation(dir, now.moon.dir), separation(dir, now.sun.dir));
        const lim = SkyModel.limitAgainst(b.total) - ext;
        const k = j * SKY_W + i;
        this.limits[k] = lim;
        // Display: logarithm of the brightness, coloured by where the light comes from.
        const v = Math.min(1, Math.max(0, (Math.log10(b.total) - 1.95) / 7.2)) ** 1.25;
        const w = b.total;
        const r = (b.natural * 0.35 + b.artificial * 1.0 + b.moon * 0.55 + b.sun * 0.42) / w;
        const g = (b.natural * 0.4 + b.artificial * 0.72 + b.moon * 0.7 + b.sun * 0.62) / w;
        const bl = (b.natural * 0.55 + b.artificial * 0.5 + b.moon * 1.0 + b.sun * 1.0) / w;
        const d = this.data;
        d[k * 4] = Math.round(255 * Math.min(1, v * r));
        d[k * 4 + 1] = Math.round(255 * Math.min(1, v * g));
        d[k * 4 + 2] = Math.round(255 * Math.min(1, v * bl));
        d[k * 4 + 3] = Math.round(255 * Math.min(1, Math.max(0, (lim - LIM_MIN) / LIM_RANGE)));
      }
    }
    this.texture.needsUpdate = true;

    // Lines: bright when one sees both stars, faint when they are above the horizon but too faint, off below it.
    const visible: boolean[] = [], above: boolean[] = [];
    for (let k = 0; k < this.lineDirs.length; k++) {
      const { alt, az } = altAz(o, this.lineDirs[k]);
      above[k] = alt > 0;
      visible[k] = above[k] && this.lineMags[k] <= this.limitAt(alt, az);
    }
    this.seen = [];
    this.up = [];
    this.segmentsOf.forEach((segs, ci) => {
      let s = 0, u = 0;
      for (const seg of segs) {
        const a = seg * 2, b = a + 1;
        const both = visible[a] && visible[b], up = above[a] && above[b];
        if (both) s++;
        if (up) u++;
        const c = both ? [0.3, 0.45, 0.75] : up ? [0.035, 0.04, 0.06] : [0, 0, 0];
        this.lineColors.set(c, a * 3);
        this.lineColors.set(c, b * 3);
      }
      this.seen[ci] = segs.length ? s / segs.length : 0;
      this.up[ci] = segs.length ? u / segs.length : 0;
    });
    this.lines.geometry.attributes.color.needsUpdate = true;
  }

  /** Faintest visible star (catalogue V mag, extinction included) at a place in the sky; −∞ below the horizon. */
  limitAt(alt: number, az: number): number {
    if (alt < 0) return -Infinity;
    const j = Math.min(SKY_H - 1, Math.max(0, Math.floor((alt / 90) * SKY_H)));
    const i = Math.floor((((az % 360) + 360) % 360) / 360 * SKY_W) % SKY_W;
    return this.limits[j * SKY_W + i];
  }

  /** Keeps the domes and lines around the camera. */
  place(cameraPos: { x: number; y: number; z: number }, radius: number) {
    for (const m of [this.glow, this.ground, this.lines]) {
      m.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
      m.scale.setScalar(radius);
    }
  }

  setVisible(on: boolean, lines: boolean) {
    this.glow.visible = this.ground.visible = on;
    this.lines.visible = on && lines;
  }
}
