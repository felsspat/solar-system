// A made-up spaceship that is really flown: orbits around the Earth from place and velocity, with burns (for the tour about
// flying in an orbit). Two bodies only: no air, no flattening, no Moon. Seconds, km, km/s; the last metres to a station in metres.
import { type Conic } from './conic';
import { type V3, add, cross, dot, length, normalize, rotate, scale, sub } from './math';

/** GM of the Earth, km³/s², and its radius at the equator, km. */
export const GM = 398600.4418, EARTH = 6378.137;
/** Below this height (km) the air ends every orbit. */
export const AIR = 100;
/** Thrust of the engine, km/s²: twice what one weighs on the ground. */
export const THRUST = 0.02;

export interface State { r: V3; v: V3 }
export type Dir = 'forward' | 'back' | 'up' | 'down' | 'left' | 'right';

export interface Orbit extends Omit<Conic, 'tp'> {
  a: number;
  /** Heights above the ground, km (high: Infinity on an open orbit). */
  low: number;
  high: number;
  /** Seconds for one revolution. */
  period: number;
  /** Seconds until the highest and the lowest point. */
  toHigh: number;
  toLow: number;
}

export function orbitOf({ r, v }: State): Orbit {
  const h = cross(r, v), d = length(r), ev = sub(scale(cross(v, h), 1 / GM), scale(r, 1 / d)), e = length(ev);
  const P = e > 1e-7 ? scale(ev, 1 / e) : scale(r, 1 / d), Q = cross(normalize(h), P);
  const q = dot(h, h) / GM / (1 + e), low = q - EARTH;
  if (e >= 1) return { P, Q, q, e, a: q / (1 - e), low, high: Infinity, period: Infinity, toHigh: Infinity, toLow: Infinity };
  const a = q / (1 - e), n = Math.sqrt(GM / a ** 3), turn = 2 * Math.PI;
  const E = Math.atan2(dot(r, Q) / Math.sqrt(1 - e * e), dot(r, P) + a * e), M = E - e * Math.sin(E);
  const until = (m: number) => ((((m - M) % turn) + turn) % turn) / n;
  return { P, Q, q, e, a, low, high: a * (1 + e) - EARTH, period: turn / n, toHigh: until(Math.PI), toLow: until(0) };
}

/** Where it is after dt seconds without thrust (universal variable: any orbit, any time). */
export function coast({ r, v }: State, dt: number): State {
  if (!dt) return { r, v };
  const d = length(r), vr = dot(r, v) / d, root = Math.sqrt(GM), alpha = 2 / d - dot(v, v) / GM;
  if (alpha > 0) dt %= (2 * Math.PI) / (root * alpha ** 1.5);
  let x = root * Math.abs(alpha) * dt, z = 0, C = 0, S = 0;
  for (let k = 0; k < 60; k++) {
    z = alpha * x * x;
    if (z > 1e-6) {
      const s = Math.sqrt(z);
      C = (1 - Math.cos(s)) / z;
      S = (s - Math.sin(s)) / s ** 3;
    } else if (z < -1e-6) {
      const s = Math.sqrt(-z);
      C = (Math.cosh(s) - 1) / -z;
      S = (Math.sinh(s) - s) / s ** 3;
    } else {
      C = 1 / 2 - z / 24;
      S = 1 / 6 - z / 120;
    }
    const f = (d * vr / root) * x * x * C + (1 - alpha * d) * x ** 3 * S + d * x - root * dt;
    const step = f / ((d * vr / root) * x * (1 - z * S) + (1 - alpha * d) * x * x * C + d);
    x -= step;
    if (Math.abs(step) < 1e-9 * (1 + Math.abs(x))) break;
  }
  z = alpha * x * x;
  const R = add(scale(r, 1 - (x * x / d) * C), scale(v, dt - (x ** 3 / root) * S)), D = length(R);
  return { r: R, v: add(scale(r, (root / (D * d)) * x * (z * S - 1)), scale(v, 1 - (x * x / D) * C)) };
}

/** Directions as a pilot names them: forward along the way it flies, up away from the Earth, right of both. */
export function direction({ r, v }: State, dir: Dir): V3 {
  const forward = normalize(v), side = normalize(cross(r, v)); // side: to the left, seen with the head away from the Earth
  switch (dir) {
    case 'forward': return forward;
    case 'back': return scale(forward, -1);
    case 'left': return side;
    case 'right': return scale(side, -1);
    case 'up': return cross(forward, side);
    case 'down': return cross(side, forward);
  }
}

