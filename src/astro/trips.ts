// Farther than one orbit, for the second flight school: a launch from the ground, a flight to the Moon (the pull of Earth and Moon
// together, the Moon where it really is), and gathering speed at Jupiter. Ships are made up. Seconds, km, km/s.
// Each trip describes its own picture (lines, ship, arrows, names); src/view/flight.ts draws it.
import { type Conic, conicPosition } from './conic';
import { AIR, type Dir, EARTH, GM, THRUST, type State, circling, direction, orbitOf } from './flight';
import { type V3, add, cross, dot, length, normalize, rotate, scale, sub } from './math';
import { moonPosition } from './moon';

export interface Line { points: V3[]; look: 'now' | 'old' | 'goal' | 'theirs' }
export interface Mark { p: V3; key?: string; n?: number; look: Line['look'] | 'gravity'; dot?: boolean }
/** What there is to see, in km from the middle of `body`. */
export interface Picture {
  lines: Line[];
  marks: Mark[];
  ship: V3;
  /** Where its tip points, and whether the engine pushes. */
  tip: V3;
  burning: boolean;
  rocket?: boolean;
  arrows?: { at: V3; dir: V3; px: number; look: Mark['look'] }[];
}
/** Where to look from: direction towards the eye, distance, and a point beside the body's middle. */
export interface View { name: string; body: string; from: V3; dist: number; beside?: V3 }
export interface Value { key: string; v: number; unit: 'km' | 'km/s' | 'm/s' | 'min' | 'days' }

export abstract class Trip {
  t = 0;
  used = 0;
  rate = 0;
  say = '';
  ended: string | null = null;
  won = false;
  stars = 0;
  press: Dir | null = null;
  pace: number;
  burning = false;
  protected readonly pads: readonly Dir[] = [];
  constructor(readonly manual: boolean) { this.pace = manual ? 1 / 4 : 1; }
  get pad(): readonly Dir[] { return this.pads; }
  abstract get view(): View;
  abstract advance(dt: number): void;
  abstract picture(): Picture;
  abstract values(): Value[];
  /** Ways to look, when flying oneself. */
  readonly views: readonly string[] = [];
  look(_name: string) {}
}

// ---------- to the Moon ----------
export const GM_MOON = 4902.8, MOON = 1737.4;
/** Days since J2000 at the start: 1 January 2027, 12:00 UTC; the Moon as it really stands then. */
export const MOON_DAY = 9862;
const HOUR = 3600, TABLE_H = 2, table = new Map<number, V3>();
const place = (k: number) => {
  let p = table.get(k);
  if (!p) table.set(k, p = moonPosition(MOON_DAY + (k * TABLE_H) / 24));
  return p;
};

/** The Moon from the Earth, t seconds after the start (a curve through places two hours apart: within a few metres). */
export function moonAt(t: number): V3 {
  const u = t / (TABLE_H * HOUR), k = Math.floor(u), f = u - k, [a, b, c, d] = [place(k - 1), place(k), place(k + 1), place(k + 2)];
  const w = [-f * (f - 1) * (f - 2) / 6, (f + 1) * (f - 1) * (f - 2) / 2, -(f + 1) * f * (f - 2) / 2, (f + 1) * f * (f - 1) / 6];
  return [0, 1, 2].map(i => a[i] * w[0] + b[i] * w[1] + c[i] * w[2] + d[i] * w[3]) as V3;
}
export const moonSpeed = (t: number): V3 => scale(sub(moonAt(t + 60), moonAt(t - 60)), 1 / 120);

function pull(r: V3, t: number): V3 {
  const m = moonAt(t), d = sub(r, m);
  // The Moon pulls the Earth too, and all is counted from the Earth.
  return sub(scale(r, -GM / length(r) ** 3), add(scale(d, GM_MOON / length(d) ** 3), scale(m, GM_MOON / length(m) ** 3)));
}
/** A step that suits the place: a small share of the time an orbit there takes. */
const stride = (r: V3, t: number) => 0.025 * Math.min(Math.sqrt(length(r) ** 3 / GM), Math.sqrt(length(sub(r, moonAt(t))) ** 3 / GM_MOON));

