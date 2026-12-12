// Spheres of the Sun, planets, moons and small bodies, with their real maps where they exist.
import {
  AdditiveBlending, CanvasTexture, Color, DoubleSide, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, RedFormat, RingGeometry, SphereGeometry, RepeatWrapping, SRGBColorSpace, Sprite, SpriteMaterial, type Texture, TextureLoader,
  Vector3, type WebGLRenderer, type PerspectiveCamera,
} from 'three';
import type { V3 } from '../astro/math';
import { MOON_KM, SHADOW_KM, SUN_KM } from '../astro/shadow';
import type { Body, SolarSystem } from '../astro/system';
import { frameQuaternion, relative } from './convert';
import { thinRings } from './rings';

export const TEXTURE_BASE = `${import.meta.env.BASE_URL}textures/`;

const KIND_COLOR: Record<string, number> = {
  moon: 0x9a948c, asteroid: 0x8a7f73, trojan: 0x7d6f63, centaur: 0x9c8574, tno: 0xb4a090, dwarf: 0xb4a090, planet: 0xaaaaaa,
  hypothetical: 0x9c8cb8, comet: 0x5a5450,
};

/**
 * The shadow of one body on another: every point of the surface gets the share of sunlight it would see past the other's
 * disk. Distances in km from the camera. glow: light bent around the Earth by its air, which reddens the eclipsed Moon.
 */
interface ShadowUniforms { shadowSun: { value: Vector3 }; shadowBall: { value: Vector3 }; shadowRadius: { value: number }; shadowGlow: { value: Color } }