/** On a circle at a height (km), at an angle (degrees) along the orbit with these axes. */
export function circling(height: number, deg: number, axes: [V3, V3] = [[1, 0, 0], [0, 1, 0]]): State {
  const r = EARTH + height, v = Math.sqrt(GM / r), c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return { r: add(scale(axes[0], r * c), scale(axes[1], r * s)), v: add(scale(axes[0], -v * s), scale(axes[1], v * c)) };
}

/** Change of speed (km/s) from one circle to another (heights in km): at the start, and on arrival. */
export function hohmann(from: number, to: number): [number, number] {
  const a = EARTH + from, b = EARTH + to;
  return [Math.sqrt(GM / a) * (Math.sqrt((2 * b) / (a + b)) - 1), Math.sqrt(GM / b) * (1 - Math.sqrt((2 * a) / (a + b)))];
}

/** How much to brake on a circle (km/s) to catch up with something this many degrees ahead within so many revolutions. */
export function catchUp(height: number, deg: number, revs: number): number {
  const r = EARTH + height, a = r * (1 - deg / 360 / revs) ** (2 / 3);
  return Math.sqrt(GM / r) - Math.sqrt(GM * (2 / r - 1 / a));
}

// ---------- what is shown ----------
/** say: key of the line shown meanwhile. Burns turn the ship first; 'circle', 'station', 'tilt': until that is reached. */
export type Step = { say: string } & (
  | { do: 'coast'; revs: number }
  | { do: 'to'; at: 'high' | 'low'; times?: number }
  | { do: 'burn'; way: Dir | 'circle' | 'station' | 'tilt'; dv?: number }
  | { do: 'hold'; seconds: number }
  | { do: 'fall' });

export interface Demo {
  /** Height of the first circle, km, and where on it the ship starts (degrees; 0: at the bottom of the picture). */
  height: number;
  deg: number;
  /** The station flies on the same circle, this many degrees ahead. */
  ahead?: number;
  /** Circle to be reached, km. */
  target?: number;
  steps: Step[];
  /** What can be pressed when flying oneself. */
  pad: Dir[];
  /** Arrows for speed and gravity. */
  arrows?: boolean;
  /** Three stars, two stars for reaching the goal with less than this, km/s. */
  stars?: [number, number];
}

const ALL: Dir[] = ['forward', 'back', 'up', 'down', 'left', 'right'], ALONG: Dir[] = ['forward', 'back'];
export const LOW = 400, HIGH = 4000, GOAL = 2000, STATION = 420, GAP = 12, TILT = 20;

export const DEMOS = {
  circle: { height: LOW, deg: -60, arrows: true, pad: ALONG, steps: [{ say: 'falling', do: 'coast', revs: 2 }] },
  raise: {
    height: LOW, deg: -45, pad: ALONG, steps: [
      { say: 'circle', do: 'coast', revs: 1 / 8 }, { say: 'burnForward', do: 'burn', way: 'forward', dv: 0.8 },
      { say: 'climbing', do: 'to', at: 'high' }, { say: 'top', do: 'hold', seconds: 3.5 },
      { say: 'fallingBack', do: 'to', at: 'low' }, { say: 'sameHeight', do: 'hold', seconds: 4 }],
  },
  lower: {
    height: LOW, deg: -45, pad: ALONG, steps: [
      { say: 'circle', do: 'coast', revs: 1 / 8 }, { say: 'burnBack', do: 'burn', way: 'back', dv: 0.1 },
      { say: 'sinking', do: 'fall' }, { say: 'air', do: 'hold', seconds: 4 }],
  },
  hohmann: {
    height: LOW, deg: -45, target: HIGH, pad: ALONG, steps: [
      { say: 'circle', do: 'coast', revs: 1 / 8 }, { say: 'burnFirst', do: 'burn', way: 'forward', dv: hohmann(LOW, HIGH)[0] },
      { say: 'transfer', do: 'to', at: 'high' }, { say: 'burnSecond', do: 'burn', way: 'circle' },
      { say: 'newCircle', do: 'coast', revs: 1 }],
  },
  up: {
    height: HIGH, deg: -45, pad: ['up', 'down', 'forward', 'back'], steps: [
      { say: 'circle', do: 'coast', revs: 1 / 8 }, { say: 'burnUp', do: 'burn', way: 'up', dv: 1 },
      { say: 'shifted', do: 'coast', revs: 1 }, { say: 'sameHeight', do: 'hold', seconds: 3 }],
  },
  plane: {
    height: LOW, deg: -45, pad: ['left', 'right', 'forward', 'back'], steps: [
      { say: 'circle', do: 'coast', revs: 1 / 8 }, { say: 'burnTilt', do: 'burn', way: 'tilt' }, { say: 'tilted', do: 'coast', revs: 1 }],
  },
  wrong: {
    height: STATION, deg: -45, ahead: GAP, pad: ALONG, steps: [
      { say: 'behind', do: 'coast', revs: 1 / 8 }, { say: 'burnChase', do: 'burn', way: 'forward', dv: 0.1 },
      { say: 'longer', do: 'to', at: 'low' }, { say: 'farther', do: 'hold', seconds: 5 }],
  },
  right: {
    height: STATION, deg: -45, ahead: GAP, pad: ALONG, steps: [
      { say: 'behind', do: 'coast', revs: 1 / 8 }, { say: 'burnBrake', do: 'burn', way: 'back', dv: catchUp(STATION, GAP, 2) },
      { say: 'shorter', do: 'to', at: 'high', times: 2 }, { say: 'burnMatch', do: 'burn', way: 'station' },
      { say: 'together', do: 'coast', revs: 1 / 3 }], stars: [0.11, 0.2],
  },
  free: { height: LOW, deg: 0, target: GOAL, pad: ALL, stars: [0.9, 1.1], steps: [{ say: 'circle', do: 'coast', revs: 1 }] },
} satisfies Record<string, Demo>;
export type DemoId = keyof typeof DEMOS;