/** One step (Runge–Kutta). */
function step({ r, v }: State, t: number, h: number): State {
  const a1 = pull(r, t), v2 = add(v, scale(a1, h / 2)), a2 = pull(add(r, scale(v, h / 2)), t + h / 2);
  const v3 = add(v, scale(a2, h / 2)), a3 = pull(add(r, scale(v2, h / 2)), t + h / 2), v4 = add(v, scale(a3, h)), a4 = pull(add(r, scale(v3, h)), t + h);
  return { r: add(r, scale(add(add(v, v4), scale(add(v2, v3), 2)), h / 6)), v: add(v, scale(add(add(a1, a4), scale(add(a2, a3), 2)), h / 6)) };
}
export function fly(s: State, t: number, seconds: number): State {
  for (let left = seconds; left > 1e-9;) {
    const h = Math.min(left, stride(s.r, t));
    s = step(s, t, h);
    t += h;
    left -= h;
  }
  return s;
}

export interface Plan {
  points: { t: number; r: V3 }[];
  /** Closest to the Moon: when, and the height above it, km. */
  near: { t: number; height: number } | null;
  /** The lowest point on coming back to the Earth after the Moon, km. */
  back: number | null;
  hits: 'earth' | 'moon' | null;
}
/** The way ahead without thrust, up to so many days, or once around a small orbit. */
export function ahead(s: State, t0: number, days = 9): Plan {
  const o = orbitOf(s), d0 = sub(s.r, moonAt(t0)), around = moonOrbit(s, t0);
  const until = t0 + (around && around.high < 60000 ? around.period * 1.02 : length(d0) > 70000 && o.high < 200000 ? o.period * 1.01 : days * 86400);
  const points = [{ t: t0, r: s.r }];
  let near: Plan['near'] = null, back: number | null = null, hits: Plan['hits'] = null, last = length(d0), was = length(s.r), falling = false;
  for (let t = t0, k = 0; t < until && k < 3000; k++) {
    const h = Math.min(until - t, stride(s.r, t));
    const n = step(s, t, h), dm = length(sub(n.r, moonAt(t + h))), de = length(n.r);
    s = n;
    t += h;
    points.push({ t, r: s.r });
    if (dm < last && dm < 66000) falling = true;
    if (falling && dm > last && !near) near = { t: t - h, height: last - MOON };
    if (near && de > was && back === null && was < 2e5) back = was - EARTH;
    last = dm;
    was = de;
    if (dm < MOON) hits = 'moon';
    if (de < EARTH) hits = 'earth';
    if (hits || back !== null) break;
  }
  if (hits === 'moon') near = { t: points[points.length - 1].t, height: 0 };
  return { points, near, back, hits };
}

/** The orbit around the Moon, if it stays there: heights above it and time for one round. */
export function moonOrbit(s: State, t: number): { low: number; high: number; period: number } | null {
  const r = sub(s.r, moonAt(t)), v = sub(s.v, moonSpeed(t)), d = length(r);
  const a = 1 / (2 / d - dot(v, v) / GM_MOON);
  if (d > 66000 || a <= 0) return null;
  const h = length(cross(r, v)), e = Math.sqrt(Math.max(0, 1 - h * h / GM_MOON / a));
  return { low: a * (1 - e) - MOON, high: a * (1 + e) - MOON, period: 2 * Math.PI * Math.sqrt(a ** 3 / GM_MOON) };
}

/** The first circle lies in the plane of the Moon's way; degrees count from the place of the Moon at the start. */
export function parking(deg: number): State {
  const m = normalize(moonAt(0)), n = normalize(cross(moonAt(0), moonSpeed(0)));
  return circling(PARK, deg, [m, cross(n, m)]);
}
export const PARK = 200;
/** Found by trying (tests/trips.test.ts): where to fire and how much (km/s), to swing around behind the Moon and home again. */
export const FIRE = { deg: -137.7, dv: 3.1625 };

