// The picture of the trips in the second flight school (src/astro/trips.ts): launch, flight to the Moon, gathering speed at Jupiter.
// Lines and ship lie halfway to the eye as in flight.ts, so they are always in front; the ship is drawn far too large.
import { AdditiveBlending, CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, type PerspectiveCamera, Quaternion, type Scene, Vector3 } from 'three';
import { type V3, add, cross, dot, length, normalize, scale, sub } from '../astro/math';
import type { SolarSystem } from '../astro/system';
import { daysFromDate } from '../astro/time';
import { Launch, MOON_DAY, type Mark, MoonTrip, Swing, type Trip, type TripId } from '../astro/trips';
import { fmt, t } from '../i18n';
import { relative, toThree } from './convert';
import { Arrow, type FlightLabel, GRAVITY, OLD, Path, SHIP, STATION, TARGET, fillModel, freeAll, nearer } from './flight';

/** Cape Canaveral in the late morning there, so the Sun stands behind the one who looks. */
const CAPE = [28.5, -80.6], LAUNCH = daysFromDate(Date.parse('2026-12-21T16:00Z')), SWING = daysFromDate(Date.parse('2026-12-21T12:00Z'));
const COLOR: Record<Mark['look'], string> = { now: SHIP, old: OLD, goal: TARGET, theirs: STATION, gravity: GRAVITY };

export class TripView {
  readonly docking = null;
  readonly flight = null;
  trip!: Trip;
  private day = 0;
  private root = new Group();
  private ship = new Group();
  private rocket = new Group();
  private flame: Mesh;
  private paths = { now: new Path(SHIP, 3, 0.95, false), old: new Path(OLD, 2, 0.7, true), goal: new Path(TARGET, 2, 0.6, true), theirs: new Path(STATION, 2, 0.75, false) };
  private arrows = [new Arrow(SHIP), new Arrow(STATION)];
  private turn = new Quaternion();
  private first = true;
  private eye: V3 = [0, 0, 0];
  /** The middle of the view glides to a new place. */
  private beside: V3 | null = null;