/** One revolution takes this long on the screen, seconds. */
const REV_S = 16;
/** Seconds the ship takes to turn before a burn. */
const TURN_S = 1.4;
/** How fast the time runs, as a share of the pace above; flying oneself starts calmly (docking has a pace of its own). */
export const PACES = [1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 4];
const CALM = 1 / 4;
/** Fuel when flying oneself, km/s: not enough to leave the Earth. */
export const TANK = 2;

export class Flight {
  ship!: State;
  station: State | null = null;
  orbit!: Orbit;
  /** The orbit before the last burn, for comparison. */
  old: Orbit | null = null;
  /** Seconds flown, and change of speed used, km/s. */
  t = 0;
  used = 0;
  say = '';
  /** Where the engine is to push (unit vector), and whether it does. */
  aim: V3 | null = null;
  burning = false;
  /** The show is over, or the flight ended in the air. */
  ended: 'done' | 'air' | null = null;
  /** Flying oneself: goal reached. */
  won = false;
  /** For little fuel, 1 to 3; 0: not there yet. */
  stars = 0;
  /** Seconds flown per second on the screen. */
  rate = 0;
  pace: number;
  /** The button held down. */
  press: Dir | null = null;
  private step = -1;
  private left = 0;
  private turning = 0;
  private held = 0;
  private pull = 1;
  private normal: V3 | null = null;

  constructor(readonly demo: Demo, readonly manual: boolean, readonly axes: [V3, V3] = [[1, 0, 0], [0, 1, 0]]) {
    this.pace = manual ? CALM : 1;
    this.ship = circling(demo.height, manual ? 0 : demo.deg, axes);
    if (demo.ahead) this.station = circling(demo.height, (manual ? 0 : demo.deg) + demo.ahead, axes);
    this.orbit = orbitOf(this.ship);
    if (manual) this.say = 'yours';
    else this.next();
  }

  get height() { return length(this.ship.r) - EARTH; }
  get speed() { return length(this.ship.v); }
  get fuel() { return this.manual ? Math.max(0, TANK - this.used) : Infinity; }
  /** Distance to the station, km, and the difference of speeds, km/s. */
  get gap() { return this.station ? length(sub(this.station.r, this.ship.r)) : 0; }
  get drift() { return this.station ? length(sub(this.station.v, this.ship.v)) : 0; }

  private next() {
    const s = this.demo.steps[++this.step];
    this.aim = null;
    this.burning = false;
    if (!s) {
      this.ended = 'done';
      return;
    }
    this.say = s.say;
    const o = this.orbit;
    if (s.do === 'coast') this.left = s.revs * o.period;
    else if (s.do === 'hold') this.left = s.seconds;
    else if (s.do === 'fall') this.left = Infinity;
    else if (s.do === 'to') {
      // Just after a burn at that very point it means the next time round.
      const t = s.at === 'high' ? o.toHigh : o.toLow;
      this.left = t + ((t < o.period / 5 ? 1 : 0) + (s.times ?? 1) - 1) * o.period;
    } else {
      this.turning = TURN_S;
      this.old = o;
      this.normal = s.way === 'tilt' ? rotate(normalize(cross(this.ship.r, this.ship.v)), normalize(this.ship.r), (TILT * Math.PI) / 180) : null;
      this.left = s.dv ?? 0;
      const dv = this.left || length(this.wanted());
      // Short burns slowly, long ones in fast motion: 2.5 to 6 seconds on the screen.
      const seconds = dv / THRUST;
      this.pull = seconds / Math.min(6, Math.max(2.5, seconds / 10));
      this.aim = normalize(this.wanted());
    }
  }

