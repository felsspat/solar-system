// Flashes of lightning on the Earth: place, moment, size and strength are measured (astro/lightning.ts), in the pace in which they came, over
// and over; or, with the clouds of 24 hours, samples of the whole day at the pace of the clouds. How each one flickers is made up, and from far away they are drawn larger than they are: else none would be seen.
import { BufferAttribute, BufferGeometry, NormalBlending, Points, ShaderMaterial, Vector3 } from 'three';
import type { Lightning } from '../astro/lightning';

const HEIGHT = 25; // km, just above the layer of clouds
const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 flash; // second, strength, radius in km, chance
uniform vec3 sun;
uniform float now, span, pace, focal, ratio;
varying float bright, day;
void main() {
  float age = mod(now - flash.x, span) / pace;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vec3 up = normalize(normalMatrix * normalize(position));
  // One to four strokes, 0.13 s apart.
  float strokes = 1.0 + floor(flash.w * 3.99), light = 0.0;
  for (float k = 0.0; k < 4.0; k++) {
    float a = age - k * 0.13;
    if (k < strokes && a >= 0.0) light += exp(-a / 0.14) * (k == 0.0 ? 1.0 : 0.7);
  }
  float facing = dot(up, normalize(-mv.xyz));
  // Not now, or beyond the edge of the Earth: out of the picture.
  if (age > 1.1 || light < 0.02 || facing < 0.02) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  day = smoothstep(-0.1, 0.1, dot(normalize(position), sun));
  bright = min(light, 1.4) * (0.7 + 0.8 * flash.y) * smoothstep(0.02, 0.2, facing);
  float size = 9.0 * max(flash.z, 8.0) * focal / -mv.z; // the light fades outwards, hence larger than the lit cloud
  gl_PointSize = clamp(size, 16.0 + 20.0 * flash.y, 400.0) * ratio;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
  #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
    // A flat disk would sink into the ground at its lower edge.
    vFragDepth = max(1.0, vFragDepth - 150.0);
  #endif
}`;
const fragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying float bright, day;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float halo = exp(-d * d * 4.0) * (1.0 - d), core = exp(-d * d * 60.0);
  // By day a white cloud would swallow the light: there the halo is violet and covers what is behind it.
  vec3 colour = mix(vec3(0.50, 0.62, 1.0) * 0.75, vec3(0.36, 0.16, 0.95), day) * halo + vec3(0.95, 0.97, 1.0) * core;
  gl_FragColor = vec4(colour * bright, day * min(1.0, halo * bright * 1.2));
}`;

export class LightningView {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private now = { value: 5 };
  private sun = { value: new Vector3() };
  private focal = { value: 1 };
  private ratio = { value: 1 };
  private last = 0;

  /** pace: seconds of the clock per second of the viewer. */
  constructor(private data: Lightning, radius: number, polar: number, pace = 1) {
    const n = data.count, place = new Float32Array(n * 3), flash = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      const la = (data.lat[k] * Math.PI) / 180, lo = (data.lon[k] * Math.PI) / 180;
      // As the map lies on the body: longitude 0 on +x, north +y, 90° east −z.
      place.set([(radius + HEIGHT) * Math.cos(la) * Math.cos(lo), (polar + HEIGHT) * Math.sin(la), -(radius + HEIGHT) * Math.cos(la) * Math.sin(lo)], k * 3);
      flash.set([data.at[k], data.strength[k], data.radius[k], (k * 0.618034) % 1], k * 4);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(place, 3));
    geo.setAttribute('flash', new BufferAttribute(flash, 4));
    this.points = new Points(geo, new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, blending: NormalBlending, premultipliedAlpha: true,
      uniforms: { now: this.now, span: { value: data.seconds }, pace: { value: pace }, sun: this.sun, focal: this.focal, ratio: this.ratio } }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    this.points.visible = false;
  }

  /** At this moment (days since J2000) instead of at the flashes' own pace. */
  at(days: number) {
    this.now.value = (days - this.data.from) * 86400;
  }
  /** sun: direction to it in the Earth's turning axes. The flashes keep their own pace however fast the clock runs; they rest when it does. */
  update(shown: boolean, sun: Vector3, focalPx: number, ratio: number, running: boolean) {
    const t = performance.now() / 1000;
    if (running && shown) this.now.value = (this.now.value + Math.min(0.2, t - this.last)) % this.data.seconds;
    this.last = t;
    this.points.visible = shown;
    this.sun.value.copy(sun);
    this.focal.value = focalPx;
    this.ratio.value = ratio;
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}