/** Forwards at full thrust. */
export function burn(s: State, t: number, dv: number, dir: (s: State, t: number) => V3 = s => normalize(s.v)): { s: State; t: number } {
  for (let left = dv; left > 1e-9;) {
    const part = Math.min(left, THRUST);
    s = step({ r: s.r, v: add(s.v, scale(dir(s, t), part)) }, t, part / THRUST);
    t += part / THRUST;
    left -= part;
  }
  return { s, t };
}

export type MoonShow = 'moon' | 'pass' | 'brake';
export type TripId = MoonShow | 'launch' | 'swing';
export const TRIPS: readonly string[] = ['launch', 'moon', 'pass', 'brake', 'swing'];
export const isTrip = (id: string): id is TripId => TRIPS.includes(id);
export const MOON_TANK = 5;
/** Less than this (km/s) into an orbit around the Moon: three stars, two stars. */
export const MOON_STARS = [3.95, 4.3];

export class MoonTrip extends Trip {
  ship: State;
  plan!: Plan;
  private old: Plan | null = null;
  private where: 'near' | 'far' | 'moon' = 'near';
  private phase = 0;
  private left = 0;
  private wait = 0;
  private held = 0;
  private aim: V3 | null = null;
  protected readonly pads: readonly Dir[] = ['forward', 'back', 'up', 'down', 'left', 'right'];
  readonly views = ['near', 'far', 'moon'];
  /** Changes of the view by itself, each only once: after that it is up to the one who flies. */
  private seen = new Set<string>();

  constructor(readonly show: MoonShow, manual: boolean) {
    super(manual);
    this.ship = parking(FIRE.deg - (manual ? 120 : 70));
    // It comes to the place of the burn at t = 0.
    this.t = (-(manual ? 120 : 70) / 360) * orbitOf(this.ship).period;
    this.plan = ahead(this.ship, this.t);
    if (manual) this.say = 'waitPlace';
    else if (show === 'moon') this.say = 'parking';
    else {
      // From the burn straight to the last hours before the Moon.
      const p = parking(FIRE.deg), b = burn(p, 0, FIRE.dv), plan = ahead(b.s, b.t), start = plan.near!.t - 9 * HOUR;
      this.ship = fly(b.s, b.t, start - b.t);
      this.t = start;
      this.used = FIRE.dv;
      this.plan = ahead(this.ship, this.t);
      this.where = 'moon';
      this.say = 'comingIn';
    }
  }

  look(name: string) { this.where = name as 'near'; }
  get view(): View {
    const m = moonAt(this.t), n = normalize(cross(m, moonSpeed(this.t))), name = this.where;
    const from = normalize(add(n, scale(normalize(this.sun), 0.55)));
    if (name === 'near') return { name, body: 'earth', from, dist: 24000 };
    if (name === 'moon') return { name, body: 'moon', from, dist: this.show === 'pass' && !this.manual ? 30000 : 13000 };
    return { name, body: 'earth', from, dist: 860000, beside: scale(this.plan.near ? moonAt(this.plan.near.t) : m, 0.42) };
  }
  /** Direction to the Sun, set by the view. */
  sun: V3 = [1, 0, 0];

  /** Distance from the Moon's middle. */
  private get off() { return length(sub(this.ship.r, moonAt(this.t))); }
  private get atMoon() { return this.off < 66000; }

  advance(dt: number) {
    if (this.ended) return;
    if (this.manual) return this.byHand(dt);
    dt *= this.pace;
    for (let left = dt; left > 1e-6 && !this.ended;) left = this.play(left);
    this.rate *= this.pace;
  }