  /** Change of speed still needed in this burn. */
  private wanted(): V3 {
    const s = this.demo.steps[this.step], { ship } = this;
    if (s.do !== 'burn') return [0, 0, 0];
    if (s.way === 'circle') return sub(scale(normalize(cross(cross(ship.r, ship.v), ship.r)), Math.sqrt(GM / length(ship.r))), ship.v);
    if (s.way === 'station') return sub(this.station!.v, ship.v);
    if (s.way === 'tilt') return sub(scale(normalize(cross(this.normal!, ship.r)), Math.sqrt(GM / length(ship.r))), ship.v);
    return scale(direction(ship, s.way), Math.max(0, this.left));
  }

  /** dt: seconds on the screen. */
  advance(dt: number) {
    if (this.ended) return;
    if (this.manual) return this.flyBy(dt);
    this.show(dt * this.pace);
    this.rate *= this.pace;
  }

  private show(dt: number) {
    while (dt > 1e-9 && !this.ended) {
      const s = this.demo.steps[this.step];
      if (s.do === 'hold') {
        this.rate = 1;
        const d = Math.min(dt, this.left);
        this.left -= d;
        dt -= d;
        if (this.left <= 1e-9) this.next();
      } else if (s.do === 'burn') {
        if (this.turning > 0) {
          this.rate = 1;
          const d = Math.min(dt, this.turning);
          this.turning -= d;
          dt -= d;
          continue;
        }
        this.burning = true;
        this.rate = this.pull;
        // Steps of a quarter of a second, whatever the pace of the pictures.
        const need = this.wanted(), dv = Math.min(THRUST / 4, length(need));
        this.aim = length(need) > 1e-9 ? normalize(need) : this.aim;
        this.push(this.aim!, dv);
        this.left -= dv;
        dt -= Math.max(1e-6, dv / THRUST / this.pull);
        const rest = s.dv ? this.left : length(this.wanted());
        if (rest < 1e-6) this.next();
      } else {
        this.rate = this.orbit.period / REV_S;
        const d = Math.min(dt * this.rate, this.left);
        this.left -= d;
        dt -= d / this.rate;
        this.drift_(d);
        if (s.do === 'fall' && this.height <= AIR) this.next();
        else if (this.left <= 1e-6) this.next();
      }
    }
  }

  private flyBy(dt: number) {
    const dir = this.press && this.fuel > 0 ? this.press : null;
    if (dir) {
      if (!this.burning) this.old = this.orbit;
      this.burning = true;
      this.held += dt;
      // Gently at first: a tap changes little.
      // In slow motion less per second on the screen, for fine work.
      this.rate = 10 * Math.min(1, 2 * this.pace) * Math.min(1, 0.15 + this.held);
      let dv = Math.min(this.fuel, THRUST * this.rate * dt);
      while (dv > 1e-12) {
        const part = Math.min(dv, THRUST / 4);
        this.push(this.aim = direction(this.ship, dir), part);
        dv -= part;
      }
      return;
    }
    this.burning = false;
    this.aim = null;
    this.held = 0;
    this.rate = Math.min(this.orbit.period, 3 * 5560) / REV_S * this.pace;
    this.drift_(this.rate * dt);
    if (this.height <= AIR) {
      this.ended = 'air';
      this.say = 'air';
    }
    const { target } = this.demo;
    if (target && Math.abs(this.orbit.low - target) < 100 && Math.abs(this.orbit.high - target) < 100) this.won = true;
    if (this.station && this.gap < 50 && this.drift < 0.03) this.won = true;
    if (!this.won) return;
    this.say = 'won';
    const [three, two] = this.demo.stars ?? [0, 0];
    this.stars ||= this.used < three ? 3 : this.used < two ? 2 : 1;
  }

