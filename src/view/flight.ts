// The picture of the flight in the tour about orbits (src/astro/flight.ts): orbit lines, ship and station drawn far too large so one
// sees them, the flame, arrows; and the last metres of docking in true size.
import { AdditiveBlending, Color, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, type MeshStandardMaterial, type Object3D, type PerspectiveCamera, Quaternion, type Scene, Vector3 } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { conicPoint } from '../astro/conic';
import { wingAngles } from '../astro/attitude';
import { DEMOS, type DemoId, Docking, EARTH, Flight, type Orbit, PORT, circling, direction, orbitOf } from '../astro/flight';
import { type V3, add, cross, dot, length, normalize, scale, sub } from '../astro/math';
import type { SolarSystem } from '../astro/system';
import { daysFromDate } from '../astro/time';
import { fmt, t } from '../i18n';
import { relative, toThree } from './convert';
import { loadModel } from './models';

/** The made-up flight happens on this day (only the place of the Sun and the turn of the Earth depend on it). */
const DAY = daysFromDate(Date.parse('2026-12-21T12:00Z'));
const SEGMENTS = 360;
export const SHIP = '#ffc46b', STATION = '#8fe3b4', OLD = '#8ea3c4', TARGET = '#7fb4ff', GRAVITY = '#ff8f8f';
/** Looked at while docking: between station and ship, metres ahead of the station's middle. */
const MIDDLE = 30;

export interface FlightLabel { p: V3; text: string; color: string; dot: boolean; priority: number }

const unit = (yaw: number, pitch: number): V3 => [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)];

const NEARER = 0.5;
/** Halfway to the eye: looks the same from there, but nothing of the Earth is in front of it. */
export const nearer = (p: V3, eye: V3 | null): V3 => (eye ? add(eye, scale(sub(p, eye), NEARER)) : p);

/** A line of constant width on the screen (px); dashed: every other piece. */
export class Path {
  readonly line: LineSegments2;
  /** The part behind the Earth, faint (only when the orbit is seen at a slant). */
  readonly behind: LineSegments2;
  private data: Float32Array;
  constructor(color: string, width: number, opacity: number, private dashed: boolean) {
    const n = dashed ? SEGMENTS / 3 : SEGMENTS;
    this.data = new Float32Array(n * 6);
    const geo = new LineSegmentsGeometry();
    geo.setPositions(this.data);
    this.line = new LineSegments2(geo, new LineMaterial({ color: new Color(color).getHex(), linewidth: width, transparent: true, opacity, depthWrite: false }));
    this.behind = new LineSegments2(geo, new LineMaterial({ color: new Color(color).getHex(), linewidth: width, transparent: true, opacity: opacity * 0.3, depthWrite: false, depthTest: false }));
    for (const l of [this.line, this.behind]) {
      l.frustumCulled = false;
      l.visible = false;
    }
  }
  orbit(o: Orbit, earth: V3, origin: V3, eye: V3 | null) {
    const n = this.data.length / 6, step = (2 * Math.PI) / n, part = this.dashed ? 0.5 : 1;
    const at = (nu: number) => nearer(add(earth, conicPoint({ ...o, tp: 0 }, nu)), eye);
    for (let k = 0; k < n; k++) this.put(k, at(k * step), at((k + part) * step), origin);
    this.done();
    this.behind.visible = !eye;
  }
  straight(a: V3, b: V3, origin: V3) {
    const n = this.data.length / 6, way = sub(b, a), part = this.dashed ? 0.5 : 1;
    for (let k = 0; k < n; k++) this.put(k, add(a, scale(way, k / n)), add(a, scale(way, (k + part) / n)), origin);
    this.done();
  }
  /** Through many points; dashed: in pieces of equal length. */
  way(points: V3[], origin: V3) {
    if (this.dashed) {
      const far = [0];
      for (let k = 1; k < points.length; k++) far.push(far[k - 1] + length(sub(points[k], points[k - 1])));
      const n = this.data.length / 6, piece = far[far.length - 1] / n;
      let j = 0;
      const at = (s: number): V3 => {
        while (j < far.length - 2 && far[j + 1] < s) j++;
        return add(points[j], scale(sub(points[j + 1], points[j]), Math.min(1, (s - far[j]) / (far[j + 1] - far[j] || 1))));
      };
      for (let k = 0; k < n; k++) this.put(k, at(k * piece), at((k + 0.5) * piece), origin);
    } else {
      // A geometry never draws more pieces than it had at first: a longer line needs a new one. What is left over lies on the end.
      let n = this.data.length / 6;
      if (points.length - 1 > n) {
        while (n < points.length - 1) n *= 2;
        this.data = new Float32Array(n * 6);
        const old = this.line.geometry;
        this.line.geometry = this.behind.geometry = new LineSegmentsGeometry();
        old.dispose();
      }
      const end = points.length - 1;
      for (let k = 0; k < n; k++) this.put(k, points[Math.min(k, end)], points[Math.min(k + 1, end)], origin);
    }
    this.done();
  }
  private put(k: number, a: V3, b: V3, origin: V3) {
    this.data.set([a[0] - origin[0], a[2] - origin[2], origin[1] - a[1], b[0] - origin[0], b[2] - origin[2], origin[1] - b[1]], k * 6);
  }
  private done() {
    this.line.geometry.setPositions(this.data);
    this.line.visible = true;
  }
}

