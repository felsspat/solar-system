// The Sun close up: surface (limb darkening, granules, the reported spots), prominences, flares and corona. Lengths in radii of the Sun.
// True colours would be plain white, and everything beyond the edge a million times fainter than the disk: the picture is the one
// through a dark filter, with the faint things lifted (the info panel says so). What is real and what is made up: astro/sun.ts.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, type Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix3, Matrix4,
  Mesh, OneFactor, OneMinusSrcAlphaFactor, type PerspectiveCamera, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector3, Vector4,
} from 'three';
import type { V3 } from '../astro/math';
import { PROMINENCES, type SunActivity, flareLook, onSun, prominence, spotsOf } from '../astro/sun';

const SPOTS = 48, GROUPS = 12, FLARES = 3, SLOTS = PROMINENCES + 2 * FLARES, STRANDS = 18, STEPS = 30;
const CORONA = 5; // radii shown

const noise = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

const surfaceVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 place;
void main() {
  place = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const surfaceFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 place;
uniform vec3 eye;
uniform float boil;
uniform vec4 spots[${SPOTS}];
uniform vec4 groups[${GROUPS}];
uniform vec4 flares[${FLARES}];
uniform int spotCount;
uniform int groupCount;
${noise}
// How much of a pattern with this many waves a radian is still larger than a pixel.
float seen(float waves, float px) { return 1.0 - smoothstep(0.25, 0.7, waves * px); }
// Granules: cells with bright middles and dark lanes; their middles wander and fade.
float granules(vec3 p) {
  vec3 i = floor(p - 0.5);
  float a = 9.0, b = 9.0, own = 0.0;
  for (int k = 0; k < 8; k++) {
    vec3 c = i + vec3(float(k & 1), float((k >> 1) & 1), float((k >> 2) & 1));
    vec3 h = vec3(hash(c), hash(c + 31.7), hash(c + 77.1));
    vec3 d = c + 0.5 + 0.36 * sin(6.283 * h + boil * (0.5 + h.zxy)) - p;
    float q = dot(d, d);
    if (q < a) { b = a; a = q; own = h.y; } else b = min(b, q);
  }
  float edge = sqrt(b) - sqrt(a);
  return 0.75 * smoothstep(-0.12, 0.5, edge) + 0.45 * (1.0 - smoothstep(0.0, 0.75, sqrt(a))) + 0.3 * own - 0.85;
}
vec3 glowing(float i) {
  vec3 c = mix(vec3(0.10, 0.02, 0.0), vec3(0.78, 0.24, 0.03), smoothstep(0.0, 0.42, i));
  c = mix(c, vec3(1.0, 0.60, 0.14), smoothstep(0.36, 0.74, i));
  c = mix(c, vec3(1.0, 0.83, 0.42), smoothstep(0.70, 1.02, i));
  return mix(c, vec3(1.0, 0.98, 0.88), smoothstep(1.0, 1.5, i));
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(place), v = normalize(eye - n);
  float mu = clamp(dot(n, v), 0.0, 1.0);
  float px = length(fwidth(n));
  float light = 0.36 + 0.64 * pow(mu, 0.55);

  // Large cells, smaller mottles, granules (about 1500 km), each only where a pixel can show it.
  float g = 0.0;
  g += (noise(n * 11.0 + boil * 0.003) - 0.5) * 0.10 * seen(11.0, px);
  g += (noise(n * 37.0 - boil * 0.008) - 0.5) * 0.16 * seen(37.0, px);
  g += (noise(n * 95.0 + boil * 0.02) - 0.5) * 0.18 * seen(95.0, px);
  g += (noise(n * 210.0 - boil * 0.04) - 0.5) * 0.16 * seen(210.0, px);
  float fine = seen(440.0, px);
  if (fine > 0.0) {
    // Pushed about a little, so that no edge is straight.
    vec3 p = n * 440.0;
    p += 0.55 * (vec3(noise(p * 1.7), noise(p * 1.7 + 19.0), noise(p * 1.7 + 47.0)) - 0.5);
    g += granules(p) * 0.42 * fine;
  }

  // Around the groups the surface is brighter, best seen near the edge (faculae).
  float net = noise(n * 60.0) * 0.6 + noise(n * 140.0) * 0.4;
  for (int k = 0; k < groupCount; k++) {
    float d = length(n - groups[k].xyz) / groups[k].w;
    if (d < 2.5) g += exp(-d * d * 1.3) * smoothstep(0.42, 0.75, net) * (0.10 + 0.45 * (1.0 - mu));
  }

  float dark = 1.0;
  for (int k = 0; k < spotCount; k++) {
    vec3 to = n - spots[k].xyz;
    float r = spots[k].w, d = length(to) / r;
    if (d > 1.6) continue;
    float rough = (noise(n * 2.2 / r + float(k)) - 0.5) * 0.5;
    // Threads of the penumbra run outwards: noise over the direction only, stretched.
    vec3 t = to / max(d * r, 1e-6);
    float threads = noise(t * 13.0 + d * 1.5 + float(k) * 7.0);
    float penumbra = 1.0 - smoothstep(0.86, 1.04, d + rough * 0.5 + (threads - 0.5) * 0.25);
    float umbra = 1.0 - smoothstep(0.36, 0.5, d + rough * 0.35);
    dark = min(dark, mix(1.0, mix(0.62 + 0.22 * (threads - 0.5), 0.10, umbra), penumbra));
  }
  float i = light * (1.0 + g * mix(0.35, 1.0, dark)) * dark;

  for (int k = 0; k < ${FLARES}; k++) {
    if (flares[k].w <= 0.0) continue;
    float d = length(n - flares[k].xyz) / 0.03;
    i += flares[k].w * exp(-d * d) * (0.3 + 1.6 * smoothstep(0.4, 0.75, noise(n * 130.0 + 5.0)));
  }
  gl_FragColor = vec4(glowing(i), 1.0);
}`;

// Glowing threads along arches, always turned to the eye. Many share one arch ("slot"), each a little different.
const threadVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 chance;
attribute float slot;
uniform vec3 footA[${SLOTS}];
uniform vec3 footB[${SLOTS}];
uniform vec4 look[${SLOTS}]; // height, brightness, width, kind (0 prominence, 1 loops of a flare, 2 cloud thrown out)
uniform vec3 eye;
uniform float focal, boil, radius;
varying vec2 along;
varying float strength, front, kind, seed;
const float PI_ = 3.14159265;
vec3 arch(float s, vec3 a, vec3 b, vec4 l) {
  vec3 up = normalize(a + b), ahead = normalize(b - a), side = cross(up, ahead);
  float w = PI_ * s, high = sin(w);
  if (l.w < 0.5) {
    // A wall of threads: short arches one behind the other, hanging unevenly.
    float from = 0.62 * chance.x, to = from + 0.12 + 0.36 * chance.y * chance.y;
    vec3 p = mix(a, b, mix(from, to, 0.5 - 0.5 * cos(w)));
    float h = l.x * (0.35 + 0.65 * chance.z) * pow(high, 0.65);
    h *= 1.0 + 0.10 * sin(9.0 * s + chance.w * 40.0) * high;
    p += side * ((chance.w - 0.5) * l.z + 0.005 * high * sin(5.0 * s + chance.x * 30.0 + boil * 0.04));
    return normalize(p) * (1.0 + h);
  }
  if (l.w < 1.5) {
    // Loops side by side, across the line between the feet.
    vec3 p = mix(a, b, chance.x) + side * (-cos(w)) * l.x * (0.45 + 0.35 * chance.y);
    return normalize(p) * (1.0 + l.x * (0.55 + 0.45 * chance.y) * high);
  }
  // A twisted rope, its feet held fast.
  float turn = 6.283 * chance.x + 7.0 * s, thick = l.x * (0.03 + 0.17 * chance.y) * high;
  vec3 p = up + ahead * (-cos(w)) * (length(b - a) * 0.5 + 0.34 * l.x * high);
  return normalize(p) * (1.0 + l.x * pow(high, 0.8) + thick * cos(turn)) + side * thick * sin(turn) + ahead * thick * 0.4 * sin(turn * 1.7);
}
void main() {
  int k = int(slot + 0.5);
  vec4 l = look[k];
  float s = position.x;
  vec3 p = arch(s, footA[k], footB[k], l), q = arch(s + 0.01, footA[k], footB[k], l);
  vec4 at = modelViewMatrix * vec4(p, 1.0);
  vec3 run = (modelViewMatrix * vec4(q, 1.0)).xyz - at.xyz;
  float pixel = -at.z / focal;                                  // km a pixel covers there
  float wide = radius * (l.w < 0.5 ? 0.0035 + 0.004 * chance.y : l.w < 1.5 ? 0.0016 : 0.004 + (0.03 + 0.07 * chance.z) * l.x * sin(PI_ * s));
  // Is the disk behind it?
  vec3 ray = normalize(p - eye);
  float t = -dot(eye, ray), miss = length(eye + ray * t);
  front = t > length(p - eye) ? 1.0 - smoothstep(0.985, 1.0, miss) : 0.0;
  if (l.w < 0.5) wide *= 1.0 + 2.5 * front;
  float shown = max(wide, 1.1 * pixel);
  at.xyz += normalize(cross(run, at.xyz) + 1e-9) * position.y * shown;
  along = vec2(s, position.y);
  strength = l.y * min(1.0, wide / shown);
  kind = l.w;
  seed = chance.w * 91.0 + slot * 7.0;
  gl_Position = l.y > 0.001 ? projectionMatrix * at : vec4(2.0, 2.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>
}`;
const threadFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 along;
varying float strength, front, kind, seed;
uniform float boil;
${noise}
void main() {
  #include <logdepthbuf_fragment>
  float a = exp(-3.0 * along.y * along.y) - 0.05;
  float knots = noise(vec3(along.x * 16.0 - boil * (kind > 1.5 ? 0.05 : 0.12), seed, 0.0)) * 0.65 + noise(vec3(along.x * 47.0 + boil * 0.1, seed, 3.0)) * 0.35;
  if (kind < 0.5) {
    float thread = a * strength;
    a = thread * smoothstep(0.22, 0.72, knots) * 0.55;
    // Seen against the disk they are dark threads (astronomers then call them filaments).
    float dark = thread * front * (0.5 + 0.5 * knots) * 0.13;
    gl_FragColor = vec4(vec3(1.0, 0.27, 0.16) * a * (1.0 - front) + vec3(0.42, 0.13, 0.02) * dark, dark);
  } else if (kind < 1.5) {
    a *= strength * (0.45 + 0.8 * knots) * 0.6;
    gl_FragColor = vec4(vec3(1.0, 0.80, 0.52) * a, 0.0);
  } else {
    a *= strength * smoothstep(0.15, 0.85, knots) * 0.42;
    gl_FragColor = vec4(vec3(1.0, 0.42, 0.24) * a, 0.0);
  }
}`;

const coronaVertex = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 ray;
void main() {
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  ray = at.xyz;
  gl_Position = projectionMatrix * at;
  #include <logdepthbuf_vertex>
}`;
const coronaFragment = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 ray;
uniform vec3 centre;       // from the eye, in its axes, in radii
uniform mat3 toLocal;      // the eye's axes → the Sun's
uniform float strength, flash;
${noise}
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(ray), q = d * dot(centre, d) - centre;   // the point of the line of sight nearest to the Sun's middle
  float b = length(q);
  vec3 n = toLocal * (q / b);
  float h = max(b - 1.0, 0.0);
  // Long streamers over the middle latitudes, short plumes at the poles.
  float broad = noise(n * 3.1 + 4.0), fine = noise(n * 13.0 + h * 0.5) * 0.6 + noise(n * 34.0 + h * 0.7) * 0.4;
  float polar = smoothstep(0.55, 0.95, abs(n.y));
  float reach = mix(0.45 + 1.1 * broad, 0.35, polar);
  float i = 0.42 * pow(b, -7.0) + 0.30 * reach * pow(b, -2.6);
  i *= 0.72 + 0.56 * mix(0.5, fine, smoothstep(0.0, 0.4, h));
  i *= 1.0 - smoothstep(${(CORONA * 0.5).toFixed(1)}, ${CORONA.toFixed(1)}, b);
  vec3 c = mix(vec3(1.0, 0.86, 0.66), vec3(0.80, 0.88, 1.0), smoothstep(0.0, 0.5, h)) * i * (1.0 + flash);
  c += vec3(1.0, 0.30, 0.18) * exp(-h / 0.0045) * 0.75;       // the chromosphere, about 3000 km
  gl_FragColor = vec4(c * strength, 1.0);
}`;

export class SunView {
  readonly mesh: Mesh;
  activity: SunActivity | null = null;
  /** Seen beside the disk: in the sky only while the Moon covers all of it. */
  beyond = true;
  private surface: ShaderMaterial;
  private threads: Mesh;
  private threadMaterial: ShaderMaterial;
  private corona: Mesh;
  private coronaMaterial: ShaderMaterial;
  private eye = { value: new Vector3() };
  private boil = { value: 0 };
  private days = NaN;
  private clock = 0;
  private reported = NaN;

  constructor(private radius: number, private group: Group, private spin: Group) {
    const four = (n: number) => ({ value: Array.from({ length: n }, () => new Vector4()) });
    const three = (n: number) => ({ value: Array.from({ length: n }, () => new Vector3()) });
    this.surface = new ShaderMaterial({ vertexShader: surfaceVertex, fragmentShader: surfaceFragment,
      uniforms: { eye: this.eye, boil: this.boil, spots: four(SPOTS), groups: four(GROUPS), flares: four(FLARES), spotCount: { value: 0 }, groupCount: { value: 0 } } });
    this.mesh = new Mesh(new SphereGeometry(1, 256, 128), this.surface);
    this.mesh.scale.setScalar(radius);

    const strip = new InstancedBufferGeometry(), at: number[] = [], index: number[] = [];
    for (let k = 0; k <= STEPS; k++) {
      at.push(k / STEPS, -1, 0, k / STEPS, 1, 0);
      if (k < STEPS) index.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
    }
    strip.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    strip.setIndex(index);
    const n = SLOTS * STRANDS, chances = new Float32Array(4 * n), slots = new Float32Array(n);
    let x = 1;
    for (let k = 0; k < 4 * n; k++) chances[k] = (x = (x * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < n; k++) slots[k] = Math.floor(k / STRANDS);
    strip.setAttribute('chance', new InstancedBufferAttribute(chances, 4));
    strip.setAttribute('slot', new InstancedBufferAttribute(slots, 1));
    strip.instanceCount = n;
    this.threadMaterial = new ShaderMaterial({ vertexShader: threadVertex, fragmentShader: threadFragment, side: DoubleSide, transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: { footA: three(SLOTS), footB: three(SLOTS), look: four(SLOTS), eye: this.eye, boil: this.boil, focal: { value: 1 }, radius: { value: radius } } });
    this.threads = new Mesh(strip as BufferGeometry, this.threadMaterial);
    this.threads.scale.setScalar(radius);
    this.threads.frustumCulled = false;
    this.threads.renderOrder = 4;

    this.coronaMaterial = new ShaderMaterial({ vertexShader: coronaVertex, fragmentShader: coronaFragment, blending: AdditiveBlending, transparent: true, depthWrite: false,
      uniforms: { centre: { value: new Vector3() }, toLocal: { value: new Matrix3() }, strength: { value: 1 }, flash: { value: 0 } } });
    this.corona = new Mesh(new PlaneGeometry(2, 2), this.coronaMaterial);
    this.corona.frustumCulled = false;
    this.corona.renderOrder = 3;
    spin.add(this.mesh, this.threads);
    group.add(this.corona);
  }

  /** pixels: the radius on the screen. */
  update(days: number, camera: PerspectiveCamera, focalPx: number, pixels: number) {
    const R = this.radius;
    // Granules live eight minutes: in real time they would stand still, at a day a second flicker. So: 1 to 5 minutes a second.
    const now = performance.now() / 1000, dt = Math.min(0.1, now - this.clock), run = Math.abs(days - this.days) * 1440;
    this.clock = now;
    if (run > 0) this.boil.value = (this.boil.value + Math.min(5 * dt, Math.max(dt, run))) % 5000;

    const away = camera.position.clone().sub(this.group.position), turned = this.spin.quaternion.clone().invert();
    this.eye.value.copy(away).applyQuaternion(turned).divideScalar(R);
    const near = pixels > 2;
    this.threads.visible = near && this.beyond;
    this.corona.visible = near && this.beyond;
    if (near && days !== this.reported) this.happen(this.reported = days);
    if (!near || !this.beyond) return;

    this.threadMaterial.uniforms.focal.value = focalPx;
    const d = this.eye.value.length();
    this.corona.quaternion.copy(camera.quaternion);
    // Seen from near, the edge stands out farther from the middle.
    this.corona.scale.setScalar(CORONA * R * Math.min(6, 1 / Math.sqrt(Math.max(0.02, 1 - 1 / (d * d)))));
    const u = this.coronaMaterial.uniforms;
    u.centre.value.copy(away).negate().applyQuaternion(camera.quaternion.clone().invert()).divideScalar(R);
    u.toLocal.value.setFromMatrix4(new Matrix4().makeRotationFromQuaternion(new Quaternion().multiplyQuaternions(turned, camera.quaternion)));
    u.strength.value = Math.min(1, (pixels - 2) / 10);
  }

  setActivity(a: SunActivity) {
    this.activity = a;
    this.reported = NaN;
  }

  /** Spots, prominences and flares of this moment → the shaders. */
  private happen(days: number) {
    this.days = days;
    // Body axes (x prime meridian, y 90° east, z north) → the sphere's (x, y north, z = −east).
    const put = (v: V3, out: Vector3 | Vector4) => { out.x = v[0]; out.y = v[2]; out.z = -v[1]; };
    const s = this.surface.uniforms, t = this.threadMaterial.uniforms;
    const groups = (this.activity?.groups(days) ?? []).sort((a, b) => b.area - a.area).slice(0, GROUPS);
    groups.forEach((g, k) => {
      put(onSun(g.lat, g.lon), s.groups.value[k]);
      s.groups.value[k].w = 0.03 + (g.extent * Math.PI) / 360;
    });
    s.groupCount.value = groups.length;
    const spots = groups.flatMap(spotsOf).sort((a, b) => b.radius - a.radius).slice(0, SPOTS);
    spots.forEach((p, k) => {
      put(p.dir, s.spots.value[k]);
      s.spots.value[k].w = p.radius;
    });
    s.spotCount.value = spots.length;

    for (let k = 0; k < PROMINENCES; k++) {
      const p = prominence(k, days);
      put(p.a, t.footA.value[k]);
      put(p.b, t.footB.value[k]);
      t.look.value[k].set(p.height, p.strength, 0.035, 0);
    }
    const flares = (this.activity?.flaresAt(days) ?? []).sort((a, b) => b.strength - a.strength);
    let flash = 0;
    for (let k = 0; k < FLARES; k++) {
      const loops = PROMINENCES + k, cloud = loops + FLARES, f = flares[k];
      if (!f) {
        s.flares.value[k].w = t.look.value[loops].y = t.look.value[cloud].y = 0;
        continue;
      }
      const l = flareLook(f, days), half = (l.size * 180) / Math.PI * 0.7;
      put(onSun(f.lat, f.lon), s.flares.value[k]);
      s.flares.value[k].w = l.flash * (0.8 + 0.5 * f.strength);
      flash = Math.max(flash, l.flash * 0.12 * f.strength);
      for (const slot of [loops, cloud]) {
        put(onSun(f.lat - half * 0.4, f.lon - half), t.footA.value[slot]);
        put(onSun(f.lat + half * 0.4, f.lon + half), t.footB.value[slot]);
      }
      t.look.value[loops].set(l.loopHeight, l.loops, 0, 1);
      t.look.value[cloud].set(l.cloudHeight, l.cloud, 0, 2);
    }
    this.coronaMaterial.uniforms.flash.value = flash;
  }
}
