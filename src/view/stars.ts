// The stars as points at their real places. Brightness follows the real apparent magnitude seen from where the camera
// is, so the sky changes when you fly to another star.
import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, Matrix3, ShaderMaterial } from 'three';
import { starColor } from '../astro/exo';
import { LY_KM, type V3 } from '../astro/math';
import type { StarData } from '../data/types';
import { LIM_MIN, LIM_RANGE, SKY_GLSL, type SkyView } from './sky';

const vertex = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float absmag;
  attribute vec3 tint;
  attribute float host;
  uniform float pixelRatio;
  uniform float hostBoost;
  uniform float regionRadius;
  uniform float skyMode;
  uniform float kExt;
  ${SKY_GLSL}
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float dPc = max(length(mv.xyz) / 3.0857e13, 1e-9);
    float m = absmag + 5.0 * log(dPc) / log(10.0) - 5.0;
    // Flux relative to a star of magnitude 6.5 (the faintest the eye sees).
    float flux = pow(10.0, -0.4 * (m - 6.5));
    float size = clamp(1.6 * pow(flux, 0.25), 1.2, 9.0);
    vAlpha = clamp(flux, 0.0, 1.0);
    // Zoomed far out the view is a map: stars with planets, and every star in the region looked at, stay visible.
    vAlpha = max(vAlpha, host * hostBoost);
    float r = length(position);
    if (r < regionRadius) vAlpha = max(vAlpha, hostBoost * (0.25 + 0.5 * (1.0 - r / regionRadius)));
    if (skyMode > 0.5) {
      // Seen from the ground: hidden below the horizon and where the sky is too bright for the star; dimmed by the air.
      vec2 aa = skyAltAz(position);
      float lim = texture2D(skyMap, skyUv(aa)).a * ${LIM_RANGE.toFixed(1)} + (${LIM_MIN.toFixed(1)});
      float cz = max(sin(aa.x), 0.0);
      float ext = kExt / (cz + 0.025 * exp(-11.0 * cz));
      float seen = smoothstep(-0.25, 0.25, lim - m);
      flux = pow(10.0, -0.4 * (m + ext - 6.5));
      // Bigger than in space: the eye sees the sky at a wide angle.
      size = clamp(2.2 * pow(flux, 0.27), 1.6, 13.0);
      vAlpha = aa.x < 0.0 ? 0.0 : clamp(0.35 + 0.65 * flux, 0.0, 1.0) * seen;
    }
    vColor = tint;
    gl_PointSize = size * pixelRatio;
    #include <logdepthbuf_vertex>
  }
`;
const fragment = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if (r > 1.0) discard;
    float a = vAlpha * smoothstep(1.0, 0.2, r);
    gl_FragColor = vec4(vColor * a, a);
  }
`;

export class StarField {
  readonly points: Points;
  private positions: Float32Array;
  private lastOrigin: V3 = [NaN, NaN, NaN];
  private material: ShaderMaterial;

  constructor(readonly stars: StarData[]) {
    // The Sun is a star too, when you look back from far away.
    const all = [{ name: 'Sun', pos: [0, 0, 0], absmag: 4.83, ci: 0.65 } as StarData, ...stars];
    this.stars = all;
    const n = all.length;
    this.positions = new Float32Array(n * 3);
    const absmag = new Float32Array(n), tint = new Float32Array(n * 3), host = new Float32Array(n);
    all.forEach((s, k) => {
      absmag[k] = s.absmag ?? 10;
      const c = starColor(s.ci);
      tint.set(c, k * 3);
      host[k] = s.planets ? 1 : 0;
    });
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.positions, 3));
    geo.setAttribute('absmag', new BufferAttribute(absmag, 1));
    geo.setAttribute('tint', new BufferAttribute(tint, 3));
    geo.setAttribute('host', new BufferAttribute(host, 1));
    this.material = new ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { pixelRatio: { value: 1 }, hostBoost: { value: 0 }, regionRadius: { value: 0 }, skyMode: { value: 0 }, kExt: { value: 0.25 },
        toEnu: { value: new Matrix3() as unknown }, skyMap: { value: null as unknown } },
    });
    this.points = new Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = -1;
  }

  /** Seen from the ground (sky given) or from space (null). */
  setSky(sky: SkyView | null, k = 0.25) {
    const u = this.material.uniforms;
    u.skyMode.value = sky ? 1 : 0;
    u.kExt.value = k;
    if (sky) {
      u.toEnu.value = sky.toEnu;
      u.skyMap.value = sky.texture;
    }
  }

  /** hostBoost: how visible stars with planets stay when they are too faint (0..1). */
  update(origin: V3, pixelRatio: number, hostBoost: number, regionRadius: number) {
    this.material.uniforms.pixelRatio.value = pixelRatio;
    this.material.uniforms.regionRadius.value = regionRadius;
    this.material.uniforms.hostBoost.value = hostBoost;
    if (origin[0] === this.lastOrigin[0] && origin[1] === this.lastOrigin[1] && origin[2] === this.lastOrigin[2]) return;
    this.lastOrigin = [...origin];
    this.stars.forEach((s, k) => {
      const x = s.pos[0] * LY_KM - origin[0], y = s.pos[1] * LY_KM - origin[1], z = s.pos[2] * LY_KM - origin[2];
      this.positions[k * 3] = x;
      this.positions[k * 3 + 1] = z;
      this.positions[k * 3 + 2] = -y;
    });
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