  private natural() {
    const a = Math.sqrt(length(this.ship.r) ** 3 / GM), b = Math.sqrt(this.off ** 3 / GM_MOON);
    return Math.min((2 * Math.PI * Math.min(a, b)) / 14, 40000);
  }
  private drift(dt: number, stop = Infinity): boolean {
    this.burning = false;
    this.rate = this.natural();
    const s = Math.min(dt * this.rate, Math.max(0, stop - this.t));
    this.ship = fly(this.ship, this.t, s);
    this.t += s;
    return this.t >= stop - 1e-6;
  }
  private next(say: string, wait = 0) {
    this.phase++;
    this.say = say;
    this.wait = wait;
    this.burning = false;
  }
  /** Steps of the shows; returns what is left of dt. */
  private play(dt: number): number {
    if (this.wait > 0) {
      this.rate = 1;
      this.wait -= dt;
      return 0;
    }
    const thrust = (dir: (s: State, t: number) => V3, done: () => void) => {
      this.burning = true;
      this.rate = 25;
      let dv = Math.min(this.left, THRUST * this.rate * dt);
      this.left -= dv;
      this.used += dv;
      this.aim = dir(this.ship, this.t);
      while (dv > 1e-9) {
        const part = Math.min(dv, THRUST);
        const b = burn(this.ship, this.t, part, dir);
        this.ship = b.s;
        this.t = b.t;
        dv -= part;
      }
      this.plan = ahead(this.ship, this.t);
      if (this.left <= 1e-9) done();
      return 0;
    };
    if (this.show === 'moon') {
      if (this.phase === 0) {
        // To the place of the burn.
        if (this.drift(dt, 0)) {
          this.next('burnMoon', 1.4);
          this.left = FIRE.dv;
          this.aim = normalize(this.ship.v);
        }
        return 0;
      }
      if (this.phase === 1) return thrust(s => normalize(s.v), () => { this.where = 'far'; this.next('longWay', 1); });
      if (this.phase === 2) {
        this.aim = null;
        if (this.drift(dt, this.plan.near!.t)) this.next('arrived', 4);
        return 0;
      }
      this.ended = 'done';
      return 0;
    }
    if (this.phase === 0) {
      if (this.drift(dt, this.plan.near!.t)) {
        if (this.show === 'brake') {
          this.old = this.plan;
          const v = sub(this.ship.v, moonSpeed(this.t)), d = this.off;
          this.left = length(v) - Math.sqrt(GM_MOON / d);
          this.aim = scale(normalize(v), -1);
          this.next('burnMoonBrake', 1.6);
        } else this.next('flung');
      }
      return 0;
    }
    if (this.show === 'brake') {
      if (this.phase === 1) return thrust((s, t) => scale(normalize(sub(s.v, moonSpeed(t))), -1), () => {
        this.next('moonOrbit');
        this.left = this.t + 2.2 * moonOrbit(this.ship, this.t)!.period;
      });
      this.aim = null;
      if (this.drift(dt, this.left)) this.ended = 'done';
      return 0;
    }
    // Around the Moon and home.
    if (this.phase === 1) {
      if (this.off > 60000) {
        this.where = 'far';
        this.next('homeFree', 1);
      } else this.drift(dt);
      return 0;
    }
    this.drift(dt);
    if (length(this.ship.r) < EARTH + 2000) this.ended = 'done';
    return 0;
  }

