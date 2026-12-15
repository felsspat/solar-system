// The 3D view: scene, camera flights, per-frame update of bodies, orbits, stars and labels.
// Floating origin: the focused thing sits at (0, 0, 0); everything is placed relative to it in f64 first.
import {
  ACESFilmicToneMapping, AmbientLight, BufferAttribute, BufferGeometry, Line, LineBasicMaterial, PerspectiveCamera, PointLight, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { type ArcEnd, apart, arc, carried, pushOut, litYaw } from '../astro/arc';
import type { DemoId } from '../astro/flight';
import { exoPosition, planetRadius, starPosKm } from '../astro/exo';
import { AU_KM, LY_KM, PC_LY, type V3, add, cross, dot, eclipticFromEquatorial, equatorialDirection, length, normalize, scale, sub } from '../astro/math';
import { lang as currentLang, t } from '../i18n';
import type { Belt } from '../astro/belt';
import { USUAL_SATELLITE, apparentMagnitude, satelliteMagnitude } from '../astro/magnitude';
import { cometMagnitude } from '../astro/comets';
import { type ShowerNow, fromEye, showerOf, showersNow } from '../astro/meteors';
import { type Look, altAzOf, turned } from '../astro/compass';
import { type Way, enu, levelLook, wayTo } from '../astro/way';
import type { Compass } from '../compass';
import { ellipse, elementsAt, pointOnEllipse, referencePlane } from '../astro/orbit';
import { AT_LAGRANGE } from '../astro/lagrange';
import { fromAxes, type SampledPath, turningAxes, turningPath } from '../astro/paths';
import { onGround, type RoverData, surfacePoint } from '../astro/rovers';
import { type Observer, type Place, type SkyNow, altAz, artificialFromSqm, direction, observer, separation, skyNow } from '../astro/sky';
import { PER_REVOLUTION, curve } from '../astro/spacecraft';
import type { Body, Frame, SolarSystem } from '../astro/system';
import type { Aurora } from '../astro/aurora';
import type { Lightning } from '../astro/lightning';
import type { Wind, WindDay } from '../astro/wind';
import { AFTER, type Flare, type SunActivity, onSun } from '../astro/sun';
import { J2000_JD, daysFromDate } from '../astro/time';
import type { ExoplanetData, StarData } from '../data/types';
import { arrivalDistance, bodyName, flybyNow, type Target, targetKey, targetPosition, targetRadius } from '../targets';
import { MilkyWay } from './background';
import { BodyView, TEXTURE_BASE, sharpNeeded } from './bodies';
import { BeltView } from './belt';
import { FlightView } from './flight';
import { TripView } from './trips';
import { type TripId, isTrip } from '../astro/trips';
import { CometOrbit, CometTail } from './comets';
import { LagrangeLines } from './lagrange';
import { relative, toThree } from './convert';
import { CRAFT_MODELS, ModelView, bestSide, modelDistance } from './models';
import { OrbitCamera, anglesOf } from './controls';
import { ExoSystemView } from './exosystem';
import { type LabelItem, Labels } from './labels';
import { OrbitLine, PathLine } from './orbits';
import { type Site, SitePatch, TRACK_LIFT } from './sites';
import { StarField } from './stars';
import { MeteorShow, StreamView } from './meteors';
import { type Constellation, SkyView } from './sky';

export interface Settings {
  orbits: boolean;
  labels: boolean;
  moons: boolean;
  small: boolean;
  stars: boolean;
  milkyWay: boolean;
  hypothetical: boolean;
  constellations: boolean;
  spacecraft: boolean;
  comets: boolean;
  belt: boolean;
  lagrange: boolean;
  wind: boolean;
}

/** Looking at the sky from a place on Earth. */
export interface SkyState {
  place: Place;
  /** Measured or chosen zenith sky brightness (mag/arcsec²) on a dark, moonless night. */
  sqm: number;
  /** Compare: the same sky without artificial light. */
  natural: boolean;
}

export interface SkyStats {
  now: SkyNow;
  zenithLimit: number;
  zenithMag: number;
  starsUp: number;
  starsSeen: number;
  milkyWay: number;
  constellations: { c: Constellation; seen: number; up: number }[];
}

/** A day of clouds in so many seconds, then a rest at the newest picture. */
const PLAY_S = 18, REST_S = 2.5;
/** Seconds for a flare of about two hours. */
const FLARE_S = 26;
/** A mission around a planet: so many days of its path back and ahead (all of it would be a ball of yarn). */
const ORBITS_SHOWN = [150, 40], AT_COMET = [30, 10];
/** Nearer than this (km) a spacecraft is shown as its model. */
const MODEL_NEAR = 5;
const PLANET_IDS = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const COMPASS: [number, string][] = [[0, 'N'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']];

const KIND_LABEL_COLOR: Record<string, string> = {
  star: '#ffd27a', planet: '#cfe3ff', dwarf: '#e8cfa8', moon: '#b8b8b8', asteroid: '#c7b29a', trojan: '#c7b29a',
  centaur: '#c7b29a', tno: '#d9c2a8', hypothetical: '#d6a8ff', spacecraft: '#7fe0ff', lagrange: '#b9f0a0', comet: '#9ff0e0',
};
const KIND_ORBIT_COLOR: Record<string, number> = {
  planet: 0x5d8fd6, dwarf: 0xc09a6b, moon: 0x8a8a8a, asteroid: 0x8c7660, trojan: 0x8c7660, centaur: 0x8c7660, tno: 0x9c8a74,
  hypothetical: 0xb27cff,
};
const SMALL = new Set(['asteroid', 'trojan', 'centaur', 'tno']);

interface Flight {
  from: V3 | Target;
  to: Target;
  t: number;
  duration: number;
  d0: number;
  d1: number;
  hump: number;
  /** Turns the view on the way, to arrive at the day side: yaw and pitch before, yaw at the end. */
  turn?: { from: [number, number]; yaw: number } | null;
  /** Near a planet: around it. Start (relative to its centre), and the direction the flight ends with (null: straight above). */
  around?: { planet: Body; start: ArcEnd; end: V3 | null };
}

/** Distance of the ground from the planet's centre: at a rover its own place, else the equator's radius. */
const groundHeight = (look: V3, planet: Body) => {
  const r = length(look);
  return r > (planet.radiusEq ?? planet.radius!) * 0.98 && r < (planet.radiusEq ?? planet.radius!) * 1.001 ? r : (planet.radiusEq ?? planet.radius!);
};

/** The way to what the arrow leads to, in this very frame. */
export interface WayNow extends Way {
  alt: number;
  az: number;
  /** Where the view looks, and where the goal is, on the screen (px); spot null: behind. */
  middle: { x: number; y: number };
  spot: { x: number; y: number } | null;
  /** Degrees from the Sun. */
  sun: number;
  /** Planets: how bright, and the faintest star one could see there. */
  mag: number | null;
  limit: number;
}

export const DEFAULT_SETTINGS: Settings = { orbits: true, labels: true, moons: true, small: true, stars: true, milkyWay: true, hypothetical: true,
  constellations: true, spacecraft: true, comets: true, belt: true, lagrange: false, wind: false };

export class App {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 1, 1e21);
  readonly controls: OrbitCamera;
  readonly labels: Labels;
  readonly bodyViews: BodyView[] = [];
  private orbitLines = new Map<Body, OrbitLine>();
  private sunLight = new PointLight(0xffffff, 3.2, 0, 0);
  private milkyWay: MilkyWay;
  private starField: StarField | null = null;
  stars: StarData[] = [];
  private exo: ExoSystemView | null = null;
  private flight: Flight | null = null;
  /** The planet under the chosen rover as it was turned in the last frame: the view turns along with it. */
  private ground: { planet: Body; frame: Frame } | null = null;
  /** Point looked at, relative to the planet a flight goes around. */
  private aroundLook: V3 = [0, 0, 0];
  focus: Target;
  origin: V3 = [0, 0, 0];
  days = daysFromDate(Date.now());
  /** Simulated days per real second; 1/86400 = real time. */
  rate = 1 / 86400;
  paused = false;
  settings: Settings;
  private last = performance.now();
  private focalPx = 1;
  private listeners: { focus: ((t: Target) => void)[] } = { focus: [] };
  private roverTracks: Line[] = [];
  private sites: { view: BodyView; patches: SitePatch[] }[] = [];
  /** Paths of spacecraft, and those around Sun–Earth L1 and L2 in the frame that turns with the Earth. */
  private paths = new Map<string, PathLine>();
  /** 3D models asked for so far. */
  private models = new Map<Body, ModelView>();
  private comets: { body: Body; orbit: CometOrbit; tail: CometTail }[] = [];
  private belt: BeltView | null = null;
  private turningPaths = new Map<Body, SampledPath>();
  /** Day the satellite elements were fetched (ISO date), once loaded. */
  spacecraftFetched = '';
  /** Set while looking from the ground. */
  sky: SkyState | null = null;
  skyView: SkyView | null = null;
  skyStats: SkyStats | null = null;
  /** Showers of the moment in the sky, and whether more meteors than real ones are shown. */
  showers: ShowerNow[] = [];
  manyMeteors = true;
  private meteors = new MeteorShow();
  /** The dust of a shower around the Sun. */
  stream: StreamView | null = null;
  private skyComputed = 0;
  private spaceFov = 50;
  /** Pixels per CSS pixel: less than the screen's when the device cannot keep up. */
  private ratio = 1;
  private slow = { time: 0, frames: 0 };
  /** What panels cover at the bottom and on the right (px): the middle of the picture moves away by half of it. */
  private covered = { bottom: 0, right: 0 };

  constructor(readonly system: SolarSystem, container: HTMLElement, labelCanvas: HTMLCanvasElement) {
    // Keeping the drawing costs phones a copy of every picture; only the headless Chrome of tools/screenshot.sh needs it
    // (without it the screenshot never comes).
    this.renderer = new WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance',
      preserveDrawingBuffer: navigator.userAgent.includes('Headless') });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.ratio = this.fullRatio();
    this.renderer.setPixelRatio(this.ratio);
    container.appendChild(this.renderer.domElement);
    this.controls = new OrbitCamera(this.camera, this.renderer.domElement);
    this.labels = new Labels(labelCanvas);
    this.settings = { ...DEFAULT_SETTINGS,
      ...JSON.parse(localStorage.getItem('settings') ?? '{}') };

    this.scene.add(this.sunLight, new AmbientLight(0xffffff, 0.015));
    this.milkyWay = new MilkyWay(`${TEXTURE_BASE}milky-way-small.jpg`);
    this.scene.add(this.milkyWay.mesh);
    this.addSpheres(system.bodies);
    for (const b of system.bodies) {
      if (!b.orbit) continue;
      const line = new OrbitLine(KIND_ORBIT_COLOR[b.kind] ?? 0x888888);
      this.orbitLines.set(b, line);
      this.scene.add(line.line);
    }
    this.focus = { type: 'body', body: system.get('sun')! };
    this.controls.setDistance(12 * AU_KM);
    this.controls.pitch = 0.6;

    this.renderer.domElement.addEventListener('pointerup', e => {
      // A finger wobbles more than a mouse and covers what it points at.
      const finger = e.pointerType === 'touch';
      if (this.controls.dragged > (finger ? 12 : 5)) return;
      document.body.classList.remove('side-open');
      const r = this.renderer.domElement.getBoundingClientRect();
      const t = this.labels.pick(e.clientX - r.left, e.clientY - r.top, finger ? 16 : 4);
      if (t) this.setFocus(t, !!this.sky);
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private addSpheres(bodies: Body[]) {
    for (const b of bodies) {
      if (b.radius == null && b.kind !== 'star') continue;
      const v = new BodyView(b, this.renderer);
      this.bodyViews.push(v);
      this.scene.add(v.group);
    }
  }

  /** Nuclei, orbits and tails of the comets (loaded after the start). */
  addComets() {
    const comets = this.system.bodies.filter(b => b.comet);
    this.addSpheres(comets);
    for (const body of comets) {
      const orbit = new CometOrbit(0x3f9c90), tail = new CometTail(body);
      this.comets.push({ body, orbit, tail });
      this.scene.add(orbit.line, tail.points);
    }
  }

  /** The cloud of asteroids (loaded after the start). */
  setBelt(belt: Belt) {
    this.belt = new BeltView(belt);
    this.scene.add(this.belt.points);
  }

  private updateBelt() {
    // A map of the whole region: gone when close to something, thinner from far away, where the points crowd.
    const au = this.controls.distance / AU_KM;
    const near = Math.min(1, Math.max(0, Math.log10(au / 0.2)));
    const far = Math.min(1, (12 / au) ** 0.8);
    this.belt?.update(this.days, this.origin, 2 * this.renderer.getPixelRatio(), this.settings.belt && !this.stream ? 0.5 * near * far : 0);
  }

  private cometMagnitude(b: Body, from: V3): number | null {
    const orbit = this.system.get('earth')!.orbit!;
    return cometMagnitude(b.comet!, this.days, from, days => {
      const el = ellipse(elementsAt(orbit, days), referencePlane(orbit, undefined));
      return pointOnEllipse(el, el.E);
    });
  }

  private updateComets() {
    const chosen = this.focus.type === 'body' ? this.focus.body : null;
    for (const { body, orbit, tail } of this.comets) {
      const pos = this.system.pos[body.index];
      const shown = this.bodyShown(body);
      // Right at the nucleus the picture would be nothing but haze: there it fades.
      const near = Math.min(1, Math.max(0, Math.log10(this.distanceFromCamera(pos) / 100) / 3));
      tail.update(this.days, pos, this.origin, this.focalPx * this.renderer.getPixelRatio(), shown && near > 0, near);
      orbit.line.visible = false;
      // Unchosen: only a hint, and only when looking at the planets' region or farther.
      const strength = body === chosen || body.id === this.stream?.shower.parent ? 0.8 : 0.12 * this.zoomFit(4 * AU_KM);
      if (shown && this.settings.orbits && strength > 0.01 && this.distanceFromCamera(pos) > 5000 /* it would run through the nucleus */) orbit.update(body.comet!.conicAt(this.days), pos, this.origin, strength);
    }
  }

  onFocus(f: (t: Target) => void) {
    this.listeners.focus.push(f);
  }

  saveSettings() {
    localStorage.setItem('settings', JSON.stringify(this.settings));
  }

  setStars(stars: StarData[]) {
    this.milkyWay.upgrade(`${TEXTURE_BASE}milky-way.jpg`);
    this.stars = stars;
    this.starField = new StarField(stars);
    this.starField.setSky(this.sky ? this.skyView : null);
    this.scene.add(this.starField.points);
    this.skyComputed = 0;
  }

  setConstellations(list: Constellation[]) {
    this.skyView = new SkyView(list);
    this.skyView.setVisible(false, false);
    this.scene.add(this.skyView.glow, this.skyView.ground, this.skyView.lines);
    this.skyComputed = 0;
  }

  // ---------- the sky from the ground ----------

  /** Set: an arrow leads there (src/way.ts); from: its direction from the observer, null while unknown. */
  guideTo: { key: string; from: (o: Observer) => V3 | null } | null = null;
  /** In the sky every frame, null while the way is not known; also when the sky is left. */
  onWay: (w: WayNow | null) => void = () => {};
  private wayFrame(o: Observer, held: Look | null, alt: number, az: number) {
    const look = this.pointing ? held : levelLook(alt, az), d = this.guideTo?.from(o);
    if (!look || !d) return this.onWay(null);
    const at = altAz(o, d), f = altAzOf(look.forward), far = (v: V3) => this.screen(add(o.pos, scale(v, 1e15)), { x: 0, y: 0 });
    this.onWay({
      ...wayTo(look, enu(at.alt, at.az)), ...at, spot: far(normalize(d)), middle: far(direction(o, f.alt, f.az)) ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      sun: separation(d, sub([0, 0, 0], o.pos)), mag: apparentMagnitude(this.guideTo!.key, add(o.pos, d), o.pos) ?? null, limit: this.skyView?.limitAt(Math.max(at.alt, 0.1), at.az) ?? 6,
    });
  }

  /** Set: the view follows the phone; dragging sideways then corrects the compass. */
  private pointing: { compass: Compass; yaw: number } | null = null;

  /** Follows the phone, or (null) goes back to dragging, looking where it looked last. */
  follow(compass: Compass | null) {
    const c = this.pointing;
    if (c?.compass.look) {
      const { alt, az } = altAzOf(this.corrected(c.compass.look, c.yaw).forward);
      this.controls.setAngles(-az * Math.PI / 180, alt * Math.PI / 180);
    }
    this.pointing = compass && { compass, yaw: this.controls.yaw };
    this.resize();
  }

  get following() {
    return !!this.pointing;
  }

  private corrected(look: Look, yaw: number): Look {
    return turned(look, (-(this.controls.yaw - yaw) * 180) / Math.PI);
  }

  /** Stands on the Earth at a place and looks up (alt, az in degrees; fov in degrees). */
  enterSky(state: SkyState, look = { az: 180, alt: 30, fov: 70 }) {
    if (!this.sky) this.spaceFov = this.camera.fov;
    this.guideTo = null;
    this.hideStream();
    this.meteors.clear();
    this.sky = state;
    this.flight = null;
    this.ground = null;
    this.focus = { type: 'body', body: this.system.get('earth')! };
    this.controls.free = true;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 120;
    this.controls.setDistance(look.fov);
    this.controls.setAngles(-look.az * Math.PI / 180, look.alt * Math.PI / 180);
    this.starField?.setSky(this.skyView);
    this.skyComputed = 0;
    for (const f of this.listeners.focus) f(this.focus);
  }

  /** Changes place or light pollution without moving the view. */
  updateSky(state: SkyState) {
    this.sky = state;
    this.skyComputed = 0;
  }

  /** Turns the view to a place in the sky. */
  lookAt(alt: number, az: number) {
    this.controls.setAngles(-az * Math.PI / 180, Math.max(5, alt) * Math.PI / 180);
  }

  leaveSky() {
    if (!this.sky) return;
    this.pointing = null;
    this.guideTo = null;
    this.onWay(null);
    this.sky = null;
    this.skyStats = null;
    this.controls.free = false;
    this.controls.turnRate = 0.005;
    this.controls.sideways = 1;
    this.controls.maxDistance = 2e5 * LY_KM;
    this.camera.fov = this.spaceFov;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.starField?.setSky(null);
    this.skyView?.setVisible(false, false);
    this.milkyWay.setBrightness(0.9);
    this.controls.setAngles(-Math.PI / 2, 0.35);
    this.setFocus({ type: 'body', body: this.system.get('earth')! }, true);
  }

  private skyFrame(dt: number) {
    const sky = this.sky!;
    const o = observer(this.system, sky.place);
    this.origin = o.pos;
    const art = sky.natural ? 0 : artificialFromSqm(sky.sqm);
    const now = performance.now();
    if (this.skyView && (this.skyComputed === 0 || now - this.skyComputed > 1000)) {
      this.skyComputed = Math.max(now, 1e-3);
      const s = skyNow(this.system, sky.place, 2000 + this.days / 365.25, art);
      this.skyView.compute(s);
      this.starField?.setSky(this.skyView, s.model.k);
      this.skyStats = this.computeStats(s);
      this.showers = showersNow(this.system, s);
      this.sunCovered = s.sun.cover.kind === 'total';
    }
    this.skyView?.orient(o);

    // Camera: drag turns the view, the wheel changes the field of view.
    this.controls.update(dt);
    const fov = this.controls.distance;
    this.controls.turnRate = (fov * Math.PI / 180) / window.innerHeight;
    const az = -this.controls.yaw * 180 / Math.PI, alt = this.controls.pitch * 180 / Math.PI;
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.focalPx = window.innerHeight / (2 * Math.tan((fov * Math.PI) / 360));
    }
    this.camera.position.set(0, 0, 0);
    const held = this.pointing?.compass.look;
    // What is under the finger stays under it.
    const high = held ? Math.asin(held.forward[2]) : this.controls.pitch;
    this.controls.sideways = -1 / Math.max(0.2, Math.cos(high));
    if (held) {
      const look = this.corrected(held, this.pointing!.yaw);
      const at = (v: V3) => toThree(add(add(scale(o.east, v[0]), scale(o.north, v[1])), scale(o.up, v[2])));
      this.camera.up.copy(at(look.up));
      this.camera.lookAt(at(look.forward));
    } else {
      this.camera.up.copy(toThree(o.up));
      this.camera.lookAt(toThree(direction(o, alt, az)));
    }
    this.camera.near = 1e-3;
    this.camera.far = 1e21;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.wayFrame(o, held ? this.corrected(held, this.pointing!.yaw) : null, alt, az);

    const sunRel = relative([0, 0, 0], this.origin);
    this.sunLight.position.copy(sunRel);
    if (this.sunView) this.sunView.beyond = this.sunCovered;
    for (const v of this.bodyViews) {
      v.update(this.system, this.origin, this.camera, this.focalPx, sunRel);
      if (v.body.id === 'earth') v.group.visible = false;
    }
    for (const line of this.orbitLines.values()) line.line.visible = false;
    if (this.exo) this.exo.group.visible = false;
    if (this.starField) {
      this.starField.points.visible = this.settings.stars;
      this.starField.update(this.origin, this.renderer.getPixelRatio(), 0, 0);
    }
    // The Milky Way needs a dark sky: faint from a limit of about 5 mag, clear from 6.
    const lim = this.skyStats?.zenithLimit ?? 6;
    this.milkyWay.setBrightness(0.9 * Math.min(1, Math.max(0, (lim - 4.8) / 1.4)));
    this.milkyWay.mesh.visible = this.settings.milkyWay && this.milkyWay.loaded;
    this.milkyWay.update(this.camera.position, 1e19);
    // Comets bright enough for the eye, with their tails; the tail fades with what the sky leaves of it.
    for (const { body, tail } of this.comets) {
      const m = this.cometMagnitude(body, this.origin);
      const seen = m == null ? 0 : Math.min(1, Math.max(0, (lim - m) / 5));
      tail.update(this.days, this.system.pos[body.index], this.origin, this.focalPx * this.renderer.getPixelRatio(), this.bodyShown(body) && seen > 0, seen);
    }
    this.skyView?.place(this.camera.position, 1e18);
    this.skyView?.setVisible(true, this.settings.constellations);
    this.renderer.render(this.scene, this.camera);
    this.labels.draw(this.skyLabels(o), this.settings.labels);
    const sv = this.skyView;
    if (!sv) return;
    this.meteors.update(dt, this.paused ? 0 : this.rate * 86400, this.manyMeteors, this.showers, (a, z) => sv.limitAt(a, z));
    this.labels.paint(g => this.meteors.draw(g, p => this.screen(add(o.pos, fromEye(o, p)), { x: 0, y: 0 })));
  }

  private computeStats(s: SkyNow): SkyStats {
    const sv = this.skyView!;
    const o = s.observer;
    let up = 0, seen = 0;
    for (const st of this.stars) {
      if (st.absmag == null) continue;
      const pos = scale(st.pos as V3, LY_KM);
      const d = sub(pos, o.pos);
      const { alt, az } = altAz(o, d);
      if (alt <= 0) continue;
      up++;
      const m = st.absmag + 5 * Math.log10(length(d) / LY_KM / PC_LY) - 5;
      if (m <= sv.limitAt(alt, az)) seen++;
    }
    const zenith = s.model.brightness(90, 90 - s.moon.alt, 90 - s.sun.alt);
    const zenithLimit = sv.limitAt(89.9, 0);
    return {
      now: s, zenithLimit, zenithMag: 20.7233 / 0.92104 - Math.log(zenith.total / 34.08) / 0.92104, starsUp: up, starsSeen: seen,
      milkyWay: Math.min(1, Math.max(0, (zenithLimit - 4.8) / 1.4)),
      constellations: sv.constellations.map((c, i) => ({ c, seen: sv.seen[i] ?? 0, up: sv.up[i] ?? 0 })),
    };
  }

  /** Names in the sky view: compass points, Sun, Moon, planets one can see, constellations, bright named stars. */
  private skyLabels(o: ReturnType<typeof observer>): LabelItem[] {
    const items: LabelItem[] = [];
    const sv = this.skyView;
    const far = (dir: V3) => add(o.pos, scale(dir, 1e15));
    const sp = { x: 0, y: 0 };
    for (const [az, key] of COMPASS) {
      const s = this.screen(far(direction(o, 0.4, az)), { x: 0, y: 0 });
      if (s) items.push({ x: s.x, y: s.y, text: key.length === 1 ? tCompass(key) : tCompass(key), color: '#ffcf7a', priority: 900, dot: false, disk: 0 });
    }
    // Where the meteors of the moment come from.
    for (const x of this.showers) {
      if (x.rate < 1) continue;
      const s = this.screen(far(x.dir), { x: 0, y: 0 });
      if (s) items.push({ x: s.x, y: s.y, text: `🌠 ${x.shower[lang()]}`, color: '#ffd9a0', priority: 850, dot: true, disk: 0 });
    }
    const viewByBody = new Map(this.bodyViews.map(v => [v.body, v]));
    for (const id of ['sun', 'moon', ...PLANET_IDS]) {
      const b = this.system.get(id)!;
      const p = this.system.pos[b.index];
      const { alt, az } = altAz(o, sub(p, o.pos));
      if (alt < -0.5) continue;
      const m = apparentMagnitude(id, p, o.pos) ?? 99;
      if (id !== 'sun' && id !== 'moon' && (!sv || m > sv.limitAt(Math.max(alt, 0.1), az))) continue;
      const s = this.screen(p, sp);
      if (!s) continue;
      const disk = viewByBody.get(b)?.pixels ?? 0;
      items.push({ x: s.x, y: s.y, text: bodyName(b), color: KIND_LABEL_COLOR[b.kind] ?? '#ccc', priority: 800 - m,
        target: { type: 'body', body: b }, dot: disk < 2.5, disk: Math.min(disk, 4000) });
    }
    for (const { body: b } of this.comets) {
      const p = this.system.pos[b.index];
      const { alt, az } = altAz(o, sub(p, o.pos));
      const m = this.cometMagnitude(b, o.pos);
      if (alt < 0 || m == null || !sv || m > sv.limitAt(Math.max(alt, 0.1), az) || !this.bodyShown(b)) continue;
      const s = this.screen(p, sp);
      if (s) items.push({ x: s.x, y: s.y, text: bodyName(b), color: KIND_LABEL_COLOR.comet, priority: 790 - m, target: { type: 'body', body: b }, dot: true, disk: 0 });
    }
    if (this.settings.spacecraft && this.skyStats && this.skyStats.now.sun.alt < -4) {
      const earth = this.system.pos[this.system.get('earth')!.index];
      const sunDir = scale(earth, -1 / length(earth));
      for (const b of this.system.get('earth')!.children) {
        if (b.kind !== 'spacecraft' || !this.system.known(b)) continue;
        const p = this.system.pos[b.index];
        const { alt, az } = altAz(o, sub(p, o.pos));
        if (alt < 3) continue;
        // In the Earth's shadow (a cylinder behind the Earth) a satellite is dark.
        const r = sub(p, earth);
        const along = r[0] * sunDir[0] + r[1] * sunDir[1] + r[2] * sunDir[2];
        const off = length(sub(r, scale(sunDir, along)));
        if (along < 0 && off < 6371) continue;
        const s = this.screen(p, { x: 0, y: 0 });
        if (!s) continue;
        const std = b.craft?.stdMag;
        // Only what the eye can see: no telescopes at L2, no weather satellites 36 000 km up.
        const m = satelliteMagnitude(std ?? USUAL_SATELLITE, p, o.pos, sunDir);
        if (!sv || m > sv.limitAt(alt, az)) continue;
        let text = bodyName(b);
        if (std != null) text += ` (${m.toFixed(1).replace('.', currentLang === 'de' ? ',' : '.')} mag)`;
        items.push({ x: s.x, y: s.y, text, color: '#7fe0ff', priority: 700, target: { type: 'body', body: b }, dot: true, disk: 0 });
      }
    }
    if (sv && this.settings.constellations) {
      sv.constellations.forEach((c, i) => {
        if ((sv.up[i] ?? 0) < 0.5) return;
        const dir = eclipticDirection(c.label[0], c.label[1]);
        const s = this.screen(far(dir), { x: 0, y: 0 });
        if (!s) return;
        const seen = sv.seen[i] ?? 0;
        items.push({ x: s.x, y: s.y, text: c[lang()] || c.la, color: seen >= 0.6 ? '#8fb0e8' : '#4a5670', priority: 300 + seen * 100, dot: false, disk: 0 });
      });
    }
    if (this.settings.stars && sv) {
      for (const st of this.stars) {
        if (!st.proper || st.absmag == null) continue;
        const pos = scale(st.pos as V3, LY_KM);
        const d = sub(pos, o.pos);
        const m = st.absmag + 5 * Math.log10(length(d) / LY_KM / PC_LY) - 5;
        if (m > 2.2) continue;
        const { alt, az } = altAz(o, d);
        if (alt <= 0 || m > sv.limitAt(alt, az)) continue;
        const s = this.screen(pos, { x: 0, y: 0 });
        if (!s) continue;
        items.push({ x: s.x, y: s.y, text: st.name, color: '#e6dcc0', priority: 200 - m * 20, target: { type: 'star', star: st }, dot: false, disk: 0 });
      }
    }
    return items;
  }

  /** Flies to a target; instant = jump without a flight (start-up); view: how far off to stop, and from which direction to look. */
  setFocus(t: Target, instant = false, view: { dist?: number; from?: V3 } = {}) {
    this.hideStream();
    // A mission's path is loaded only now, and one that is over is shown at a time of its own.
    const craft = t.type === 'body' ? t.body.craft : undefined;
    this.wanted = t;
    if (craft?.mission && !craft.mission.ready) {
      void craft.mission.load().then(ok => { if (ok && this.wanted === t) this.setFocus(t, instant, view); });
      return;
    }
    if (craft?.mission && !this.sky && (this.days < craft.from! || this.days > craft.to!)) this.onJump(craft.mission.show ?? daysFromDate(Date.now()), t);
    const fromPos = this.flight ? [...this.origin] as V3 : this.focus;
    const flying = this.flight?.around, before = this.focus;
    if (!this.sky) {
      this.system.update(this.days); // the time may have jumped (tours): turn with the ground before leaving it
      this.turnWithGround();
    }
    const start = this.controls.direction;
    this.focus = t;
    history.replaceState(null, '', '#' + encodeURIComponent(targetKey(t)).replace(/%3D/g, '='));
    if (this.sky) {
      // From the ground a click only shows what it is; the view stays.
      for (const f of this.listeners.focus) f(t);
      return;
    }
    this.system.update(this.days); // bodies added since the last frame have no place yet
    const unknown = t.type === 'body' && !this.system.known(t.body);
    const model = t.type === 'body' ? CRAFT_MODELS[t.body.id] : undefined;
    // Upright screens are narrow: farther back, so what fits a wide screen fits there too.
    const back = Math.max(1, 0.9 / this.camera.aspect);
    const d1 = unknown && !view.dist ? this.controls.distance : (view.dist ?? arrivalDistance(t, this.system, this.days)) * back;
    // Something standing on a surface (a rover): look straight down on it. At a small body (Hera): look from the Sun, so
    // its angular path (in front of the asteroid's day side) is seen face on.
    const near = t.type === 'body' && t.body.craft?.near?.at(this.days);
    if (t.type === 'body' && (onGround(t.body) || near) && t.body.parentBody && this.system.known(t.body)) {
      const up = near ? scale(this.system.pos[t.body.index], -1) : sub(this.system.pos[t.body.index], this.system.pos[t.body.parentBody.index]);
      const r = length(up);
      const yaw = Math.atan2(up[1], up[0]), pitch = Math.asin(up[2] / r);
      if (instant) this.controls.setAngles(yaw, pitch);
      else this.controls.turnTo(yaw, pitch);
    }
    const fly = t.type === 'body' ? flybyNow(t.body, this.days) : null;
    if (fly) {
      // Passing a planet: look down on the plane of the pass, from the side the Sun lights.
      const at = (d: number) => fly.path!.at(Math.min(fly.path!.to, Math.max(fly.path!.from, d)))!;
      const n = normalize(cross(at(this.days), sub(at(this.days + 0.01), at(this.days - 0.01))));
      const sun = normalize(scale(this.system.pos[this.system.get(fly.body!)!.index], -1));
      const side = dot(n, sun) < 0 ? -1 : 1;
      const v = add(scale(n, side), scale(sun, 0.6));
      const yaw = Math.atan2(v[1], v[0]), pitch = Math.asin(v[2] / length(v));
      if (instant) this.controls.setAngles(yaw, pitch);
      else this.controls.turnTo(yaw, pitch);
    }
    if (t.type === 'body' && t.body.craft?.revolution && !view.from && this.system.known(t.body)) {
      // A satellite: it in front of the Earth, its orbit seen from above at a slant, from the side the Sun lights.
      const round = t.body.craft.revolution(this.days, this.system);
      const out = normalize(this.system.rel[t.body.index]);
      if (round) {
        const quarter = fromAxes(round.axes, round.path.at(this.days - t.body.craft.periodMin! / 5760)!);
        const n = normalize(cross(out, quarter)), sun = scale(this.system.pos[t.body.parentBody!.index], -1);
        const v = add(out, scale(n, dot(n, sun) < 0 ? -0.9 : 0.9));
        const yaw = Math.atan2(v[1], v[0]), pitch = Math.asin(v[2] / length(v));
        if (instant) this.controls.setAngles(yaw, pitch);
        else this.controls.turnTo(yaw, pitch);
      }
    }
    if (t.type === 'body' && t.body.comet && this.system.known(t.body)) {
      // A comet: look down on the plane of its orbit, where the tail's curve lies.
      const { P, Q } = t.body.comet.conicAt(this.days);
      const n = cross(P, Q), side = n[2] < 0 ? -1 : 1;
      const yaw = Math.atan2(side * n[1], side * n[0]), pitch = Math.min(1.45, Math.asin(Math.min(1, side * n[2])));
      if (instant) this.controls.setAngles(yaw, pitch);
      else this.controls.turnTo(yaw, pitch);
    }
    if (t.type === 'body' && (t.body.lagrange?.point ?? 0) >= 3 && !view.from) {
      // Down on the plane of the five points, or their lines would lie on one another; from outside, the others behind it.
      const out = sub(this.system.pos[t.body.index], this.system.pos[this.system.get(t.body.lagrange!.of)!.parentBody!.index]);
      const yaw = Math.atan2(out[1], out[0]);
      if (instant) this.controls.setAngles(yaw, 1.0);
      else this.controls.turnTo(yaw, 1.0);
    }
    if (view.from) {
      const yaw = Math.atan2(view.from[1], view.from[0]), pitch = Math.asin(view.from[2] / length(view.from));
      if (instant) this.controls.setAngles(yaw, pitch);
      else this.controls.turnTo(yaw, pitch);
    }
    // Arrive at the day side: from behind, a planet is a black disk, as if one were inside it.
    const b = t.type === 'body' ? t.body : null;
    let turn: { from: [number, number]; yaw: number } | null = null;
    if (b && b.radius && !b.craft && !b.comet && !b.lagrange && b.kind !== 'star' && !view.from && this.system.known(b)
      && !(before.type === 'body' && before.body === b && !instant)) {
      const { yaw, pitch } = this.controls, lit = litYaw(yaw, scale(this.system.pos[b.index], -1));
      if (lit !== yaw) {
        if (instant) this.controls.setAngles(lit, pitch);
        else {
          this.controls.turnTo(lit, pitch);
          turn = { from: [yaw, pitch], yaw: this.controls.goalAngles[0] };
        }
      }
    }
    // The sharp maps at once if the body will be large enough for them.
    if (t.type === 'body' && sharpNeeded((targetRadius(t) / d1) * this.focalPx, this.renderer.getPixelRatio())) this.bodyViews.find(v => v.body === t.body)?.preload();
    if (model && t.type === 'body' && d1 < MODEL_NEAR) void this.modelOf(t.body)?.load();
    if (instant) {
      this.flight = null;
      this.controls.minDistance = this.nearest(t);
      this.controls.setDistance(d1);
    } else {
      const here = (p: V3) => (Number.isFinite(p[0]) ? p : this.origin);
      const from = here(Array.isArray(fromPos) ? fromPos : targetPosition(fromPos, this.system, this.days));
      const to = here(targetPosition(t, this.system, this.days));
      const travel = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
      const d0 = this.controls.distance;
      const ratio = travel / Math.max(d0, d1);
      this.flight = {
        from: fromPos, to: t, t: 0, d0, d1,
        duration: Math.min(4, 1.2 + 0.35 * Math.log10(1 + ratio)),
        // Rise on the way, so the trip shows where you go.
        hump: ratio > 1 ? Math.log(ratio) * 0.9 : 0,
        turn,
      };
      const planet = this.planetBetween(flying ? null : before, t, flying?.planet);
      if (planet) {
        const look = flying ? this.aroundLook : sub(from, this.system.pos[planet.index]);
        const camera = add(look, scale(start, d0));
        const end = sub(to, this.system.pos[planet.index]);
        const way = apart(look, end) * (planet.radiusEq ?? planet.radius!);
        this.flight.hump = way > Math.max(d0, d1) ? Math.log(way / Math.max(d0, d1)) * 0.9 : 0;
        this.flight.around = { planet, start: { look, camera, ground: groundHeight(look, planet) },
          end: t.type === 'body' && onGround(t.body) && !view.from ? null : this.controls.goalDirection };
      }
    }
    for (const f of this.listeners.focus) f(t);
  }

  /**
   * The planet a flight has to go around: from a rover or a near satellite to another one, to the planet itself or back.
   * from: null with known: a flight around that planet is going on.
   */
  private planetBetween(from: Target | null, to: Target, known?: Body): Body | null {
    const of = (t: Target): { planet: Body; near: boolean } | null => {
      if (t.type !== 'body' || !this.system.known(t.body)) return null;
      const b = t.body, p = b.parentBody;
      const big = (x: Body | null | undefined) => x?.kind === 'planet' || x?.id === 'moon'; // the Moon: between the places where Apollo landed
      if (big(b)) return { planet: b, near: false };
      if (b.kind !== 'spacecraft' || !p || !big(p)) return null;
      return length(sub(this.system.pos[b.index], this.system.pos[p.index])) < 20 * (p.radiusEq ?? p.radius!) ? { planet: p, near: true } : null;
    };
    const b = of(to), a = from ? of(from) : known ? { planet: known, near: true } : null;
    return a && b && a.planet === b.planet && (a.near || b.near) ? a.planet : null;
  }

  /** At a rover the view belongs to the ground: it turns with the planet, else the camera would soon look up through it. */
  private turnWithGround() {
    const dock = this.focus.type === 'body' && this.focus.body.id === 'earth' ? this.demoView?.frame : null;
    if (dock) {
      const last = this.dockFrame;
      if (last) this.controls.carry(v => carried(v, last, dock));
      this.dockFrame = dock;
      return;
    }
    this.dockFrame = null;
    const planet = this.focus.type !== 'body' ? null : this.play ? this.focus.body : onGround(this.focus.body) ? this.focus.body.parentBody : null;
    if (!planet) {
      this.ground = null;
      return;
    }
    const frame = this.system.frame(planet), last = this.ground?.frame;
    if (last && !this.flight) this.controls.carry(v => carried(v, last, frame));
    this.ground = { planet, frame };
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    const { bottom, right } = this.covered;
    // Held up to the sky the middle of the screen is where the phone points.
    if ((bottom || right) && !this.pointing) this.camera.setViewOffset(w, h, right / 2, bottom / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.labels.resize(w, h, this.renderer.getPixelRatio());
    this.focalPx = h / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private fullRatio() {
    return Math.min(window.devicePixelRatio, 2);
  }

  /** Panels cover this much (px) of the lower and the right edge. */
  setCovered(bottom: number, right: number) {
    if (Math.abs(bottom - this.covered.bottom) < 2 && Math.abs(right - this.covered.right) < 2) return;
    this.covered = { bottom, right };
    this.resize();
  }

  /** Fewer pixels when the pictures come too slowly (weak phones), down to one per CSS pixel. */
  private watchSpeed(seconds: number) {
    if (document.hidden || seconds > 0.5) return; // was in the background, or loading
    this.slow.time += seconds;
    if (++this.slow.frames < 60) return;
    const mean = this.slow.time / this.slow.frames;
    this.slow = { time: 0, frames: 0 };
    if (mean < 1 / 35 || this.ratio <= 1) return;
    this.ratio = Math.max(1, this.ratio * 0.8);
    this.resize();
  }

  /** Nothing is drawn (another window has its own picture). */
  resting = false;

  start() {
    const loop = () => {
      if (!this.resting) this.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  frame() {
    const now = performance.now();
    this.watchSpeed((now - this.last) / 1000);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.demoView) this.demoFrame(dt);
    else if (this.play) this.playFrame(dt);
    else if (!this.paused) this.days += this.rate * dt;
    this.system.update(this.days);
    for (const l of this.roverTracks) l.visible = this.settings.spacecraft;
    if (this.sky) {
      for (const c of this.comets) c.orbit.line.visible = false;
      if (this.belt) this.belt.points.visible = false;
      if (this.lagrangeLines) this.lagrangeLines.lines.visible = false;
      this.skyFrame(dt);
      return;
    }
    this.skyView?.setVisible(false, false);
    this.turnWithGround();

    // Origin and distance: follow the focus, or fly.
    const f = this.flight;
    // A target without a place at this time (a probe outside its data): the view stays where it was.
    const place = (t: Target): V3 => {
      const p = targetPosition(t, this.system, this.days);
      const beside = t.type === 'body' && t.body.id === this.demoView?.body ? this.demoView.anchor : null;
      if (beside) return add(p, beside);
      return Number.isFinite(p[0]) ? [...p] : [...this.origin];
    };
    if (f) {
      f.t += dt;
      const s = Math.min(1, f.t / f.duration);
      const e = s * s * (3 - 2 * s);
      const a = Array.isArray(f.from) ? f.from : place(f.from);
      const b = place(f.to);
      // Move in log space of the remaining way, so long trips do not skip past the start and end.
      this.origin = [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e];
      const logD = Math.log(f.d0) + (Math.log(f.d1) - Math.log(f.d0)) * e + f.hump * Math.sin(Math.PI * e);
      this.controls.minDistance = 1e-6;
      if (f.around) {
        const { planet, start, end } = f.around, centre = this.system.pos[planet.index];
        const look = sub(b, centre);
        const p = arc(start, { look, camera: add(look, scale(end ?? normalize(look), f.d1)), ground: groundHeight(look, planet) }, e, f.hump);
        this.aroundLook = p.look;
        this.origin = add(centre, p.look);
        const view = sub(p.camera, p.look);
        this.controls.setDistance(length(view));
        this.controls.setAngles(...anglesOf(view));
      } else {
        this.controls.setDistance(Math.exp(logD));
        if (f.turn) this.controls.setAngles(f.turn.from[0] + (f.turn.yaw - f.turn.from[0]) * e, f.turn.from[1]);
        // Not through what one leaves or arrives at, nor through the planet it belongs to (from a rover, from a moon).
        for (const t of [f.from, f.to]) {
          const body = !Array.isArray(t) && t.type === 'body' ? t.body : null;
          for (const ball of [body, body?.parentBody]) {
            if (!ball?.radius || !this.system.known(ball)) continue;
            const look = sub(this.origin, this.system.pos[ball.index]);
            const ground = (ball.radiusEq ?? ball.radius) * (onGround(body!) ? 1 : 1.02);
            this.origin = add(this.origin, pushOut(add(look, scale(this.controls.direction, this.controls.distance)), ground));
          }
        }
      }
      if (s >= 1) this.flight = null;
    } else {
      this.origin = place(this.focus);
      this.controls.minDistance = this.nearest(this.focus);
    }
    this.controls.maxDistance = 2e5 * LY_KM;
    this.controls.update(dt);
    this.camera.updateMatrixWorld();

    const sunRel = relative([0, 0, 0], this.origin);
    this.sunLight.position.copy(sunRel);
    if (this.sunView) this.sunView.beyond = true;
    const earth = this.earthView;
    if (earth) {
      earth.running = !this.paused;
      if (earth.pixels > 25) this.askLightning();
      earth.windOn = this.settings.wind;
      if (earth.pixels > 25 && this.settings.wind) this.askWind();
      if (this.cloudsPlaying && this.settings.wind) void this.askWindDay();
    }
    for (const v of this.bodyViews) v.update(this.system, this.origin, this.camera, this.focalPx, sunRel);
    for (const { view, patches } of this.sites) for (const p of patches) p.update(this.camera, this.focalPx, view.group.visible && view.pixels > 200, sunRel);
    this.demoView?.update(this.paused ? 0 : dt, this.origin, this.camera, this.focalPx);
    this.updateModels();
    this.updateOrbits();
    this.updatePaths();
    this.updateComets();
    this.updateBelt();
    this.stream?.update(this.days, this.origin, this.renderer.getPixelRatio(), this.focalPx / this.controls.distance);
    this.updateExo();
    const camDist = this.controls.distance;
    if (this.starField) {
      this.starField.points.visible = this.settings.stars;
      const boost = Math.min(1, Math.max(0, Math.log10(camDist / 1e10) / 2)) * 0.6;
      this.starField.update(this.origin, this.renderer.getPixelRatio(), boost, camDist * 1.5);
    }
    this.milkyWay.mesh.visible = this.settings.milkyWay && this.milkyWay.loaded;
    this.milkyWay.update(this.camera.position, camDist * 1000);
    this.renderer.render(this.scene, this.camera);
    this.labels.draw(this.labelItems(), this.settings.labels);
  }

  // ---------- the flight of the tour about orbits ----------
  /** A tour may leave out all moons but these. */
  onlyMoons: Set<string> | null = null;
  /** Places named on the ground by a tour. */
  marks: { body: Body; lat: number; lon: number; text: () => string }[] = [];
  private demoView: FlightView | TripView | null = null;
  /** The view the trip asked for last: near, far, at the Moon. */
  private tripLook: string | null = null;
  private dockFrame: Frame | null = null;
  private demoIs: { id: DemoId | 'dock' | TripId; manual: boolean } | null = null;
  get demo(): FlightView | TripView | null {
    return this.demoView;
  }
  /** Shows a made-up ship around the Earth, flying by itself or (manual) by the buttons. It moves the clock itself. */
  startDemo(id: DemoId | 'dock' | TripId, manual: boolean, instant: boolean) {
    this.stopPlay(true);
    const was = this.demoView, close = id === 'dock' || !!was?.docking;
    const same = !!was && this.demoIs?.id === id;
    if (was && !!was.trip !== isTrip(id)) this.endDemo();
    if (isTrip(id)) {
      const view = this.demoView ??= new TripView(this.system, this.scene), { from, dist } = (view as TripView).start(id, manual), { body, name } = view.trip!.view;
      const still = same && this.tripLook === name;
      this.demoIs = { id, manual };
      this.days = view.days;
      this.paused = false;
      this.tripLook = name;
      if (!still) this.setFocus({ type: 'body', body: this.system.get(body)! }, instant || !was || close, { dist, from });
      return;
    }
    const view = (this.demoView ??= new FlightView(this.system, this.scene)) as FlightView;
    const { from, dist } = view.start(id, manual);
    this.demoIs = { id, manual };
    this.days = view.days;
    this.paused = false;
    this.dockFrame = null;
    // Trying it oneself goes on from the view one has.
    if (same && id !== 'dock') return;
    this.setFocus({ type: 'body', body: this.system.get('earth')! }, instant || close || !was, { dist, from });
    this.dockFrame = null;
  }
  restartDemo() {
    if (!this.demoView || !this.demoIs) return;
    if (this.demoView.trip) this.startDemo(this.demoIs.id, this.demoIs.manual, false);
    else (this.demoView as FlightView).start(this.demoIs.id as DemoId, this.demoIs.manual);
  }
  endDemo() {
    this.demoView?.dispose();
    this.demoView = this.demoIs = this.dockFrame = this.tripLook = null;
  }
  private demoFrame(dt: number) {
    const f = this.demoView!;
    if (!this.paused) f.model.advance(dt);
    this.days = f.days;
    const look = f.trip?.view;
    if (!look || look.name === this.tripLook) return;
    this.tripLook = look.name;
    this.setFocus({ type: 'body', body: this.system.get(look.body)! }, false, look);
  }

  // ---------- helpers ----------
  private tmp = new Vector3();
  private tmp2 = new Vector3();

  /** Screen position of a heliocentric point; null when behind the camera. */
  screen(p: V3, out = { x: 0, y: 0 }): { x: number; y: number } | null {
    const v = relative(p, this.origin, this.tmp);
    this.tmp2.copy(v).applyMatrix4(this.camera.matrixWorldInverse);
    if (this.tmp2.z >= 0) return null;
    v.project(this.camera);
    out.x = (v.x + 1) * 0.5 * window.innerWidth;
    out.y = (1 - v.y) * 0.5 * window.innerHeight;
    return out;
  }

  private distanceFromCamera(p: V3): number {
    return relative(p, this.origin, this.tmp).distanceTo(this.camera.position);
  }

  /** The focus and what it orbits (its planet, the Sun): always shown. */
  private focusChain(): Set<Body> {
    const set = new Set<Body>();
    if (this.focus.type !== 'body') return set;
    for (let b: Body | null = this.focus.body; b; b = b.parentBody) set.add(b);
    return set;
  }

  /**
   * How much an orbit (and the name on it) belongs in the picture at this zoom: 1 normally, fading to 0 when the camera
   * is so close to something that the orbit is a hundred times larger than the view.
   */
  private zoomFit(a: number): number {
    const r = this.controls.distance / a;
    return Math.max(0, Math.min(1, (Math.log10(r) + 2.3) / 0.7));
  }

  /** Sharper pictures of the ground around rovers and landing places. They belong to the body's map, so no switch hides them. */
  setSites(id: string, sites: Site[]) {
    const view = this.bodyViews.find(v => v.body.id === id);
    if (!view) return;
    const patches: SitePatch[] = [];
    this.sites.push({ view, patches });
    for (const s of sites) {
      s.views.forEach((v, level) => {
        const p = new SitePatch(view.body, v, level, this.renderer);
        view.spin.add(p.mesh);
        patches.push(p);
      });
    }
  }

  /** The real clouds on the Earth; time: when the satellites saw them, days since J2000. */
  setClouds(url: string, time: number) {
    this.earthView?.setClouds(url, time);
  }
  noClouds() {
    this.earthView?.noClouds();
  }
  private get earthView() {
    return this.bodyViews.find(v => v.body.id === 'earth');
  }
  /** Time of the real clouds if they are shown now, else null. */
  get cloudsShown(): number | null {
    return this.earthView?.cloudsSeen(this.days) ?? null;
  }

  /** The last 24 hours of clouds (pictures, oldest first), played over and over; the view turns with the Earth meanwhile. */
  cloudHours: { url: string; time: number }[] = [];
  /** In the sky: the Moon hides the whole disk, so the corona shows. */
  private sunCovered = false;
  /** A stretch of time shown over and over: the clouds of the Earth or a flare of the Sun. */
  private play: { of: string; flare?: Flare; from: number; to: number; seconds: number; before: number; at: number; t: number; days: number; rate: number } | null = null;
  get cloudsPlaying() {
    return this.play?.of === 'earth';
  }
  get flarePlaying(): Flare | null {
    return this.play?.flare ?? null;
  }

  /** Spots and flares of the last 30 days. */
  get sun(): SunActivity | null {
    return this.sunView?.activity ?? null;
  }
  setSun(a: SunActivity) {
    this.sunView?.setActivity(a);
  }
  private get sunView() {
    return this.bodyViews.find(v => v.sun)?.sun;
  }
  /** The polar lights expected now; null: not loaded. */
  aurora: Aurora | null = null;
  setAurora(a: Aurora) {
    this.aurora = a;
    this.earthView?.setAurora(a);
  }
  /** Looks down at a slant on where they are likeliest among the dark places, so that the curtains stand up. */
  showAurora() {
    const a = this.aurora;
    if (!a) return;
    this.stopPlay(true);
    if (!a.covers(this.days)) this.days = daysFromDate(Date.now());
    this.system.update(this.days);
    const earth = this.system.get('earth')!, f = this.system.frame(earth), sun = normalize(scale(this.system.pos[earth.index], -1));
    const s: V3 = [dot(sun, f.x), dot(sun, f.y), dot(sun, f.z)];
    const dark = (lat: number, lon: number) => dot(onSun(lat, lon), s) < -0.2;
    const [north, south] = [a.best(1, dark), a.best(-1, dark)], top = !north || (south && south.chance > north.chance) ? south : north;
    const [x, y, z] = onSun((top?.lat ?? 65) * 0.62, top?.lon ?? 0);
    this.setFocus({ type: 'body', body: earth }, false, { dist: 2.5 * (earth.radiusEq ?? earth.radius!), from: add(add(scale(f.x, x), scale(f.y, y)), scale(f.z, z)) });
  }

  /** Lightning of 20 minutes, a few hours old at most, and samples of the day before; null: not loaded. */
  lightning: Lightning | null = null;
  /** Told once when the Earth is first seen as a disk: what is large is loaded only then. */
  onEarthNear: (() => Promise<void>) | null = null;
  private lightningAsked: Promise<void> | null = null;
  private askLightning() {
    const ask = this.onEarthNear;
    this.onEarthNear = null;
    if (ask) this.lightningAsked = ask();
  }
  setLightning(l: Lightning) {
    this.lightning = l;
    this.earthView?.setLightning(l, 86400 / PLAY_S);
  }
  /** The wind of the next hours; null: not loaded (only when it is switched on and the Earth is near). */
  wind: Wind | null = null;
  /** Loads it; told once. */
  onWindWanted: (() => Promise<void>) | null = null;
  private askWind() {
    const ask = this.onWindWanted;
    this.onWindWanted = null;
    void ask?.();
  }
  /** The wind of the day before (2–3 MB): only for the clouds of 24 hours. */
  windDay: WindDay | null = null;
  private windDayAsked: Promise<void> | null = null;
  private askWindDay(): Promise<void> {
    const w = this.wind;
    if (!w?.day) return Promise.resolve();
    return (this.windDayAsked ??= fetch(`${import.meta.env.BASE_URL}data/${w.day.file}`, { cache: 'no-cache' })
      .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then(async buf => {
        // Served as it is (gzip) or already unpacked by the server on the way.
        const raw = new Uint8Array(buf), packed = raw[0] === 0x1f && raw[1] === 0x8b;
        const bytes = packed ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : buf;
        if (this.wind !== w) return;
        this.windDay = w.dayFrom(new Int8Array(bytes));
        if (this.earthView) this.earthView.windDay = this.windDay;
      })
      .catch(e => console.info('no wind of the day before', e)));
  }
  setWind(w: Wind) {
    if (w !== this.wind && !this.cloudsPlaying) {
      this.windDay = this.windDayAsked = null;
      if (this.earthView) this.earthView.windDay = null;
    }
    this.wind = w;
    // Fewer threads on touch screens: phones work harder for each.
    this.earthView?.setWind(w, matchMedia('(pointer: coarse)').matches ? 3000 : 7000);
  }
  /** Looks at the region with the most flashes, in the dark if there is one. */
  showLightning(instant = false, dist = 2.1 * this.system.get('earth')!.radiusEq!) {
    const l = this.lightning;
    if (!l) return;
    this.stopPlay(true);
    if (!l.covers(this.days)) this.days = daysFromDate(Date.now());
    if (!l.covers(this.days)) this.days = l.to; // the page itself has not been renewed for a while
    this.system.update(this.days);
    const earth = this.system.get('earth')!, f = this.system.frame(earth), sun = normalize(scale(this.system.pos[earth.index], -1));
    const s: V3 = [dot(sun, f.x), dot(sun, f.y), dot(sun, f.z)];
    const dark = l.best((lat, lon) => dot(onSun(lat, lon), s) < -0.1), top = dark && dark.count > l.count / 100 ? dark : l.best(() => true)!;
    const [x, y, z] = onSun(top.lat * 0.8, top.lon);
    this.setFocus({ type: 'body', body: earth }, instant, { dist, from: add(add(scale(f.x, x), scale(f.y, y)), scale(f.z, z)) });
  }

  /** The Earth in the stream of dust a shower comes from (the clock stands at that day already). */
  showStream(code: string, instant = false) {
    const shower = showerOf(code)!, earth = this.system.get('earth')!, now = this.days;
    const stream = new StreamView(shower, d => {
      this.system.update(d);
      return this.system.pos[earth.index];
    }, now);
    this.system.update(now);
    const n = cross(stream.conic.P, stream.conic.Q);
    // From above the planets' plane, leaning to where the stream is seen from the side of its own plane.
    this.setFocus({ type: 'body', body: earth }, instant, { dist: 3.4 * AU_KM, from: add(scale(n, n[2] < 0 ? -0.8 : 0.8), [0, 0, 1]) });
    this.stream = stream;
    this.scene.add(stream.points);
  }

  private hideStream() {
    if (!this.stream) return;
    this.scene.remove(this.stream.points);
    this.stream.free();
    this.stream = null;
  }

  /** Goes to a flare and plays it over and over, seen from the side: it then stands at the edge of the disk. at: where to start, 0 … 1. */
  playFlare(f: Flare, at = 0, instant = false) {
    const sun = this.system.get('sun')!, before = this.play?.of === 'sun' ? this.play : { before: this.days, at: Date.now() };
    const from = f.begin - 6 / 1440, to = f.max + AFTER - 10 / 1440;
    if (this.sky) this.leaveSky();
    this.stopPlay(false);
    this.days = from + (to - from) * at;
    this.system.update(this.days);
    const axes = this.system.frame(sun), [x, y, z] = onSun(f.lat * 0.3, f.lon + 68);
    this.setFocus({ type: 'body', body: sun }, instant, { dist: (f.strength > 0.6 ? 4.2 : 3) * sun.radius!, from: add(add(scale(axes.x, x), scale(axes.y, y)), scale(axes.z, z)) });
    this.play = { of: 'sun', flare: f, from, to, seconds: FLARE_S, before: before.before, at: before.at, t: at * FLARE_S, days: this.days, rate: this.rate };
    this.turnWithGround();
    for (const l of this.listeners.focus) l(this.focus);
  }
  async playClouds(progress: (n: number) => void): Promise<boolean> {
    const view = this.earthView;
    this.askLightning();
    const wind = this.settings.wind ? this.askWindDay() : null;
    if (!view || this.cloudHours.length < 2 || !await view.loadCloudHours(this.cloudHours, progress)) return false;
    await this.lightningAsked;
    await wind;
    if (this.sky || this.focus.type !== 'body' || this.focus.body.id !== 'earth') return true; // gone elsewhere while loading
    this.paused = false;
    const h = this.cloudHours;
    // Where no flash can be shown, the view goes to the storms.
    if (this.lightning?.day) {
      const f = this.system.frame(this.focus.body), d = normalize(this.controls.direction);
      const lat = Math.asin(dot(d, f.z)) * 180 / Math.PI, lon = Math.atan2(dot(d, f.y), dot(d, f.x)) * 180 / Math.PI;
      if (!this.lightning.reaches(lat, lon)) this.showLightning(false, this.controls.distance);
    }
    this.play = { of: 'earth', from: h[0].time, to: h[h.length - 1].time - 1e-4, seconds: PLAY_S, before: this.days, at: Date.now(), t: 0, days: this.days, rate: this.rate };
    view.cloudGlow = true;
    this.turnWithGround(); // from here on the view keeps its place above the ground
    return true;
  }
  /** back: to the time before, as if it had gone on. */
  stopPlay(back: boolean) {
    const p = this.play;
    if (!p) return;
    if (this.earthView) this.earthView.cloudGlow = false;
    if (back) {
      this.days = p.before + (Date.now() - p.at) / 86400e3;
      this.system.update(this.days);
      this.turnWithGround();
    }
    this.play = null;
  }
  private wanted: Target | null = null;
  /** Something is chosen that exists only at another time: the clock goes there. */
  onJump: (days: number, t: Target) => void = days => { this.days = days; };
  private playFrame(dt: number) {
    const p = this.play!;
    // Someone else set the clock, its speed, or chose something else: that counts.
    if (this.days !== p.days || this.rate !== p.rate || this.sky) return this.stopPlay(false);
    if (this.focus.type !== 'body' || this.focus.body.id !== p.of) return this.stopPlay(true);
    if (!this.paused) p.t += dt;
    const turn = p.t % (p.seconds + REST_S); // at the end a short rest
    p.days = this.days = p.from + (p.to - p.from) * Math.min(1, turn / p.seconds);
  }

  /** Driven paths of the rovers, drawn on Mars' turning sphere a little above the map. */
  setRoverTracks(rovers: RoverData[]) {
    const view = this.bodyViews.find(v => v.body.id === 'mars');
    if (!view) return;
    for (const r of rovers) {
      if (!r.track || r.track.length < 4) continue;
      const pts = new Float32Array((r.track.length / 2) * 3);
      for (let k = 0; k < r.track.length / 2; k++) {
        // Body axes (x prime meridian, y 90° east, z north) → the sphere's local axes (x, y north, z = −east).
        const [x, y, z] = surfacePoint(view.body, r.track[2 * k + 1], r.track[2 * k], TRACK_LIFT);
        pts.set([x, z, -y], k * 3);
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(pts, 3));
      const line = new Line(geo, new LineBasicMaterial({ color: r.kind === 'helicopter' ? 0xffd27f : 0x7fe0ff, transparent: true, opacity: 0.9 }));
      line.visible = this.settings.spacecraft;
      view.spin.add(line);
      this.roverTracks.push(line);
    }
  }

  /** The body whose Lagrange points belong to what is chosen: the body itself, or the pair of a point or of what is there. */
  private lagrangePair(): string | null {
    if (this.focus.type !== 'body') return null;
    const b = this.focus.body;
    return (b.lagrange ?? this.system.get(AT_LAGRANGE[b.id] ?? '')?.lagrange)?.of ?? b.id;
  }

  private bodyShown(b: Body): boolean {
    if (b.kind === 'moon' && this.demoView?.trip) return b.id === 'moon' || (b.radius ?? 0) > 1000;
    if (b.kind === 'moon' && (!this.settings.moons || (this.onlyMoons && !this.onlyMoons.has(b.id)))) return false;
    if (SMALL.has(b.kind) && !this.settings.small) return false;
    if (b.kind === 'hypothetical' && !this.settings.hypothetical) return false;
    if (b.kind === 'spacecraft' && (!this.settings.spacecraft || this.demoView)) return false;
    if (b.kind === 'comet' && !this.settings.comets) return false;
    // Lagrange points: those of the chosen body always, all of the Sun and the planets with the switch.
    if (b.lagrange && b.lagrange.of !== this.lagrangePair() && !(this.settings.lagrange && b.parent === 'sun' && this.system.get(b.lagrange.of)!.kind === 'planet')) return false;
    return this.system.known(b);
  }

  private updateOrbits() {
    const chain = this.focusChain();
    const parentPx = new Map<Body, number>();
    for (const [b, line] of this.orbitLines) {
      const el = this.system.ellipses[b.index];
      const parent = b.parentBody;
      if (!el || !parent || this.demoView || !this.settings.orbits || !this.bodyShown(b) || (b.shape && this.distanceFromCamera(this.system.pos[b.index]) < 100 /* it would run through it */)) {
        line.hide();
        continue;
      }
      let dParent = parentPx.get(parent);
      if (dParent === undefined) {
        dParent = this.distanceFromCamera(this.system.pos[parent.index]);
        parentPx.set(parent, dParent);
      }
      const px = (el.a / dParent) * this.focalPx;
      const inChain = chain.has(b);
      if (px < 14 || (px > 2e6 && !inChain)) {
        line.hide();
        continue;
      }
      const fit = inChain ? 1 : this.zoomFit(el.a);
      if (fit <= 0) {
        line.hide();
        continue;
      }
      // Big moons clearly, the many tiny irregular ones (a few km, most without known size) only as a hint.
      const moon = (b.radius ?? 0) > 200 ? 0.45 : (b.radius ?? 0) > 20 ? 0.25 : 0.08;
      const base = inChain ? 0.85 : b.kind === 'planet' ? 0.6 : b.kind === 'dwarf' ? 0.4 : b.kind === 'moon' ? moon
        : b.kind === 'hypothetical' ? 0.55 : 0.16;
      const strength = base * fit * Math.min(1, (px - 14) / 40 + 0.2);
      // Barycentric tables: the ellipse is around the parent, the body sits a little off it (the line is shifted).
      line.update(el, this.system.pos[parent.index], this.system.pos[b.index], this.origin, strength);
    }
  }

  /** The model of a spacecraft, if there is one (not loaded yet). */
  private modelOf(b: Body): ModelView | null {
    const model = CRAFT_MODELS[b.id];
    if (!model) return null;
    let v = this.models.get(b);
    if (!v) {
      this.models.set(b, v = new ModelView(b, model));
      this.scene.add(v.group);
    }
    return v;
  }
  /** Flies to the 3D model of the chosen spacecraft; false if it cannot be loaded. */
  async showModel(b: Body, progress: (share: number) => void, instant = false): Promise<boolean> {
    const v = this.modelOf(b);
    if (!v || !await v.load(progress)) return false;
    if (this.focus.type !== 'body' || this.focus.body !== b || this.sky) return true; // gone elsewhere meanwhile
    this.setFocus(this.focus, instant, { dist: modelDistance(v.model), from: bestSide(b, v.model, this.system) });
    return true;
  }
  /** Flies close to a comet's nucleus, to its day side. */
  showNucleus(b: Body) {
    const sun = normalize(scale(this.system.pos[b.index], -1));
    this.setFocus({ type: 'body', body: b }, false, { dist: 14, from: normalize(add(sun, scale(normalize(cross([0, 0, 1], sun)), 0.8))) });
  }

  /** The chosen spacecraft is looked at as a model now. */
  get modelShown(): boolean {
    return this.focus.type === 'body' && !!this.models.get(this.focus.body)?.group.visible;
  }
  private updateModels() {
    const b = this.focus.type === 'body' ? this.focus.body : null;
    // Zoomed in by hand: load it too.
    if (b && CRAFT_MODELS[b.id] && !this.flight && this.controls.distance < MODEL_NEAR && !this.modelOf(b)!.failed) void this.modelOf(b)!.load();
    for (const v of this.models.values()) v.update(this.system, this.origin, v.body === b && this.system.known(v.body) && this.controls.distance < MODEL_NEAR * 4);
  }
  /** How near one can come. */
  private nearest(t: Target): number {
    if (this.demoView?.nearest && t.type === 'body' && t.body.id === this.demoView.body) return this.demoView.nearest;
    const model = t.type === 'body' ? CRAFT_MODELS[t.body.id] : undefined;
    if (t.type === 'body' && t.body.craft?.apollo) return 0.12; // the pictures show no more from nearer by
    return model ? (model.metres * 0.15) / 1000 : targetRadius(t) * 1.03;
  }

  private pathLine(key: string, samples: number): PathLine {
    let line = this.paths.get(key);
    if (!line) {
      line = new PathLine(KIND_LABEL_COLOR.spacecraft, samples);
      this.paths.set(key, line);
      this.scene.add(line.line);
    }
    return line;
  }

  /** Between the points of the pair, while one of them is chosen. */
  private lagrangeLines?: LagrangeLines;
  private updateLagrangeLines() {
    const of = this.focus.type === 'body' && this.settings.orbits ? this.focus.body.lagrange?.of : undefined;
    if (!of) {
      if (this.lagrangeLines) this.lagrangeLines.lines.visible = false;
      return;
    }
    if (!this.lagrangeLines) this.scene.add((this.lagrangeLines = new LagrangeLines(KIND_LABEL_COLOR.lagrange)).lines);
    const small = this.system.get(of)!, place = (b: Body) => this.system.pos[b.index];
    this.lagrangeLines.update([place(small.parentBody!), ...[1, 2, 3, 4, 5].map(k => place(this.system.get(`${of}-l${k}`)!)), place(small)], this.origin);
  }

  private updatePaths() {
    this.updateLagrangeLines();
    for (const l of this.paths.values()) l.hide();
    if (!this.settings.orbits) return;
    const { pos, rel } = this.system;
    // At a small body (Hera at Didymos): two weeks back, one ahead.
    for (const b of this.system.bodies) {
      const near = b.craft?.near;
      if (!near?.at(this.days) || !this.bodyShown(b)) continue;
      const center = pos[b.parentBody!.index];
      const px = (length(rel[b.index]) / this.distanceFromCamera(center)) * this.focalPx;
      if (px > 14) this.pathLine(b.id + '-near', near.xyz.length / 3).update(near, this.days - 14, this.days + 7, this.days, pos[b.index], center, this.origin);
    }
    if (this.modelShown && this.controls.distance < MODEL_NEAR) return; // the line would run right through the model
    // The chosen probe or telescope: its whole path around the Sun, or (at Sun–Earth L1 and L2) half a year around the point.
    const b = this.focus.type === 'body' ? this.focus.body : null;
    // A satellite or station: its last time around the Earth.
    const round = b && this.bodyShown(b) && this.system.known(b) ? b.craft?.revolution?.(this.days, this.system) : null;
    if (b && round) {
      this.pathLine(b.id, PER_REVOLUTION * 1.5 + 1).update(round.path, this.days - b.craft!.periodMin! / 1440, this.days, this.days, pos[b.index],
        pos[b.parentBody!.index], this.origin, round.axes, 0.45);
      return;
    }
    if (b?.craft && this.bodyShown(b)) this.craftPath(b);
    else if (this.pathOf && this.pathOf !== b && this.system.known(this.pathOf)) this.craftPath(this.pathOf);
  }

  /** Its path is drawn whatever is chosen (a guided tour about it). */
  pathOf: Body | null = null;

  private craftPath(b: Body) {
    const { pos } = this.system, path = b.craft!.path;
    const { near, centre } = b.craft!;
    const fly = flybyNow(b, this.days);
    if (fly) {
      const planet = this.system.get(fly.body!)!, long = fly.orbit && !fly.whole, [back, ahead] = planet.comet || planet.shape ? AT_COMET : ORBITS_SHOWN;
      this.pathLine(b.id + '-fly', fly.path!.xyz.length / 3).update(fly.path!, long ? this.days - back : fly.path!.from, long ? this.days + ahead : fly.path!.to, this.days, pos[b.index], pos[planet.index], this.origin);
      // Close up only that one: the coarse path around the Sun misses the planet.
      if (this.controls.distance < 5e7) return;
    }
    if (!path) return;
    if (centre === 'sun') {
      const there = near && this.days >= near.from; // arrived: the way there ends where the near path starts
      this.pathLine(b.id, path.xyz.length / 3).update(path, path.from, near?.from ?? path.to, this.days, there ? null : pos[b.index], pos[this.system.get('sun')!.index], this.origin);
      return;
    }
    const earth = this.system.get('earth')!;
    let turning = this.turningPaths.get(b);
    if (!turning) {
      turning = curve({ jd0: path.from + J2000_JD, step: path.step, xyz: turningPath(path.xyz, path.from, path.step, earth.orbit!) });
      this.turningPaths.set(b, turning);
    }
    this.pathLine(b.id, path.xyz.length / 3).update(turning, this.days - 183, this.days + 60, this.days, pos[b.index], pos[earth.index], this.origin,
      turningAxes(earth.orbit!, this.days));
  }

  private activeHost(): StarData | null {
    if (this.focus.type === 'star' && this.focus.star.planets) return this.focus.star;
    if (this.focus.type === 'exo') return this.focus.star;
    return null;
  }

  private updateExo() {
    const host = this.activeHost();
    if (this.exo && this.exo.star !== host) {
      this.scene.remove(this.exo.group);
      this.exo.dispose();
      this.exo = null;
    }
    if (host && !this.exo) {
      this.exo = new ExoSystemView(host);
      this.scene.add(this.exo.group);
    }
    if (this.exo) this.exo.update(this.days, this.origin, this.camera, this.focus.type === 'exo' ? this.focus.planet : null);
  }

  private labelItems(): LabelItem[] {
    const items: LabelItem[] = [];
    const chain = this.focusChain();
    const sp = { x: 0, y: 0 }, pp = { x: 0, y: 0 };
    const focusKey = targetKey(this.focus);
    const site = this.focus.type === 'body' && this.controls.distance < 4 ? this.focus.body.craft?.apollo : undefined;
    // The lander in the picture of the ground: its name beside it, not on it.
    const modelPx = site ? (0.009 / this.controls.distance) * this.focalPx : this.modelShown ? (CRAFT_MODELS[(this.focus as { body: Body }).body.id].metres / 2000 / this.controls.distance) * this.focalPx : 0;
    const pair = this.lagrangePair();
    const visited = this.focus.type === 'body' ? flybyNow(this.focus.body, this.days)?.body : undefined;
    const viewByBody = new Map(this.bodyViews.map(v => [v.body, v]));
    // Disks on screen that hide what is behind them.
    const disks: { x: number; y: number; r: number; d: number; body: Body }[] = [];
    for (const v of this.bodyViews) {
      if (!v.group.visible || v.pixels < 3) continue;
      const s = this.screen(this.system.pos[v.body.index], { x: 0, y: 0 });
      if (s) disks.push({ ...s, r: v.pixels, d: this.distanceFromCamera(this.system.pos[v.body.index]), body: v.body });
    }
    // Behind a body: when close, test the line of sight against the sphere itself (the flat disk estimate is too small
    // when the body fills the view); far away the disk on the screen is enough.
    const cam = this.camera.position;
    const behindSphere = (k: (typeof disks)[number], p: V3) => {
      const c = relative(this.system.pos[k.body.index], this.origin, new Vector3()).sub(cam);
      const q = relative(p, this.origin, new Vector3()).sub(cam);
      const len = q.length();
      const t = c.dot(q) / len;
      if (t <= 0 || t >= len) return false;
      const r = Math.min(k.body.radius ?? Infinity, k.body.radiusPolar ?? Infinity, k.body.radiusEq ?? Infinity) * 0.995;
      return c.lengthSq() - t * t < r * r;
    };
    const hidden = (x: number, y: number, dist: number, self?: Body, p?: V3) =>
      disks.some(k => k.body !== self && k.d < dist &&
        (p && k.r > 200 ? behindSphere(k, p) : Math.hypot(k.x - x, k.y - y) < k.r));
    for (const b of this.system.bodies) {
      if (!this.system.known(b) || (this.demoView && !this.demoView.trip && b.id === 'earth')) continue;
      if (!this.bodyShown(b) && !chain.has(b)) continue;
      const s = this.screen(this.system.pos[b.index], sp);
      if (!s) continue;
      const isFocus = this.focus.type === 'body' && this.focus.body === b;
      if (b.parentBody && !chain.has(b) && b.id !== visited) {
        if (b.orbit && this.zoomFit(b.orbit.a) < 0.3) continue;
        if (b.comet && this.zoomFit(length(this.system.pos[b.index])) < 0.3) continue;
        // A Lagrange point belongs to its planet: hide it while it sits on the planet on screen.
        const anchor = b.lagrange ? this.system.get(b.lagrange.of)! : b.parentBody;
        const p = this.screen(this.system.pos[anchor.index], pp);
        if (p && Math.hypot(p.x - s.x, p.y - s.y) < 16) continue;
      }
      if (hidden(s.x, s.y, this.distanceFromCamera(this.system.pos[b.index]), b, this.system.pos[b.index])) continue;
      const disk = viewByBody.get(b)?.pixels ?? 0;
      const r = b.radius ?? 1;
      const priority = isFocus ? 1000 : chain.has(b) ? 600 : b.kind === 'star' ? 700 : b.kind === 'planet' ? 500
        : b.kind === 'dwarf' || b.kind === 'hypothetical' ? 400 : b.kind === 'spacecraft' ? 140 : b.lagrange ? (b.lagrange.of === pair ? 580 : 135) : b.kind === 'moon' ? 100 + Math.log10(r + 1) * 60 : 150 + Math.log10(r + 1) * 20;
      items.push({ x: s.x, y: s.y, text: b.kind === 'hypothetical' ? `${bodyName(b)} (?)` : bodyName(b), color: KIND_LABEL_COLOR[b.kind] ?? '#ccc', priority,
        target: { type: 'body', body: b }, dot: disk < 2.5 && b.kind !== 'star' && !(isFocus && modelPx > 8), disk: isFocus && modelPx > 8 ? modelPx : Math.min(disk, 4000), focus: isFocus });
    }
    if (this.settings.stars) {
      // Only stars around the point looked at: the region the zoom shows.
      const reach = this.controls.distance * 1.5;
      const o = this.origin;
      for (const st of this.stars) {
        const key = 'star=' + st.name;
        const isFocus = key === focusKey;
        if (!st.planets && !st.proper && !isFocus) continue;
        const pos = starPosKm(st);
        if (!isFocus && Math.hypot(pos[0] - o[0], pos[1] - o[1], pos[2] - o[2]) > reach) continue;
        const s = this.screen(pos, sp);
        if (!s || hidden(s.x, s.y, Infinity)) continue;
        items.push({ x: s.x, y: s.y, text: st.name, color: st.planets ? '#9fe3d0' : '#e6dcc0',
          priority: isFocus ? 1000 : (st.planets ? 120 : 60) - (st.absmag ?? 10), target: { type: 'star', star: st },
          dot: !!st.planets, disk: 0, focus: isFocus });
      }
    }
    const marks = site ? [...this.marks, ...site.things.map(x => ({ body: this.system.get('moon')!, lat: x.lat, lon: x.lon, text: () => x[lang()] }))] : this.marks;
    for (const m of marks) {
      const p = add(this.system.pos[m.body.index], scale(this.system.ground(m.body, m.lat, m.lon), site ? 1 : 1.002)), s = this.screen(p, sp);
      if (s && !hidden(s.x, s.y, this.distanceFromCamera(p), undefined, p)) items.push({ x: s.x, y: s.y, text: m.text(), color: '#ffc46b', priority: 940, dot: true, disk: 0 });
    }
    for (const l of this.demoView?.labels() ?? []) {
      const s = this.screen(l.p, sp);
      if (s && !hidden(s.x, s.y, this.distanceFromCamera(l.p), undefined, l.p)) items.push({ x: s.x, y: s.y, text: l.text, color: l.color, priority: l.priority, dot: l.dot, disk: l.dot ? 0 : 18 });
    }
    if (this.exo) {
      const star = this.exo.star;
      const ss = this.screen(starPosKm(star), { x: 0, y: 0 });
      for (const p of star.planets ?? []) {
        const pos = this.exo.positions.get(p) ?? exoPosition(p, star, this.days);
        const s = this.screen(pos, sp);
        if (!s) continue;
        const isFocus = this.focus.type === 'exo' && this.focus.planet === p;
        if (!isFocus && ss && Math.hypot(ss.x - s.x, ss.y - s.y) < 16) continue;
        const disk = ((planetRadius(p)?.km ?? 6000) / Math.max(1e-9, this.distanceFromCamera(pos))) * this.focalPx;
        items.push({ x: s.x, y: s.y, text: p.name, color: '#a9d6ff', priority: isFocus ? 1000 : 550,
          target: { type: 'exo', star, planet: p as ExoplanetData }, dot: disk < 2.5, disk: Math.min(disk, 4000), focus: isFocus });
      }
    }
    return items;
  }
}

/** Direction (ecliptic J2000) of a right ascension and declination in degrees. */
function eclipticDirection(ra: number, dec: number): V3 {
  return eclipticFromEquatorial(equatorialDirection(ra, dec));
}

function tCompass(key: string): string {
  return t(`compass.${key}`);
}

function lang(): 'de' | 'en' {
  return currentLang;
}