function castShadow(material: MeshStandardMaterial, uniforms: ShadowUniforms) {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 shadowSun; uniform vec3 shadowBall; uniform float shadowRadius; uniform vec3 shadowGlow;
float sunShare(vec3 p) {
  vec3 a = shadowSun - p, b = shadowBall - p;
  float da = length(a), db = length(b);
  if (dot(a, b) <= 0.0 || db > da) return 1.0;
  float s = ${SUN_KM.toFixed(1)} / da, m = shadowRadius / db, d = length(cross(a / da, b / db));
  if (d >= s + m) return 1.0;
  if (d <= abs(m - s)) return m >= s ? 0.0 : 1.0 - m * m / (s * s);
  float u = acos(clamp((d * d + s * s - m * m) / (2.0 * d * s), -1.0, 1.0)), v = acos(clamp((d * d + m * m - s * s) / (2.0 * d * m), -1.0, 1.0));
  return 1.0 - (s * s * (u - sin(2.0 * u) / 2.0) + m * m * (v - sin(2.0 * v) / 2.0)) / (PI * s * s);
}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
vec3 sunLeft = mix(shadowGlow, vec3(1.0), sunShare(-vViewPosition));
reflectedLight.directDiffuse *= sunLeft; reflectedLight.directSpecular *= sunLeft;`);
  };
  material.customProgramCacheKey = () => key + '|shadow';
}

const loader = new TextureLoader();
const sphere = new SphereGeometry(1, 96, 48);

export class BodyView {
  readonly group = new Group();
  /** Turned with the body: x to the prime meridian, y to the north pole. Holds the sphere and the rings. */
  /** Turns with the body: things fixed on its surface go in here (local axes: x prime meridian, y north). */
  readonly spin = new Group();
  readonly mesh: Mesh;
  readonly material: MeshStandardMaterial | MeshBasicMaterial;
  private clouds?: Mesh;
  private glow?: Sprite;
  private shadow?: ShadowUniforms;
  private nightUniform?: { value: Vector3 };
  /** 0: none, 1: small map, 2: large map. */
  private mapLevel = 0;
  /** Screen radius in pixels, last frame. */
  pixels = 0;

  constructor(readonly body: Body, private renderer: WebGLRenderer) {
    const r = body.radiusEq ?? body.radius ?? 1;
    const rp = body.radiusPolar ?? r;
    if (body.kind === 'star') {
      this.material = new MeshBasicMaterial({ color: new Color(1.0, 0.95, 0.85) });
      this.glow = new Sprite(new SpriteMaterial({ map: glowTexture(), blending: AdditiveBlending, depthWrite: false, transparent: true,
        sizeAttenuation: false, color: new Color(1, 0.9, 0.7) }));
      this.glow.renderOrder = 2;
      this.group.add(this.glow);
    } else {
      this.material = new MeshStandardMaterial({ color: body.texture ? 0xffffff : KIND_COLOR[body.kind] ?? 0x999999,
        roughness: 1, metalness: 0 });
    }
    this.mesh = new Mesh(sphere, this.material);
    this.mesh.scale.set(r, rp, r);
    this.spin.add(this.mesh);
    this.group.add(this.spin);
    if (body.id === 'earth') this.setupEarth(r);
    // Eclipses: the Moon's shadow on the Earth, the Earth's on the Moon.
    if (body.id === 'earth' || body.id === 'moon') {
      this.shadow = { shadowSun: { value: new Vector3() }, shadowBall: { value: new Vector3() },
        shadowRadius: { value: body.id === 'earth' ? MOON_KM : SHADOW_KM },
        shadowGlow: { value: body.id === 'earth' ? new Color(0.004, 0.004, 0.005) : new Color(0.26, 0.065, 0.025) } };
      castShadow(this.material as MeshStandardMaterial, this.shadow);
      if (this.clouds) castShadow(this.clouds.material as MeshStandardMaterial, this.shadow);
    }
    if (body.rings) this.setupRings(body.rings.inner, body.rings.outer, body.rings.texture);
    const thin = thinRings(body.id);
    if (thin) this.spin.add(thin);
  }

  private setupEarth(r: number) {
    const m = this.material as MeshStandardMaterial;
    m.emissive = new Color(1.0, 0.85, 0.6);
    m.emissiveIntensity = 1.2;
    const sunDir = { value: new Vector3(1, 0, 0) };
    this.nightUniform = sunDir;
    m.onBeforeCompile = shader => {
      shader.uniforms.sunDirView = sunDir;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 sunDirView;')
        .replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n totalEmissiveRadiance *= smoothstep(0.1, -0.15, dot(normal, sunDirView));');
    };
    const clouds = new Mesh(sphere, new MeshStandardMaterial({ color: 0xffffff, transparent: true, roughness: 1, metalness: 0,
      depthWrite: false }));
    // Two cloud maps, one fading into the other; glow: some light of their own, so that they can be followed through the night.
    const own = clouds.material as MeshStandardMaterial;
    own.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.cloudBlend);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D nextClouds;\nuniform float cloudShare;\nuniform float cloudGlow;')
        .replace('#include <alphamap_fragment>', `#ifdef USE_ALPHAMAP
          diffuseColor.a *= mix(texture2D(alphaMap, vAlphaMapUv).r, texture2D(nextClouds, vAlphaMapUv).r, cloudShare);
        #endif`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * cloudGlow;');
    };
    clouds.scale.set(r * 1.003, (this.body.radiusPolar ?? r) * 1.003, r * 1.003);
    clouds.visible = false;
    this.clouds = clouds;
    this.mesh.add(clouds);
    clouds.scale.divide(this.mesh.scale);
  }

  private setupRings(inner: number, outer: number, texture: string) {
    const geo = new RingGeometry(inner, outer, 256, 1);
    // u along the radius: the ring map is a strip from the inner to the outer edge.
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let k = 0; k < pos.count; k++) {
      const r = Math.hypot(pos.getX(k), pos.getY(k));
      uv.setXY(k, (r - inner) / (outer - inner), 0.5);
    }
    // Ice rings scatter light forward and back, they are far from a matt surface: unlit, a little dimmed.
    const mat = new MeshBasicMaterial({ side: DoubleSide, transparent: true, depthWrite: false, color: new Color(0.75, 0.72, 0.68) });
    loadTexture(`${TEXTURE_BASE}${texture}-small.png`, this.renderer, t => { mat.map = t; mat.needsUpdate = true; });
    const ring = new Mesh(geo, mat);
    ring.rotation.x = -Math.PI / 2; // RingGeometry lies in xy; the equator is the local xz plane
    ring.renderOrder = 1;
    this.spin.add(ring);
    this.ringMaterial = mat;
    this.ringTexture = texture;
  }
  private ringMaterial?: MeshBasicMaterial;
  private ringTexture?: string;

  /** Places and turns the body; loads maps as it grows on screen. */
  update(system: SolarSystem, origin: V3, camera: PerspectiveCamera, focalPx: number, sunRel: Vector3) {
    const p = system.pos[this.body.index];
    relative(p, origin, this.group.position);
    const dist = this.group.position.distanceTo(camera.position);
    const r = this.body.radiusEq ?? this.body.radius ?? 1;
    this.pixels = (r / Math.max(dist, 1e-9)) * focalPx;
    this.group.visible = this.pixels > 0.2 || this.body.kind === 'star';
    if (!this.group.visible) return;
    frameQuaternion(system.frame(this.body), this.spin.quaternion);
    if (this.glow) {
      // Glare of fixed apparent size, growing a bit as you come closer; never smaller than the disk.
      const s = Math.max(0.05, Math.min(1.2, this.pixels * 6 / focalPx));
      this.glow.scale.set(s, s, 1);
    }
    if (this.nightUniform) {
      const toSun = sunRel.clone().sub(this.group.position).normalize();
      this.nightUniform.value.copy(toSun.transformDirection(camera.matrixWorldInverse));
    }
    if (this.shadow) {
      const other = system.pos[system.get(this.body.id === 'earth' ? 'moon' : 'earth')!.index];
      relative(other, origin, this.shadow.shadowBall.value).applyMatrix4(camera.matrixWorldInverse);
      this.shadow.shadowSun.value.copy(sunRel).applyMatrix4(camera.matrixWorldInverse);
    }
    if (this.clouds && this.generalClouds) {
      const cm = this.clouds.material as MeshStandardMaterial;
      const h = this.hourAt(system.days);
      cm.alphaMap = h ? h.a.map : this.realCloudsAt(system.days) ? this.realClouds! : this.generalClouds;
      this.cloudBlend.nextClouds.value = h ? h.b.map : cm.alphaMap;
      this.cloudBlend.cloudShare.value = h ? h.share : 0;
    }
    const want = this.pixels > 300 ? 2 : this.pixels > 1.5 ? 1 : 0;
    if (want > this.mapLevel) this.loadMaps(want);
  }

  /** The real clouds (scripts/build-clouds.mjs): a map and the time it shows, days since J2000. */
  setClouds(url: string, time: number) {
    if (time === this.cloudsTime) return;
    loadTexture(url, this.renderer, t => {
      t.colorSpace = '';
      this.realClouds?.dispose();
      this.realClouds = t;
      this.cloudsTime = time;
    });
  }
  /** The clouds of the last hours, oldest first (loaded on request). */
  private hours: { time: number; map: Texture }[] = [];
  private hoursOf = '';
  private cloudBlend = { nextClouds: { value: null as Texture | null }, cloudShare: { value: 0 }, cloudGlow: { value: 0 } };

  /** Loads them all, done(n) after each; false if one is missing. */
  async loadCloudHours(list: { url: string; time: number }[], done: (n: number) => void): Promise<boolean> {
    const key = list.map(x => x.url).join();
    if (this.hoursOf === key) return true;
    const maps: Texture[] = [];
    try {
      for (let k = 0; k < list.length; k += 5) {
        maps.push(...await Promise.all(list.slice(k, k + 5).map(x => loader.loadAsync(x.url))));
        done(maps.length);
      }
    } catch {
      for (const m of maps) m.dispose();
      return false;
    }
    for (const m of maps) {
      m.format = RedFormat; // a quarter of the memory
      m.minFilter = LinearMipmapLinearFilter;
      this.renderer.initTexture(m);
    }
    for (const x of this.hours) x.map.dispose();
    this.hours = list.map((x, k) => ({ time: x.time, map: maps[k] }));
    this.hoursOf = key;
    return true;
  }

  /** Clouds lit a little on the night side (while they are played). */
  set cloudGlow(on: boolean) {
    this.cloudBlend.cloudGlow.value = on ? 0.09 : 0;
  }

  /** The two pictures around a time and how far it is from the first to the second, if they are loaded. */
  private hourAt(days: number) {
    const h = this.hours, n = h.length;
    if (n < 2 || days < h[0].time || days >= h[n - 1].time) return null;
    const k = h.findIndex(x => x.time > days);
    return { a: h[k - 1], b: h[k], share: (days - h[k - 1].time) / (h[k].time - h[k - 1].time) };
  }

  /** Time of the real clouds shown at a time, null: the general map. */
  cloudsSeen(days: number): number | null {
    const h = this.hourAt(days);
    return h ? (h.share < 0.5 ? h.a.time : h.b.time) : this.realCloudsAt(days) ? this.cloudsTime : null;
  }

  private generalClouds?: Texture;
  private realClouds?: Texture;
  private cloudsTime = NaN;

  /** The weather of one hour says nothing about another day: then the general cloud map. */
  realCloudsAt(days: number): boolean {
    return !!this.realClouds && Math.abs(days - this.cloudsTime) < 1;
  }

  private loadMaps(level: number) {
    this.mapLevel = level;
    const id = this.body.texture;
    const suffix = level === 1 ? '-small' : '';
    if (id) {
      // Venus: the clouds are what you would see.
      const mapId = id === 'venus' ? 'venus-atmosphere' : id;
      loadTexture(`${TEXTURE_BASE}${mapId}${suffix}.jpg`, this.renderer, t => {
        this.material.map = t;
        if (CENTRE_180.has(mapId)) {
          t.wrapS = RepeatWrapping;
          t.offset.x = 0.5;
        }
        this.material.color.set(this.body.kind === 'star' ? new Color(1.15, 1.05, 0.95) : 0xffffff);
        this.material.needsUpdate = true;
      });
    }
    if (this.body.id === 'earth') {
      const m = this.material as MeshStandardMaterial;
      loadTexture(`${TEXTURE_BASE}earth-night${suffix}.jpg`, this.renderer, t => { m.emissiveMap = t; m.needsUpdate = true; });
      loadTexture(`${TEXTURE_BASE}earth-clouds${suffix}.jpg`, this.renderer, t => {
        const cm = this.clouds!.material as MeshStandardMaterial;
        t.colorSpace = '';
        this.generalClouds = t;
        cm.alphaMap ??= t;
        cm.needsUpdate = true;
        this.clouds!.visible = true;
      });
    }
    if (this.ringMaterial && level === 2) {
      loadTexture(`${TEXTURE_BASE}${this.ringTexture}.png`, this.renderer, t => { this.ringMaterial!.map = t; this.ringMaterial!.needsUpdate = true; });
    }
  }
}