  private byHand(dt: number) {
    const fuel = MOON_TANK - this.used;
    if (this.press && fuel > 0) {
      if (!this.burning) this.old = this.plan;
      this.burning = true;
      this.held += dt;
      this.rate = 20 * Math.min(1, 2 * this.pace) * Math.min(1, 0.1 + this.held);
      const dv = Math.min(fuel, THRUST * this.rate * dt), press = this.press;
      const dir = (s: State, t: number) => direction(this.off < 66000 ? { r: sub(s.r, moonAt(t)), v: sub(s.v, moonSpeed(t)) } : s, press);
      this.aim = dir(this.ship, this.t);
      const b = burn(this.ship, this.t, dv, dir);
      this.ship = b.s;
      this.t = b.t;
      this.used += dv;
      this.plan = ahead(this.ship, this.t);
    } else {
      if (this.burning) this.plan = ahead(this.ship, this.t);
      this.aim = null;
      this.held = 0;
      this.drift(dt * this.pace);
      this.rate *= this.pace;
      // A round is flown: draw the next one.
      if (this.t > this.plan.points[this.plan.points.length - 1].t - 1) this.plan = ahead(this.ship, this.t);
    }
    if (this.off < MOON || length(this.ship.r) < EARTH + AIR) {
      this.ended = this.say = this.off < MOON ? 'crashMoon' : 'air';
      this.burning = false;
      return;
    }
    const around = moonOrbit(this.ship, this.t);
    if (!this.burning && around && around.low > 10 && around.high < 20000) {
      this.won = true;
      if (!this.stars) this.stars = this.used < MOON_STARS[0] ? 3 : this.used < MOON_STARS[1] ? 2 : 1;
      this.say = 'wonMoon';
      return;
    }
    if (this.won) return;
    if (this.atMoon) this.turnTo('moon');
    else if (!this.burning && this.plan.near) this.turnTo('far');
    const { near, hits } = this.plan;
    if (this.atMoon) this.say = this.off - MOON < 4000 || !near ? 'brakeNow' : 'brakeSoon';
    else if (near) this.say = hits === 'moon' ? 'tooClose' : near.height > 6000 ? 'closer' : 'onTheWay';
    else if (orbitOf(this.ship).high < 50000) this.say = this.beforeFire() < 25 ? 'fireNow' : 'waitPlace';
    else this.say = 'missing';
  }
  private turnTo(name: 'far' | 'moon') {
    if (this.seen.has(name)) return;
    this.seen.add(name);
    this.where = name;
  }
  /** Degrees until the good place for the burn (it moves with the Moon); just after it counts as there. */
  beforeFire(): number {
    const at = this.fireAt(), n = normalize(cross(moonAt(0), moonSpeed(0))), a = (Math.atan2(dot(cross(this.ship.r, at), n), dot(this.ship.r, at)) * 180) / Math.PI;
    return a < -12 ? a + 360 : Math.max(0, a);
  }
  private fireAt(): V3 {
    const n = normalize(cross(moonAt(0), moonSpeed(0))), turned = (Math.atan2(dot(cross(moonAt(0), moonAt(this.t)), n), dot(moonAt(0), moonAt(this.t))));
    return rotate(normalize(parking(FIRE.deg).r), n, turned);
  }

  picture(): Picture {
    const moon = this.where === 'moon', base = moon ? moonAt(this.t) : [0, 0, 0] as V3;
    // Around the Moon the way is drawn as seen from the Moon, else as from the Earth.
    const points = (p: Plan) => p.points.filter(q => !moon || length(sub(q.r, moonAt(q.t))) < 90000).map(q => (moon ? sub(q.r, moonAt(q.t)) : q.r));
    const lines: Line[] = [{ points: points(this.plan), look: 'now' }], marks: Mark[] = [];
    const ship = sub(this.ship.r, base);
    if (this.old && this.old !== this.plan) lines.push({ points: points(this.old), look: 'old' });
    marks.push({ p: ship, key: 'ship', look: 'now' });
    const { near } = this.plan;
    if (near && near.t > this.t + 60 && !moonOrbit(this.ship, this.t)) {
      const p = this.plan.points.find(q => q.t >= near.t)!;
      if (moon) marks.push({ p: sub(p.r, moonAt(p.t)), key: 'closest', n: near.height, look: 'now', dot: true });
      else if (this.where === 'far') marks.push({ p: moonAt(near.t), key: 'moonThen', look: 'goal', dot: true });
    }
    if (this.where === 'near' && this.used < 0.2) marks.push({ p: scale(this.fireAt(), EARTH + PARK), key: 'fireHere', look: 'goal', dot: true });
    const v = this.atMoon ? sub(this.ship.v, moonSpeed(this.t)) : this.ship.v;
    return { lines, marks, ship, tip: this.aim ?? normalize(v), burning: this.burning };
  }