  constructor(private system: SolarSystem, private scene: Scene) {
    this.flame = new Mesh(new ConeGeometry(1, 1, 24, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
      new MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false, toneMapped: false }));
    // A plain rocket of two stages, 20 units long.
    const part = (g: CylinderGeometry | CapsuleGeometry | ConeGeometry, color: string, y: number) => {
      const m = new Mesh(g, new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, roughness: 0.6 }));
      m.position.y = y;
      this.rocket.add(m);
    };
    part(new CylinderGeometry(1.15, 1.15, 11, 24), '#e9edf2', -4.5);
    part(new CylinderGeometry(1.17, 1.17, 0.9, 24), '#2c3442', 1.2);
    part(new CylinderGeometry(1.15, 1.15, 4.5, 24), '#e9edf2', 3.9);
    part(new ConeGeometry(1.15, 3.4, 24), '#ff9d57', 7.8);
    part(new CylinderGeometry(0.6, 1, 1, 24), '#2c3442', -10.4);
    this.rocket.visible = false;
    this.root.add(this.ship, this.rocket, this.flame, ...Object.values(this.paths).flatMap(l => [l.line, l.behind]), ...this.arrows.map(a => a.group));
    scene.add(this.root);
    void fillModel('orion', this.ship);
  }
  dispose() {
    this.scene.remove(this.root);
    freeAll(this.root);
  }

  start(id: TripId, manual: boolean): { from: V3; dist: number } {
    this.first = true;
    this.beside = null;
    if (id === 'launch') {
      this.system.update(this.day = LAUNCH);
      const { x, y, z } = this.system.frame(this.system.get('earth')!), [lat, lon] = CAPE.map(a => (a * Math.PI) / 180);
      const east = sub(scale(y, Math.cos(lon)), scale(x, Math.sin(lon))), out = add(scale(x, Math.cos(lon)), scale(y, Math.sin(lon)));
      this.trip = new Launch({ up: add(scale(out, Math.cos(lat)), scale(z, Math.sin(lat))), east, lat });
    } else if (id === 'swing') {
      const jupiter = this.system.get('jupiter')!.index, at = (d: number) => {
        this.system.update(d);
        return [...this.system.pos[jupiter]] as V3;
      };
      const way = scale(sub(at(SWING + 0.5), at(SWING - 0.5)), 1 / 86400), along = normalize(way), out = normalize(at(this.day = SWING));
      this.trip = new Swing(normalize(sub(out, scale(along, dot(out, along)))), along, length(way));
    } else {
      this.system.update(this.day = MOON_DAY);
      const trip = this.trip = new MoonTrip(id, manual);
      trip.sun = normalize(scale(this.system.pos[this.system.get('earth')!.index], -1));
    }
    return this.trip.view;
  }

  get model(): Trip { return this.trip; }
  get days() { return this.day + this.trip.t / 86400; }
  get frame() { return null; }
  get body() { return this.trip.view.body; }
  /** The middle of the view, counted from the body's. */
  get anchor(): V3 | null { return this.beside; }
  /** How near one can come, km (the middle of the view may lie far from the ground). */
  get nearest(): number | null { return this.trip instanceof Launch ? 600 : null; }

  update(dt: number, origin: V3, camera: PerspectiveCamera, focalPx: number) {
    if (this.trip instanceof Launch) this.trip.follow = camera.aspect < 1;
    const { view } = this.trip, pic = this.trip.picture(), base = this.system.pos[this.system.get(view.body)!.index];
    const wish = view.beside ?? [0, 0, 0] as V3;
    this.beside = this.beside && view.body === 'earth' ? add(this.beside, scale(sub(wish, this.beside), 1 - Math.exp(-dt * 2.5))) : wish;
    const c = camera.position, eye: V3 = this.eye = [origin[0] + c.x, origin[1] - c.z, origin[2] + c.y];
    const km = (p: V3, px: number) => (relative(p, origin).distanceTo(c) / focalPx) * px, at = (p: V3) => nearer(add(base, p), eye);
    for (const [look, path] of Object.entries(this.paths)) {
      path.line.visible = path.behind.visible = false;
      const l = pic.lines.find(x => x.look === look);
      if (l && l.points.length > 1) path.way(l.points.map(at), origin);
    }
    const here = at(pic.ship), g = pic.rocket ? this.rocket : this.ship, other = pic.rocket ? this.ship : this.rocket;
    other.visible = false;
    g.visible = true;
    const y = normalize(pic.tip), side = normalize(sub(eye, here)), z = normalize(cross(y, Math.abs(dot(y, side)) > 0.97 ? normalize(cross(y, [0.3, 0.5, 0.8])) : side));
    const want = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(toThree(cross(y, z)), toThree(y), toThree(z)));
    if (this.first) this.turn.copy(want);
    else this.turn.slerp(want, 1 - Math.exp(-dt * 5));
    this.first = false;
    g.quaternion.copy(this.turn);
    relative(here, origin, g.position);
    const size = km(here, 64) / (pic.rocket ? 20 : 19);
    g.scale.setScalar(size);
    this.flame.visible = pic.burning;
    if (pic.burning) {
      this.flame.quaternion.copy(this.turn);
      this.flame.position.copy(g.position).add(new Vector3(0, pic.rocket ? -10.6 : -4.3, 0).multiplyScalar(size).applyQuaternion(this.turn));
      this.flame.scale.set(1.5 * size, 15 * size * (0.85 + 0.3 * Math.random()), 1.5 * size);
    }
    this.arrows.forEach((a, k) => {
      const x = pic.arrows?.[k];
      a.group.visible = false;
      if (x) a.show(at(x.at), x.dir, km(at(x.at), x.px), origin);
    });
  }

  labels(): FlightLabel[] {
    const base = this.system.pos[this.system.get(this.trip.view.body)!.index];
    return this.trip.picture().marks.map((m, k) => {
      const n = m.n === undefined ? '' : `${fmt(Math.round(m.n / 10) * 10, 5)} km`, ship = m.key === 'ship';
      // Where it is drawn, so nothing hides it.
      return { p: nearer(add(base, m.p), this.eye), text: m.key ? t(`flight.mark.${m.key}`, { n }) : n, color: COLOR[m.look], dot: ship ? !this.ship.userData.ready : !!m.dot, priority: 950 - k * 10 };
    });
  }
}