export class Arrow {
  readonly group = new Group();
  constructor(color: string) {
    const m = new MeshBasicMaterial({ color, toneMapped: false });
    const shaft = new Mesh(new CylinderGeometry(0.022, 0.022, 0.8, 10), m), tip = new Mesh(new ConeGeometry(0.075, 0.22, 16), m);
    shaft.position.y = 0.4;
    tip.position.y = 0.89;
    this.group.add(shaft, tip);
    this.group.visible = false;
  }
  show(at: V3, dir: V3, size: number, origin: V3) {
    relative(at, origin, this.group.position);
    this.group.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), toThree(normalize(dir)).normalize());
    this.group.scale.setScalar(size);
    this.group.visible = true;
  }
}

/** Loads a model as a sign on a map: with some light of its own, so the night side does not swallow it. */
export async function fillModel(file: 'orion' | 'tiangong', into: Group, each: (o: Object3D) => void = () => {}) {
  try {
    const model = await loadModel(file);
    model.traverse(o => {
      each(o);
      if (!(o instanceof Mesh)) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as MeshStandardMaterial[]) {
        m.emissiveMap = m.map;
        m.emissive.copy(m.color).multiplyScalar(0.3);
      }
    });
    into.add(model);
    into.userData.ready = true;
  } catch (e) {
    console.warn('model', file, e); // a dot shows where it is
  }
}
export function freeAll(root: Group) {
  root.traverse(o => {
    const m = o as Mesh;
    m.geometry?.dispose();
    for (const x of m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : []) x.dispose();
  });
}

export class FlightView {
  readonly trip = null;
  readonly body = 'earth';
  flight: Flight | null = null;
  docking: Docking | null = null;
  manual = false;
  private root = new Group();
  private ship = new Group();
  private station = new Group();
  private wings: { node: { rotation: { x: number; z: number } }; truss: boolean }[] = [];
  private flame: Mesh;
  private jet: Mesh;
  private now = new Path(SHIP, 3, 0.95, false);
  private old = new Path(OLD, 2, 0.7, true);
  private goal = new Path(TARGET, 2, 0.8, true);
  private theirs = new Path(STATION, 2, 0.75, false);
  private speed = new Arrow(SHIP);
  private gravity = new Arrow(GRAVITY);
  private turn = new Quaternion();
  private first = true;
  /** Axes of the orbit: the bottom of the picture, and 90° ahead. */
  private axes: [V3, V3] = [[1, 0, 0], [0, 1, 0]];
  private look: V3 = [0, 0, 1];
  private flicker = 0;
  private slanted = false;