  values(): Value[] {
    const atMoon = this.atMoon, o = moonOrbit(this.ship, this.t), e = orbitOf(this.ship);
    const v = atMoon ? length(sub(this.ship.v, moonSpeed(this.t))) : length(this.ship.v);
    const list: Value[] = [{ key: atMoon ? 'aboveMoon' : 'height', v: atMoon ? this.off - MOON : length(this.ship.r) - EARTH, unit: 'km' },
      { key: atMoon ? 'speedMoon' : 'speed', v, unit: 'km/s' }];
    if (o) list.push({ key: 'high', v: o.high, unit: 'km' }, { key: 'low', v: o.low, unit: 'km' });
    else {
      // On an open path there is no highest point.
      if (this.plan.near) list.push({ key: 'nearMoon', v: this.plan.near.height, unit: 'km' });
      else if (!atMoon && e.e < 1) list.push({ key: 'high', v: e.high, unit: 'km' });
      list.push({ key: 'since', v: Math.max(0, this.t / 86400), unit: 'days' });
    }
    list.push(this.manual ? { key: 'fuel', v: (MOON_TANK - this.used) * 1000, unit: 'm/s' } : { key: 'used', v: this.used * 1000, unit: 'm/s' });
    return list;
  }
}

// ---------- launch ----------
/** The place (from the Earth's middle) and the way east there, given by the view. */
export interface Pad { up: V3; east: V3; lat: number }
const SPIN = (2 * Math.PI) / 86164, LIFT = 0.022;

export class Launch extends Trip {
  ship!: State;
  /** On an upright screen the view goes along with the rocket. */
  follow = false;
  private trail: V3[] = [];
  private old: V3[] = [];
  private second = false;
  private wait = 2;
  private from = 0;
  private tip: V3;

  constructor(private readonly pad_: Pad) {
    super(false);
    this.tip = pad_.up;
    this.reset();
    this.say = 'launchUp';
  }
  private reset() {
    const { up, east, lat } = this.pad_;
    // The turning Earth gives it a start to the east.
    this.ship = { r: scale(up, EARTH + 0.01), v: scale(east, SPIN * EARTH * Math.cos(lat)) };
    this.trail = [this.ship.r];
    this.from = this.t;
    this.used = 0;
  }
  get height() { return length(this.ship.r) - EARTH; }
  get view(): View {
    const { up, east } = this.pad_, side = cross(east, up);
    // From the south, a little from above; the middle lies some way along.
    const a = this.follow ? Math.atan2(dot(this.ship.r, east), dot(this.ship.r, up)) + 0.02 : 0.16, middle = add(scale(up, Math.cos(a)), scale(east, Math.sin(a)));
    return { name: 'launch', body: 'earth', from: normalize(add(side, scale(middle, 0.16))), dist: 2300, beside: scale(middle, EARTH + 190) };
  }

  advance(dt: number) {
    if (this.ended) return;
    dt *= this.pace;
    if (this.wait > 0) {
      this.wait -= dt;
      this.rate = 1;
      return;
    }
    this.rate = (this.second ? 24 : 30) * this.pace;
    for (let left = dt * (this.second ? 24 : 30); left > 1e-9 && !this.ended && this.wait <= 0; left -= 0.5) this.tick(Math.min(0.5, left));
  }