  private push(dir: V3, dv: number) {
    const s = dv / THRUST;
    this.ship = coast({ r: this.ship.r, v: add(this.ship.v, scale(dir, dv)) }, s);
    if (this.station) this.station = coast(this.station, s);
    this.orbit = orbitOf(this.ship);
    this.t += s;
    this.used += dv;
  }
  /** Without thrust; in steps, so it does not skip the air. */
  private drift_(seconds: number) {
    for (let left = seconds; left > 0;) {
      const d = Math.min(left, 20);
      this.ship = coast(this.ship, d);
      if (this.station) this.station = coast(this.station, d);
      this.t += d;
      left -= d;
      if (this.height <= AIR) break;
    }
    this.orbit = orbitOf(this.ship);
  }
}

// ---------- the last metres ----------
/** Ship's middle when docked, metres ahead of the station's: its port (tiangong.glb) and the ship's tip (orion.glb). */
export const PORT = 8.39 + 3.32;
/** Faster than this (m/s) or farther beside the port (m) it does not work. */
export const SOFT = 0.3, BESIDE = 0.5;
const JET = 0.08;

/** Beside the station, in axes that turn with it: ahead, up, right (metres; Hill's equations). */
export class Docking {
  p: V3;
  v: V3 = [0, 0, 0];
  t = 0;
  used = 0;
  say = 'aside';
  ended: 'docked' | 'hard' | 'beside' | 'lost' | null = null;
  rate = 0;
  press: Dir | null = null;
  pace = 1;
  /** Where the small engines push now. */
  jet: V3 | null = null;
  private straight = false;
  readonly n = Math.sqrt(GM / (EARTH + STATION) ** 3);

  constructor(readonly manual: boolean) {
    this.p = manual ? [60, 3, -5] : [110, -12, 16];
    if (manual) this.say = 'yoursDock';
  }

  get gap() { return Math.max(0, this.p[0] - PORT); }
  get beside() { return Math.hypot(this.p[1], this.p[2]); }
  get closing() { return -this.v[0]; }

  advance(dt: number) {
    if (this.ended) return;
    this.rate = (this.manual ? 5 : 10) * this.pace;
    for (let left = dt * this.rate; left > 1e-9 && !this.ended;) {
      const d = Math.min(left, 0.1);
      left -= d;
      this.move(this.manual ? this.hand() : this.pilot(), d);
    }
  }

  private hand(): V3 {
    const dirs: Record<Dir, V3> = { forward: [-1, 0, 0], back: [1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], right: [0, 0, -1], left: [0, 0, 1] };
    return this.press ? scale(dirs[this.press], JET) : [0, 0, 0];
  }

  /** First to a point 50 m in front of the port, then straight in, slower and slower. */
  private pilot(): V3 {
    if (!this.straight && this.beside < 0.1 && Math.abs(this.p[0] - 50 - PORT) < 1) {
      this.straight = true;
      this.say = 'straight';
    }
    if (this.straight && this.gap < 8) this.say = 'slowly';
    const to: V3 = this.straight ? [PORT - 1, 0, 0] : [50 + PORT, 0, 0], way = sub(to, this.p);
    const fast = this.straight ? Math.max(0.1, Math.min(0.6, this.gap * 0.025)) : 1, want = this.straight
      ? [-fast, way[1] * 0.1, way[2] * 0.1] as V3
      : scale(normalize(way), Math.min(fast, length(way) * 0.08));
    const need = scale(sub(want, this.v), 0.5), size = length(need);
    return size > JET ? scale(need, JET / size) : need;
  }

  private move(a: V3, d: number) {
    const { n, p, v } = this;
    this.jet = length(a) > 0.012 ? normalize(a) : null;
    this.used += length(a) * d;
    // Near a station what is higher falls behind, and what moves ahead rises.
    this.v = add(v, scale([a[0] - 2 * n * v[1], a[1] + 3 * n * n * p[1] + 2 * n * v[0], a[2] - n * n * p[2]], d));
    this.p = add(p, scale(this.v, d));
    this.t += d;
    if (this.p[0] <= PORT && p[0] > PORT && this.beside < 5) {
      this.ended = this.beside > BESIDE ? 'beside' : this.closing > SOFT ? 'hard' : 'docked';
      this.p = [PORT, ...(this.ended === 'docked' ? [0, 0] : [this.p[1], this.p[2]])] as V3;
      this.v = [0, 0, 0];
    } else if (length(this.p) > 200 || this.p[0] < 0) this.ended = 'lost';
    if (!this.ended) return;
    this.jet = null;
    this.say = this.ended;
  }
}
