// The wind over the Earth as threads of air flowing with it (astro/wind.ts): direction and strength are those of the weather model, the
// threads themselves are made up, and they flow far faster than the air does. Only where one looks: the threads are born on the part of
// the Earth that is in view, so that close up there are as many as from far away.
import { BufferAttribute, BufferGeometry, LineSegments, NormalBlending, ShaderMaterial, Vector3 } from 'three';
import type { WindField } from '../astro/wind';

const HEIGHT = 22; // km, just above the clouds
/** Pieces of a thread, and how long each lasts (s): a thread is SLOTS × TICK seconds long. */
const SLOTS = 14, TICK = 1 / 30;
/** Seen from about two Earth radii, the air moves this many times faster than in truth: a day in less than a second. */
export const WIND_PACE = 1e5;
const EARTH_M = 6.371e6;
const DEG = Math.PI / 180;

const vertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float slot, speed;
uniform float head;
varying float fade, strength;
void main() {
  float age = mod(head - slot + ${SLOTS}.0, ${SLOTS}.0);
  fade = 1.0 - age / ${SLOTS}.0;
  strength = speed;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  // Thin at the Earth's edge, where the threads crowd together.
  float facing = dot(normalize(normalMatrix * position), normalize(-mv.xyz));
  fade *= smoothstep(0.0, 0.25, facing);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const fragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying float fade, strength;
void main() {
  #include <logdepthbuf_fragment>
  // Calm light blue, then white, yellow, orange, and red from storm force on (m/s).
  vec3 c = mix(vec3(0.45, 0.70, 1.0), vec3(0.92, 0.97, 1.0), smoothstep(1.0, 7.0, strength));
  c = mix(c, vec3(1.0, 0.92, 0.35), smoothstep(7.0, 13.0, strength));
  c = mix(c, vec3(1.0, 0.55, 0.15), smoothstep(13.0, 19.0, strength));
  c = mix(c, vec3(1.0, 0.20, 0.35), smoothstep(19.0, 26.0, strength));
  float a = fade * mix(0.55, 1.0, smoothstep(1.0, 8.0, strength));
  gl_FragColor = vec4(c * a, a);
}`;

export class WindView {
  readonly lines: LineSegments<BufferGeometry, ShaderMaterial>;
  private count: number;
  private lat: Float32Array;
  private lon: Float32Array;
  private life: Float32Array;
  private place: Float32Array;
  private speed: Float32Array;
  private head = { value: 0 };
  private tick = 0;
  private last = 0;
  private uv: [number, number] = [0, 0];
  /** The middle of the part in view (unit vector in the Earth's turning axes) and its radius (radians). */
  private middle = new Vector3(1, 0, 0);
  private reach = Math.PI / 2;

  /** Where the wind comes from: the forecast, or the day before while the clouds of 24 hours play. */
  source: WindField;

  constructor(source: WindField, radius: number, polar: number, count: number) {
    this.source = source;
    this.count = count;
    this.lat = new Float32Array(count);
    this.lon = new Float32Array(count);
    this.life = new Float32Array(count);
    this.place = new Float32Array(SLOTS * count * 6);
    this.speed = new Float32Array(SLOTS * count * 2);
    const slot = new Float32Array(SLOTS * count * 2);
    for (let s = 0; s < SLOTS; s++) slot.fill(s, s * count * 2, (s + 1) * count * 2);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.place, 3));
    geo.setAttribute('speed', new BufferAttribute(this.speed, 1));
    geo.setAttribute('slot', new BufferAttribute(slot, 1));
    this.lines = new LineSegments(geo, new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
      blending: NormalBlending, premultipliedAlpha: true, uniforms: { head: this.head } }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 3;
    this.lines.visible = false;
    // Positions are on the unit sphere; the scale makes them an ellipsoid just above the clouds.
    this.lines.scale.set(radius + HEIGHT, polar + HEIGHT, radius + HEIGHT);
    for (let k = 0; k < count; k++) this.spawn(k, Math.random());
  }

  /** A new thread somewhere in the part in view; its trail starts there. */
  private spawn(k: number, age = 0) {
    // Evenly over the cap around `middle`.
    const m = this.middle, c = 1 - Math.random() * (1 - Math.cos(this.reach)), s = Math.sqrt(1 - c * c), turn = Math.random() * 2 * Math.PI;
    const ax = Math.abs(m.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const e1 = ax.cross(m).normalize(), e2 = m.clone().cross(e1);
    const p = m.clone().multiplyScalar(c).addScaledVector(e1, s * Math.cos(turn)).addScaledVector(e2, s * Math.sin(turn));
    this.lat[k] = Math.asin(Math.max(-1, Math.min(1, p.y))) / DEG;
    this.lon[k] = Math.atan2(-p.z, p.x) / DEG;
    this.life[k] = (1 + 2.5 * Math.random()) * (1 - age);
    this.write(k, true, true);
  }

  /** Where a thread is now: the end of its newest piece, or its start (`start`), or both (`both`: a new thread). */
  private write(k: number, start: boolean, both = false) {
    const la = this.lat[k] * DEG, lo = this.lon[k] * DEG, cl = Math.cos(la);
    const x = cl * Math.cos(lo), y = Math.sin(la), z = -cl * Math.sin(lo);
    const o = (this.head.value * this.count + k) * 6, p = this.place;
    const [u, v] = this.source.at(this.lat[k], this.lon[k], this.uv), q = (this.head.value * this.count + k) * 2, s = Math.hypot(u, v);
    for (const end of both ? [0, 1] : [start ? 0 : 1]) {
      p[o + end * 3] = x;
      p[o + end * 3 + 1] = y;
      p[o + end * 3 + 2] = z;
      this.speed[q + end] = s;
    }
  }

  /** eye: the camera in the Earth's turning axes (km); radius of the Earth (km); fov: the camera's field of view (degrees).
   * The threads rest when the clock does. */
  update(shown: boolean, running: boolean, eye: Vector3, radius: number, fov: number) {
    // At most one piece of thread per frame: on a slow screen the air flows slower, but the threads keep their length.
    const t = performance.now() / 1000, dt = Math.min(TICK, t - this.last);
    this.last = t;
    this.lines.visible = shown;
    if (!shown || !running) return;
    const d = eye.length(), height = Math.max(1, d - radius);
    this.middle.copy(eye).divideScalar(d);
    // What can be seen of the Earth from there, and no more than the picture holds.
    this.reach = Math.min(Math.acos(Math.min(1, radius / d)), Math.max(0.02, (1.6 * height * Math.tan((fov * DEG) / 2)) / radius));
    // Slower close up, so that the threads keep about the same pace on the screen.
    const pace = WIND_PACE * Math.min(1.5, Math.max(0.05, height / (1.1 * radius)));
    const reachCos = Math.cos(this.reach * 1.1), m = this.middle;
    const step = (dt * pace) / EARTH_M / DEG; // degrees per m/s
    this.tick += dt;
    const next = this.tick >= TICK;
    if (next) {
      this.tick %= TICK;
      this.head.value = (this.head.value + 1) % SLOTS;
    }
    for (let k = 0; k < this.count; k++) {
      this.life[k] -= dt;
      if (next) this.write(k, true);
      const [u, v] = this.source.at(this.lat[k], this.lon[k], this.uv);
      this.lat[k] += v * step;
      this.lon[k] += (u * step) / Math.max(0.05, Math.cos(this.lat[k] * DEG));
      const la = this.lat[k] * DEG, lo = this.lon[k] * DEG, cl = Math.cos(la);
      const seen = m.x * cl * Math.cos(lo) + m.y * Math.sin(la) - m.z * cl * Math.sin(lo) > reachCos;
      if (this.life[k] <= 0 || Math.abs(this.lat[k]) > 88 || Math.hypot(u, v) < 0.2 || !seen) this.spawn(k);
      else this.write(k, false);
    }
    const geo = this.lines.geometry, from = this.head.value * this.count;
    const place = geo.getAttribute('position') as BufferAttribute, speed = geo.getAttribute('speed') as BufferAttribute;
    place.clearUpdateRanges();
    place.addUpdateRange(from * 6, this.count * 6);
    place.needsUpdate = true;
    speed.clearUpdateRanges();
    speed.addUpdateRange(from * 2, this.count * 2);
    speed.needsUpdate = true;
  }

  dispose() {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}