  private tick(h: number) {
    const t = this.t - this.from, up = normalize(this.ship.r), n = normalize(cross(this.pad_.up, this.pad_.east)), ahead_ = cross(n, up);
    const climb = dot(this.ship.v, up), along = dot(this.ship.v, ahead_), { height } = this;
    let a: V3 = [0, 0, 0];
    this.burning = false;
    if (!this.second) {
      if (this.used < UP_DV) {
        a = scale(up, LIFT);
        this.tip = up;
        this.burning = true;
      } else if (this.say === 'launchUp') this.say = 'launchCoast';
      if (climb < 0 && this.say === 'launchCoast') this.say = 'launchFall';
      if (climb < 0 && height < 60) {
        this.old = this.trail;
        this.second = true;
        this.reset();
        this.tip = this.pad_.up;
        this.say = 'launchAgain';
        this.wait = 2.5;
        return;
      }
    } else if (this.say !== 'launchOrbit') {
      const circle = Math.sqrt(GM / length(this.ship.r));
      // Straight up out of the thick air, then tilted more and more; in the end the tilt holds the height aimed at.
      const lift = GM / length(this.ship.r) ** 2 - along ** 2 / length(this.ship.r), wish = (TARGET - height) * 0.0003 - climb * 0.035 + lift;
      const tilt = t < 12 ? 0 : Math.min(Math.PI / 2, ((t - 12) / 130) * (Math.PI / 2) * 0.9);
      const late = t > 140 ? Math.max(-0.35, Math.min(0.9, wish / LIFT)) : Math.cos(tilt);
      const sin = Math.sqrt(1 - late * late);
      this.tip = normalize(add(scale(up, late), scale(ahead_, sin)));
      a = scale(this.tip, LIFT);
      this.burning = true;
      if (t > 14) this.say = t < 140 ? 'launchTilt' : 'launchSide';
      if (along >= circle) {
        this.say = 'launchOrbit';
        this.burning = false;
        a = [0, 0, 0];
        this.from = this.t;
      }
    } else if (t > 420) this.ended = 'done';
    // The air slows it down low (a heavy, slender rocket).
    const drag = 0.00022 * Math.exp(-height / 7.5) * Math.max(0, climb) * 1000 * Math.max(0, climb);
    const g = GM / length(this.ship.r) ** 2, v = add(this.ship.v, scale(add(a, scale(up, -g - drag)), h));
    this.ship = { r: add(this.ship.r, scale(v, h)), v };
    this.t += h;
    if (this.burning) this.used += LIFT * h;
    if (length(sub(this.ship.r, this.trail[this.trail.length - 1])) > 6) this.trail.push(this.ship.r);
    if (this.say === 'launchOrbit') this.tip = normalize(this.ship.v);
  }

  picture(): Picture {
    const n = normalize(cross(this.pad_.up, this.pad_.east));
    const goal = Array.from({ length: 120 }, (_, k) => scale(rotate(this.pad_.up, n, -0.15 + k * 0.008), EARTH + TARGET));
    const lines: Line[] = [{ points: [...this.trail, this.ship.r], look: 'now' }, { points: goal, look: 'goal' }];
    if (this.old.length) lines.push({ points: this.old, look: 'old' });
    return { lines, marks: [{ p: this.ship.r, key: 'rocket', look: 'now' }, { p: goal[60], n: TARGET, look: 'goal' }], ship: this.ship.r, tip: this.tip, burning: this.burning, rocket: true };
  }
  values(): Value[] {
    const up = normalize(this.ship.r), o = orbitOf(this.ship);
    return [{ key: 'height', v: Math.max(0, this.height), unit: 'km' }, { key: 'climb', v: dot(this.ship.v, up), unit: 'km/s' },
      { key: 'side', v: length(sub(this.ship.v, scale(up, dot(this.ship.v, up)))), unit: 'km/s' }, { key: 'used', v: this.used * 1000, unit: 'm/s' },
      { key: 'low', v: o.low, unit: 'km' }, { key: 'high', v: o.high, unit: 'km' }];
  }
}
/** Straight up: thrust until it just passes the height of the space station. */
const UP_DV = 3.9, TARGET = 200;

// ---------- gathering speed at Jupiter ----------
const GM_JUPITER = 126686531.9, NEAREST = 350000, HALF = 2.2 * 86400;