/**
 * Maps with longitude 180° in the middle instead of 0°. From the USGS files themselves (centre of the projection); the maps of
 * Saturn's moons and Ceres by craters of known place (Herschel, Odysseus, Occator). Triton, Charon, Vesta and Io have 0°.
 */
const CENTRE_180 = new Set(['europa', 'ganymede', 'callisto', 'mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus', 'pluto', 'ceres']);

export function loadTexture(url: string, renderer: WebGLRenderer, done: (t: Texture) => void, mostTouch = 4096) {
  // The largest maps (8192 px) take 170 MB each: too much for phones, and some cannot show them at all.
  const most = Math.min(renderer.capabilities.maxTextureSize, window.matchMedia('(pointer: coarse)').matches ? mostTouch : Infinity);
  loader.load(url, (t: Texture) => {
    const image = t.image as HTMLImageElement;
    if (image.width > most) {
      const c = document.createElement('canvas');
      c.width = most;
      c.height = Math.round((image.height * most) / image.width);
      c.getContext('2d')!.drawImage(image, 0, 0, c.width, c.height);
      t.dispose();
      t = new CanvasTexture(c);
    }
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.minFilter = LinearMipmapLinearFilter;
    done(t);
  }, undefined, () => console.warn('texture failed', url));
}

let glow: CanvasTexture | null = null;
export function glowTexture(): CanvasTexture {
  if (glow) return glow;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.08, 'rgba(255,240,210,0.9)');
  grad.addColorStop(0.25, 'rgba(255,200,140,0.25)');
  grad.addColorStop(1, 'rgba(255,180,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  glow = new CanvasTexture(c);
  glow.colorSpace = SRGBColorSpace;
  return glow;
}