  constructor(private system: SolarSystem, private scene: Scene) {
    this.flame = new Mesh(new ConeGeometry(1, 1, 24, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
      new MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.jet = new Mesh(new ConeGeometry(1, 1, 16, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
      new MeshBasicMaterial({ color: '#dbe9ff', transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.ship.add(this.flame);
    this.root.add(this.ship, this.station, this.jet, ...[this.now, this.old, this.goal, this.theirs].flatMap(l => [l.line, l.behind]), this.speed.group, this.gravity.group);
    scene.add(this.root);
    void fillModel('orion', this.ship);
    void fillModel('tiangong', this.station, o => { if (/^(alpha|beta)_/.test(o.name)) this.wings.push({ node: o, truss: o.name.startsWith('alpha') }); });
  }

  dispose() {
    this.scene.remove(this.root);
    freeAll(this.root);
  }

  /** Starts a show or a flight of one's own; returns where to look from and how far off. */
  start(id: DemoId | 'dock', manual: boolean): { from: V3; dist: number } {
    this.manual = manual;
    this.first = true;
    this.flight = this.docking = null;
    this.system.update(DAY);
    const toSun = normalize(scale(this.system.pos[this.system.get('earth')!.index], -1)), yaw = Math.atan2(toSun[1], toSun[0]);
    // From the Sun's side and above; the plane leans a little against the view, so one sees that it is a circle in space.
    const eye = unit(yaw + 0.35, 0.75), up = normalize(cross(cross(eye, [0, 0, 1]), eye));
    this.slanted = id === 'plane';
    const tilt = this.slanted ? 0.75 : 0.1, normal = normalize(add(scale(eye, Math.cos(tilt)), scale(up, Math.sin(tilt))));
    const x = normalize(sub(scale(up, -1), scale(normal, dot(scale(up, -1), normal))));
    this.axes = [x, cross(normal, x)];
    this.look = eye;
    if (id === 'dock') {
      // High in the north, where the Earth lies at the bottom of the picture; seen from the side of the Sun.
      const out = unit(yaw, 1.1), right = normalize(sub(toSun, scale(out, dot(toSun, out))));
      this.axes = [out, cross(out, right)];
      this.docking = new Docking(manual);
      const { ahead } = this.local();
      return { from: add(add(scale(ahead, manual ? 1 : 0.62), scale(out, 0.4)), scale(right, manual ? 0.35 : 0.8)), dist: 0.15 };
    }
    this.flight = new Flight(DEMOS[id], manual, this.axes);
    const { height, target } = DEMOS[id] as { height: number; target?: number };
    const top = id === 'raise' ? 4250 : id === 'up' ? 5700 : Math.max(height, target ?? 0);
    return { from: eye, dist: (EARTH + top) * 2.85 };
  }

  get model(): Flight | Docking { return (this.flight ?? this.docking)!; }
  get nearest(): number | null { return this.docking ? 0.03 : null; }
  get days() { return DAY + this.model.t / 86400; }

  /** The station while docking: its place and the axes that turn with it. */
  private local() {
    const s = orbitOf(circling(420, 0, this.axes)), at = circling(420, (this.docking!.t / s.period) * 360, this.axes);
    const ahead = normalize(at.v), out = normalize(at.r);
    return { at: at.r, ahead, out, right: cross(ahead, out) };
  }
  private place(p: V3): V3 {
    const { at, ahead, out, right } = this.local();
    return add(at, add(add(scale(ahead, p[0] / 1000), scale(out, p[1] / 1000)), scale(right, p[2] / 1000)));
  }

  /** While docking the view's middle is not the Earth's: how far off it (km); and how the axes there lie, to turn with them. */
  get anchor(): V3 | null {
    return this.docking ? this.place([MIDDLE, 0, 0]) : null;
  }
  get frame() {
    if (!this.docking) return null;
    const { ahead, out, right } = this.local();
    return { x: ahead, y: out, z: right };
  }

  update(dt: number, origin: V3, camera: PerspectiveCamera, focalPx: number) {
    const earth = this.system.pos[this.system.get('earth')!.index];
    for (const l of [this.now, this.old, this.goal, this.theirs]) l.line.visible = l.behind.visible = false;
    this.speed.group.visible = this.gravity.group.visible = this.jet.visible = false;
    this.flicker = 0.85 + 0.3 * Math.random();
    if (this.docking) return this.close(dt, origin, earth, this.docking);
    const f = this.flight!, o = f.orbit, at = add(earth, f.ship.r);
    // Seen from above, a low orbit would vanish behind the Earth's edge at the top: drawn as on a map, all of it in front.
    const c = camera.position, eye: V3 | null = this.slanted ? null : [origin[0] + c.x, origin[1] - c.z, origin[2] + c.y];
    if (f.demo.target) this.goal.orbit(orbitOf(circling(f.demo.target, 0, this.axes)), earth, origin, eye);
    if (f.old) this.old.orbit(f.old, earth, origin, eye);
    if (f.station) this.theirs.orbit(orbitOf(f.station), earth, origin, eye);
    if (o.e < 1) this.now.orbit(o, earth, origin, eye);
    // So large on the screen, whatever the distance.
    const km = (p: V3, px: number) => (relative(p, origin).distanceTo(camera.position) / focalPx) * px;
    const tip = f.aim ?? normalize(f.ship.v);
    const here = nearer(at, eye);
    this.lay(this.ship, here, tip, this.look, km(here, 64) / 19, dt, origin);
    this.flame.visible = f.burning;
    this.flame.position.set(0, -4.3, 0);
    this.flame.scale.set(1.5, 15 * this.flicker, 1.5);
    this.station.visible = !!f.station;
    if (f.station) {
      const p = nearer(add(earth, f.station.r), eye), out = normalize(f.station.r), ahead = normalize(f.station.v);
      this.stand(p, ahead, out, km(p, 60) / 56, origin);
    }
    if (f.demo.arrows) {
      this.speed.show(here, f.ship.v, km(here, 110), origin);
      this.gravity.show(here, scale(f.ship.r, -1), km(here, 90), origin);
    }
  }

  private close(dt: number, origin: V3, earth: V3, d: Docking) {
    const { ahead, out, right } = this.local(), at = add(earth, this.place(d.p));
    this.stand(add(earth, this.place([0, 0, 0])), ahead, out, 0.001, origin);
    this.station.visible = true;
    this.lay(this.ship, at, scale(ahead, -1), out, 0.001, dt, origin);
    this.flame.visible = false;
    if (d.jet) {
      const push = add(add(scale(ahead, d.jet[0]), scale(out, d.jet[1])), scale(right, d.jet[2]));
      relative(add(at, scale(push, -0.0024)), origin, this.jet.position);
      this.jet.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), toThree(push).normalize());
      this.jet.scale.set(0.0009, 0.006 * this.flicker, 0.0009);
      this.jet.visible = true;
    }
    if (!d.ended) this.goal.straight(add(earth, this.place([8.4, 0, 0])), add(earth, this.place([70, 0, 0])), origin);
  }

  /** The station as it flies: ahead and away from the Earth; its wings to the Sun. */
  private stand(p: V3, ahead: V3, out: V3, size: number, origin: V3) {
    const right = cross(ahead, out), g = this.station, sun = normalize(scale(p, -1));
    relative(p, origin, g.position);
    g.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(toThree(ahead), toThree(out), toThree(right)));
    g.scale.setScalar(size);
    const a = wingAngles([dot(sun, ahead), dot(sun, out), dot(sun, right)], 'pZ');
    for (const w of this.wings) {
      if (w.truss) w.node.rotation.z = a.truss;
      else w.node.rotation.x = a.length;
    }
  }

  /** The ship with its tip (y) in a direction; it takes a moment to turn. */
  private lay(g: Group, p: V3, tip: V3, side: V3, size: number, dt: number, origin: V3) {
    const y = normalize(tip), z = normalize(cross(y, Math.abs(dot(y, side)) > 0.95 ? this.axes[0] : side)), x = cross(y, z);
    const want = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(toThree(x), toThree(y), toThree(z)));
    if (this.first) this.turn.copy(want);
    else this.turn.slerp(want, 1 - Math.exp(-dt * 5));
    this.first = false;
    g.quaternion.copy(this.turn);
    relative(p, origin, g.position);
    g.scale.setScalar(size);
  }

  labels(): FlightLabel[] {
    const earth = this.system.pos[this.system.get('earth')!.index], list: FlightLabel[] = [];
    if (this.docking) {
      if (!this.docking.ended) list.push({ p: add(earth, this.place([PORT - 3.32, 0, 0])), text: t('flight.port'), color: TARGET, dot: true, priority: 900 });
      return list;
    }
    const f = this.flight!, o = f.orbit, at = add(earth, f.ship.r), km = (h: number) => `${fmt(Math.round(h / 10) * 10, 4)} km`;
    list.push({ p: at, text: t('flight.ship'), color: SHIP, dot: !this.ship.userData.ready, priority: 950 });
    if (f.station) list.push({ p: add(earth, f.station.r), text: t('flight.station'), color: STATION, dot: !this.station.userData.ready, priority: 940 });
    // On a circle there is no highest point worth a name.
    if (o.e < 1 && o.high - o.low > 25) {
      list.push({ p: add(earth, conicPoint({ ...o, tp: 0 }, Math.PI)), text: `Apoapsis ${km(o.high)}`, color: SHIP, dot: true, priority: 930 },
        { p: add(earth, conicPoint({ ...o, tp: 0 }, 0)), text: `Periapsis ${o.low < 0 ? t('flight.ground') : km(o.low)}`, color: SHIP, dot: true, priority: 920 });
    }
    if (f.demo.target) list.push({ p: add(earth, circling(f.demo.target, 135, this.axes).r), text: km(f.demo.target), color: TARGET, dot: false, priority: 910 });
    if (f.demo.arrows) {
      const d = 0.16 * (EARTH + f.height);
      list.push({ p: add(at, scale(direction(f.ship, 'forward'), d * 1.6)), text: t('flight.speed'), color: SHIP, dot: false, priority: 900 },
        { p: add(at, scale(normalize(f.ship.r), -d * 1.25)), text: t('flight.gravity'), color: GRAVITY, dot: false, priority: 890 });
    }
    return list;
  }
}