/** From in front of or behind the planet, seen along its way; the axes: away from the Sun, and along the planet's way. */
export class Swing extends Trip {
  private front = false;
  private wait = 1.5;
  private path!: Conic;
  private points: V3[] = [];
  private old: V3[] = [];
  private s = -HALF;
  readonly before: number;
  constructor(private readonly out: V3, private readonly along: V3, readonly planet: number) {
    super(false);
    this.say = 'swingIn';
    this.before = this.around(this.lay(false));
  }
  /** The bow around the planet for one side; returns how fast the ship comes in against the Sun. */
  private lay(front: boolean): number {
    const wx = 9, wy = 8 - this.planet, v2 = wx * wx + wy * wy, e = 1 + (NEAREST * v2) / GM_JUPITER, half = Math.asin(1 / e);
    // Coming in along (wx, wy); behind the planet the way bends towards its motion, in front against it.
    const bend = front ? -1 : 1, mid = Math.atan2(wy, wx) + bend * half; // direction of flight at the closest point
    const dir = (a: number) => add(scale(this.out, Math.cos(a)), scale(this.along, Math.sin(a)));
    this.front = front;
    this.path = { q: NEAREST, e, tp: 0, P: dir(mid - (bend * Math.PI) / 2), Q: dir(mid) };
    this.points = Array.from({ length: 300 }, (_, k) => this.at(-HALF + (k / 299) * 2 * HALF));
    return -HALF;
  }
  private at(s: number): V3 { return conicPosition(this.path, s, GM_JUPITER); }
  private speed(s: number): V3 { return scale(sub(this.at(s + 5), this.at(s - 5)), 0.1); }
  private around(s: number): number { return length(add(this.speed(s), scale(this.along, this.planet))); }

  get view(): View {
    const n = cross(this.out, this.along);
    return { name: 'swing', body: 'jupiter', from: normalize(add(n, scale(this.out, -0.5))), dist: 4.2e6 };
  }
  advance(dt: number) {
    if (this.ended) return;
    dt *= this.pace;
    if (this.wait > 0) {
      this.wait -= dt;
      this.rate = 1;
      if (this.wait <= 0 && this.s >= HALF) {
        if (this.front) this.ended = 'done';
        else {
          this.old = this.points;
          this.lay(true);
          this.s = -HALF;
          this.say = 'swingFront';
        }
      }
      return;
    }
    // Slower near the planet.
    this.rate = 8000 + 26000 * Math.min(1, length(this.at(this.s)) / 2.5e6);
    const d = Math.min(this.rate * dt, HALF - this.s);
    this.rate *= this.pace;
    this.s += d;
    this.t += d;
    if (!this.front && this.s > -0.35 * 86400 && this.say === 'swingIn') this.say = 'swingPull';
    if (this.s >= HALF - 1e-6) {
      this.say = this.front ? 'swingSlow' : 'swingFast';
      this.wait = 4.5;
    }
  }
  picture(): Picture {
    const ship = this.at(this.s), rel = this.speed(this.s), sun = add(rel, scale(this.along, this.planet));
    const lines: Line[] = [{ points: this.points, look: 'now' }];
    if (this.old.length) lines.push({ points: this.old, look: 'old' });
    const size = (v: V3) => length(v) * 6;
    return { lines, ship, tip: normalize(rel), burning: false,
      marks: [{ p: ship, key: 'ship', look: 'now' }, { p: scale(this.along, 5.2e5), key: 'planetWay', look: 'theirs' }],
      arrows: [{ at: ship, dir: sun, px: size(sun), look: 'now' }, { at: [0, 0, 0], dir: this.along, px: this.planet * 6, look: 'theirs' }] };
  }
  values(): Value[] {
    return [{ key: 'speedSun', v: this.around(this.s), unit: 'km/s' }, { key: 'speedJupiter', v: length(this.speed(this.s)), unit: 'km/s' },
      { key: 'before', v: this.before, unit: 'km/s' }, { key: 'offJupiter', v: length(this.at(this.s)), unit: 'km' }, { key: 'used', v: 0, unit: 'm/s' }];
  }
}
