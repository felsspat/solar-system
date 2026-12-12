// The polar lights around the Earth: where they are comes from NOAA's grid (astro/aurora.ts), the curtains are made up, and they are
// brighter than in truth. Shells one above the other, green below (oxygen at 100–200 km), red above.
import { AdditiveBlending, DataTexture, Group, LinearFilter, Mesh, RedFormat, RepeatWrapping, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import type { Aurora } from '../astro/aurora';

const LAYERS = 9, LOW = 95, HIGH = 330; // km
const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 place;
void main() {
  place = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const fragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 place;
uniform sampler2D chance;
uniform vec3 sun;
uniform float level, time;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 91.7); }
float noise(vec2 x) {
  vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(place);
  float lat = asin(n.y), lon = atan(-n.z, n.x);
  float c = textureLod(chance, vec2(lon / 6.2831853 + 0.5 / 360.0, (1.5707963 - lat) / 3.1415927 * 180.0 / 181.0 + 0.5 / 181.0), 0.0).r;
  if (c < 0.02) discard;
  // Curtains: long along the circle of latitude, thin across, slowly waving. On the plane around the pole, so without a seam.
  vec2 round_ = n.xz / max(length(n.xz), 1e-3) + 10.0;
  float bend = noise(round_ * 5.0 + time * 0.02) * 0.10 + noise(round_ * 17.0 - time * 0.03) * 0.03;
  float folds = noise(vec2((abs(lat) + bend) * 85.0, 3.0)) * 0.65 + noise(vec2((abs(lat) + bend) * 210.0, 9.0)) * 0.35;
  float rays = 0.65 + 0.35 * noise(round_ * 120.0 + time * 0.15);
  float night = smoothstep(0.02, -0.16, dot(n, sun));
  vec3 colour = mix(vec3(0.10, 1.0, 0.42), vec3(0.85, 0.12, 0.28), smoothstep(0.35, 0.95, level));
  float a = pow(c, 0.8) * (0.25 + 1.5 * smoothstep(0.35, 0.8, folds)) * rays * night * mix(1.0, 0.25, level);
  gl_FragColor = vec4(colour * a * 0.5, 1.0);
}`;

export class AuroraView {
  readonly group = new Group();
  private sun = { value: new Vector3() };
  private time = { value: 0 };
  private map: DataTexture;
  private ball = new SphereGeometry(1, 160, 80);

  constructor(aurora: Aurora, radius: number) {
    this.map = new DataTexture(Uint8Array.from(aurora.grid, v => Math.min(255, v * 4)), 360, 181, RedFormat);
    this.map.wrapS = RepeatWrapping;
    this.map.minFilter = this.map.magFilter = LinearFilter;
    this.map.needsUpdate = true;
    for (let k = 0; k < LAYERS; k++) {
      const level = k / (LAYERS - 1);
      const m = new Mesh(this.ball, new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: AdditiveBlending,
        uniforms: { chance: { value: this.map }, sun: this.sun, time: this.time, level: { value: level } } }));
      m.scale.setScalar(radius + LOW + (HIGH - LOW) * level);
      m.renderOrder = 3;
      this.group.add(m);
    }
  }

  /** sun: direction to the Sun in the Earth's turning axes. */
  update(shown: boolean, sun: Vector3) {
    this.group.visible = shown;
    this.sun.value.copy(sun);
    this.time.value = (performance.now() / 1000) % 10000;
  }

  dispose() {
    this.map.dispose();
    this.ball.dispose();
    for (const m of this.group.children as Mesh[]) (m.material as ShaderMaterial).dispose();
  }
}
