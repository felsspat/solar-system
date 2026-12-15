// Spheres of the Sun, planets, moons and small bodies, with their real maps where they exist.
import {
  AdditiveBlending, CanvasTexture, Color, DoubleSide, Group, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, RedFormat, RingGeometry, SphereGeometry, RepeatWrapping, SRGBColorSpace, Sprite, SpriteMaterial, type Texture, TextureLoader,
  Vector3, type WebGLRenderer, type PerspectiveCamera,
} from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { daysFromDate } from '../astro/time';
import type { V3 } from '../astro/math';
import { MOON_KM, SHADOW_KM, SUN_KM } from '../astro/shadow';
import type { Body, SolarSystem } from '../astro/system';
import { frameQuaternion, relative } from './convert';
import { thinRings } from './rings';
import { SunView } from './sun';
import type { Aurora } from '../astro/aurora';
import { AuroraView } from './aurora';
import type { Lightning } from '../astro/lightning';
import { LightningView } from './lightning';
import type { Wind, WindDay } from '../astro/wind';
import { WindView } from './wind';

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
  /** The Sun: surface, prominences, flares and corona. */
  readonly sun?: SunView;
  private shadow?: ShadowUniforms;
  private nightUniform?: { value: Vector3 };
  /** The measured shape of a comet's nucleus or of Bennu: 0 not asked for, 1 asked for. */
  private shape = 0;
  private async loadShape(model: string) {
    this.shape = 1;
    const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    try {
      const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${import.meta.env.BASE_URL}models/${model}.glb`);
      gltf.scene.traverse(o => {
        if (!(o instanceof Mesh)) return;
        this.mesh.geometry = o.geometry; // with how much sky every place sees as its colour
        this.mesh.scale.setScalar(1);
        this.material.vertexColors = !!o.geometry.attributes.color;
        this.material.needsUpdate = true;
      });
    } catch (e) {
      console.warn('shape', model, e); // stays a ball
    } finally {
      draco.dispose();
    }
  }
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
    if (body.id === 'sun') {
      this.sun = new SunView(r, this.group, this.spin);
      this.mesh = this.sun.mesh;
    } else {
      this.mesh = new Mesh(sphere, this.material);
      this.mesh.scale.set(r, rp, r);
      this.spin.add(this.mesh);
    }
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
    const shape = this.body.comet?.nucleus?.model ?? this.body.shape;
    if (shape && !this.shape && this.pixels > 2) void this.loadShape(shape);
    if (this.glow) {
      // Glare of fixed apparent size, growing a bit as you come closer; never smaller than the disk.
      const s = Math.max(0.05, Math.min(1.2, this.pixels * 6 / focalPx));
      this.glow.scale.set(s, s, 1);
      // Up close the corona takes over.
      (this.glow.material as SpriteMaterial).opacity = this.sun ? Math.max(0.12, Math.min(1, 12 / this.pixels)) : 1;
    }
    this.sun?.update(system.days, camera, focalPx, this.pixels);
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
    if (this.aurora) {
      const toSun = sunRel.clone().sub(this.group.position).normalize().applyQuaternion(this.spin.quaternion.clone().invert());
      this.aurora.view.update(this.pixels > 25 && this.aurora.data.covers(system.days), toSun);
    }
    if (this.lightning) {
      const toSun = sunRel.clone().sub(this.group.position).normalize().applyQuaternion(this.spin.quaternion.clone().invert());
      // While the clouds of a whole day pass by: the flashes of that day, in step with them.
      const { data, view, day } = this.lightning, near = this.pixels > 25, ratio = this.renderer.getPixelRatio();
      view.update(near && data.covers(system.days) && !this.cloudGlow, toSun, focalPx, ratio, this.running);
      day?.at(system.days);
      day?.update(near && this.cloudGlow && system.days > data.day!.from && system.days < data.day!.to, toSun, focalPx, ratio, false);
    }
    if (this.wind) {
      const eye = camera.position.clone().sub(this.group.position).applyQuaternion(this.spin.quaternion.clone().invert());
      // With the clouds of a whole day the wind of that day, else the forecast for the hours around now.
      const { data, view } = this.wind, day = this.cloudGlow ? this.windDay : null;
      day?.set(system.days);
      view.source = day ?? data;
      const now = day ? day.covers(system.days) : !this.cloudGlow && data.covers(system.days);
      view.update(this.windOn && this.pixels > 25 && now, this.running, eye, r, camera.fov);
    }
    const want = sharpNeeded(this.pixels, this.renderer.getPixelRatio()) ? 2 : this.pixels > 1.5 ? 1 : 0;
    if (want > this.mapLevel) this.loadMaps(want);
    if (this.clouds && this.mapLevel > 0) {
      if (this.realCloudsFile) this.loadRealClouds();
      const today = this.cloudsSeen(system.days) != null || (this.cloudsAwaited && Math.abs(system.days - daysFromDate(Date.now())) < 1);
      if (want === 2 && this.cloudLevel === 1 && !today) this.loadGeneralClouds(2);
    }
  }

  private aurora: { data: Aurora; view: AuroraView } | null = null;
  /** The polar lights (scripts/build-aurora.mjs). */
  setAurora(data: Aurora) {
    this.aurora?.view.group.removeFromParent();
    this.aurora?.view.dispose();
    this.aurora = { data, view: new AuroraView(data, this.body.radiusEq!) };
    this.spin.add(this.aurora.view.group);
  }

  /** Does the clock run? */
  running = true;
  private lightning: { data: Lightning; view: LightningView; day: LightningView | null } | null = null;
  /** Lightning of the last hours (scripts/build-lightning.mjs). */
  setLightning(data: Lightning, pace: number) {
    for (const v of this.lightning ? [this.lightning.view, this.lightning.day] : []) {
      v?.points.removeFromParent();
      v?.dispose();
    }
    const make = (l: Lightning, p?: number) => new LightningView(l, this.body.radiusEq!, this.body.radiusPolar ?? this.body.radiusEq!, p);
    this.lightning = { data, view: make(data), day: data.day && make(data.day, pace) };
    this.spin.add(this.lightning.view.points);
    if (this.lightning.day) this.spin.add(this.lightning.day.points);
  }

  /** Is the wind wanted? */
  windOn = false;
  /** The wind of the day before, once loaded. */
  windDay: WindDay | null = null;
  private wind: { data: Wind; view: WindView } | null = null;
  /** The wind of the next hours (scripts/build-wind.mjs); count: threads drawn at a time. */
  setWind(data: Wind, count: number) {
    this.wind?.view.lines.removeFromParent();
    this.wind?.view.dispose();
    this.wind = { data, view: new WindView(data, this.body.radiusEq!, this.body.radiusPolar ?? this.body.radiusEq!, count) };
    this.spin.add(this.wind.view.lines);
  }

  /** The real clouds (scripts/build-clouds.mjs): a map and the time it shows, days since J2000. */
  setClouds(url: string, time: number) {
    if (time !== this.cloudsTime) this.realCloudsFile = { url, time };
  }
  /** There are none (no picture, no connection): then the general map. */
  noClouds() {
    this.cloudsAwaited = false;
  }
  /** Still on their way: until then the sharp general map is not loaded in vain. */
  private cloudsAwaited = true;
  /** Known but not loaded: only when the Earth comes into view. */
  private realCloudsFile: { url: string; time: number } | null = null;
  private loadRealClouds() {
    const { url, time } = this.realCloudsFile!;
    this.realCloudsFile = null;
    loadTexture(url, this.renderer, t => {
      t.colorSpace = '';
      this.realClouds?.dispose();
      this.realClouds = t;
      this.cloudsTime = time;
      this.cloudsAwaited = false;
    }, undefined, () => this.noClouds());
  }
  /** The clouds of the last hours, oldest first (loaded on request). */
  private hours: { time: number; map: Texture }[] = [];
  private hoursOf = '';
  private cloudBlend = { nextClouds: { value: null as Texture | null }, cloudShare: { value: 0 }, cloudGlow: { value: 0 } };

  /** Loads them all, done(n) after each; false if one is missing. */
  loadCloudHours(list: { url: string; time: number }[], done: (n: number) => void): Promise<boolean> {
    const key = list.map(x => x.url).join();
    if (this.hoursOf === key) return Promise.resolve(true);
    // Asked again while they are on their way: the same loading, not a second one.
    if (this.hoursLoading?.key !== key) this.hoursLoading = { key, done: this.fetchCloudHours(list, key, n => this.hoursLoading?.key === key && this.hoursLoading.say(n)), say: done };
    else this.hoursLoading.say = done;
    const loading = this.hoursLoading;
    return loading.done.finally(() => { if (this.hoursLoading === loading) this.hoursLoading = null; });
  }
  private hoursLoading: { key: string; done: Promise<boolean>; say: (n: number) => void } | null = null;
  private async fetchCloudHours(list: { url: string; time: number }[], key: string, done: (n: number) => void): Promise<boolean> {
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
  get cloudGlow() {
    return this.cloudBlend.cloudGlow.value > 0;
  }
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

  /** Asks for the sharp maps now, e.g. when the body is chosen: they are there when the flight arrives. */
  preload() {
    if (this.mapLevel < 2) this.loadMaps(2);
    if (this.realCloudsFile) this.loadRealClouds();
  }

  /** Level of the map shown in each place: a small one that comes late must not replace the sharp one. */
  private shown: Record<string, number> = {};
  private loadMap(place: string, file: string, level: number, use: (t: Texture) => void, old: () => Texture | null | undefined) {
    loadTexture(`${TEXTURE_BASE}${file}${level === 1 ? '-small' : ''}.jpg`, this.renderer, t => {
      if ((this.shown[place] ?? 0) >= level) return t.dispose();
      this.shown[place] = level;
      const before = old();
      use(t);
      before?.dispose();
    });
  }

  private loadMaps(level: number) {
    // Straight to the sharp maps: the small ones too, they are there at once.
    if (level === 2 && this.mapLevel === 0) this.loadMaps(1);
    this.mapLevel = level;
    const id = this.sun ? undefined : this.body.texture, m = this.material;
    if (id) {
      // Venus: the clouds are what you would see.
      const mapId = id === 'venus' ? 'venus-atmosphere' : id;
      this.loadMap('map', mapId, level, t => {
        m.map = t;
        if (CENTRE_180.has(mapId)) {
          t.wrapS = RepeatWrapping;
          t.offset.x = 0.5;
        }
        m.color.set(this.body.kind === 'star' ? new Color(1.15, 1.05, 0.95) : 0xffffff);
        m.needsUpdate = true;
      }, () => m.map);
    }
    if (this.body.id === 'earth') {
      const earth = m as MeshStandardMaterial;
      this.loadMap('night', 'earth-night', level, t => { earth.emissiveMap = t; m.needsUpdate = true; }, () => earth.emissiveMap);
      if (level === 1) this.loadGeneralClouds(1);
    }
    if (this.ringMaterial && level === 2) {
      loadTexture(`${TEXTURE_BASE}${this.ringTexture}.png`, this.renderer, t => { this.ringMaterial!.map = t; this.ringMaterial!.needsUpdate = true; });
    }
  }

  private cloudLevel = 0;
  /** The general cloud map. The sharp one (9 MB) only when it is really shown, not the clouds of today. */
  private loadGeneralClouds(level: number) {
    this.cloudLevel = level;
    this.loadMap('clouds', 'earth-clouds', level, t => {
      const cm = this.clouds!.material as MeshStandardMaterial;
      t.colorSpace = '';
      this.generalClouds = t;
      if (!cm.alphaMap) {
        cm.alphaMap = t;
        cm.needsUpdate = true;
      }
      this.clouds!.visible = true;
    }, () => this.generalClouds);
  }
}

/**
 * Maps with longitude 180° in the middle instead of 0°. From the USGS files themselves (centre of the projection); the maps of
 * Saturn's moons and Ceres by craters of known place (Herschel, Odysseus, Occator). Triton, Charon, Vesta and Io have 0°.
 */
export const CENTRE_180 = new Set(['europa', 'ganymede', 'callisto', 'mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus', 'pluto', 'ceres', 'bennu']);

/** The small maps are 1024 px around the body, so in the middle of its disk they are sharp up to a radius of 1024 / 2π px. */
export const sharpNeeded = (radiusPx: number, pixelRatio: number) => radiusPx * pixelRatio > 1024 / (2 * Math.PI);

export function loadTexture(url: string, renderer: WebGLRenderer, done: (t: Texture) => void, mostTouch = 4096, failed?: () => void) {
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
  }, undefined, () => {
    console.warn('texture failed', url);
    failed?.();
  });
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
