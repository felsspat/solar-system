// The tour about flying in an orbit: the computation, and what its texts and shows claim.
import { describe, expect, it } from 'vitest';
import { DEMOS, Docking, EARTH, Flight, GAP, GM, GOAL, HIGH, LOW, PACES, SOFT, STATION, TILT, catchUp, circling, coast, direction, hohmann, orbitOf } from '../src/astro/flight';
import { type V3, cross, dot, length, normalize, scale, sub } from '../src/astro/math';

/** Runs a show to its end, calling see() whenever the line changes. */
function run(id: keyof typeof DEMOS, see: (f: Flight) => void = () => {}, dt = 1 / 60) {
  const f = new Flight(DEMOS[id], false);
  let said = f.say, screen = 0;
  for (; !f.ended && screen < 200; screen += dt) {
    f.advance(dt);
    if (f.say !== said) see(f);
    said = f.say;
  }
  expect(f.ended).toBe('done');
  return { f, screen };
}

describe('flight', () => {
  it('coasts as a small-step integration does, on closed and open orbits', () => {
    for (const k of [0.8, 1, 1.2, 1.5]) {
      const s = circling(2000, 30);
      s.v = scale(s.v, k);
      s.v[2] = 0.7;
      let r = s.r, v = s.v;
      const acc = (p: V3) => scale(p, -GM / length(p) ** 3), h = 0.5;
      for (let t = 0; t < 1500; t += h) {
        v = sub(v, scale(acc(r), -h / 2));
        r = sub(r, scale(v, -h));
        v = sub(v, scale(acc(r), -h / 2));
      }
      const end = coast(s, 1500);
      expect(length(sub(end.r, r))).toBeLessThan(0.01);
      expect(length(sub(end.v, v))).toBeLessThan(1e-5);
    }
  });
  it('comes back after one revolution, and knows the way to the highest point', () => {
    const s = circling(400, 10);
    s.v = scale(s.v, 1.1);
    const o = orbitOf(s);
    expect(length(sub(coast(s, o.period * 3).r, s.r))).toBeLessThan(1e-3);
    expect(length(coast(s, o.toHigh).r) - EARTH).toBeCloseTo(o.high, 3);
    expect(length(coast(s, o.toLow).r) - EARTH).toBeCloseTo(o.low, 3);
  });
  it('names the directions as a pilot does', () => {
    const s = circling(400, 0); // counter-clockwise seen from the north: the pole is to the left
    expect(direction(s, 'up')[0]).toBeCloseTo(1, 9);
    expect(direction(s, 'left')[2]).toBeCloseTo(1, 9);
    expect(dot(cross(direction(s, 'forward'), direction(s, 'up')), direction(s, 'right'))).toBeCloseTo(1, 9);
  });
});

describe('what the tour says', () => {
  it('400 km up: 7.7 km/s, 92 minutes, 4 m of fall in a second, as much as the Earth curves away', () => {
    const s = circling(LOW, 0), o = orbitOf(s);
    expect(length(s.v)).toBeCloseTo(7.67, 2);
    expect(o.period / 60).toBeCloseTo(92.4, 0);
    const fall = (GM / (EARTH + LOW) ** 2 / 2) * 1000; // m in the first second
    expect(fall).toBeCloseTo(4.3, 1);
    expect((Math.hypot(EARTH + LOW, length(s.v)) - EARTH - LOW) * 1000).toBeCloseTo(fall, 2);
  });
  it('800 m/s forwards lift the other side to a good 4200 km', () => {
    const seen: Record<string, number[]> = {};
    const { f } = run('raise', x => { seen[x.say] = [x.height, x.speed, x.orbit.high, x.orbit.low]; });
    expect(f.orbit.e).toBeCloseTo(0.22, 2);
    expect(seen.top[0]).toBeGreaterThan(4200);
    expect(seen.top[0]).toBeLessThan(4250);
    expect(Math.abs(f.height - LOW)).toBeLessThan(15);
  });
  it('100 m/s backwards bring it into the air', () => {
    let low = 0;
    const { f } = run('lower', x => { low = x.orbit.low; });
    expect(low).toBeGreaterThan(35);
    expect(low).toBeLessThan(60);
    expect(f.height).toBeLessThanOrEqual(100);
  });
  it('two burns lead to the higher circle, where it is slower', () => {
    const { f } = run('hohmann');
    const [a, b] = hohmann(LOW, HIGH);
    expect(Math.abs(f.orbit.low - HIGH)).toBeLessThan(40);
    expect(Math.abs(f.orbit.high - HIGH)).toBeLessThan(40);
    expect(f.speed).toBeCloseTo(6.2, 1);
    expect(f.used).toBeCloseTo(a + b, 1);
  });
  it('upwards: one side higher, the other lower, and back at the same height', () => {
    const { f } = run('up');
    expect(Math.abs(f.orbit.high - HIGH - 1670)).toBeLessThan(30);
    expect(Math.abs(f.orbit.low - HIGH + 1670)).toBeLessThan(30);
    const s = circling(HIGH, 0);
    expect(orbitOf({ r: s.r, v: scale(s.v, 1 + 1 / length(s.v)) }).high / 1000).toBeCloseTo(15, 0);
    expect(Math.abs(f.height - HIGH)).toBeLessThan(120);
  });
  it('turning the orbit by 20° costs 2.7 km/s', () => {
    const { f } = run('plane');
    expect((Math.acos(normalize(cross(f.ship.r, f.ship.v))[2]) * 180) / Math.PI).toBeCloseTo(TILT, 0);
    expect(f.used).toBeGreaterThan(2.6);
    expect(f.used).toBeLessThan(2.85);
    expect(Math.abs(f.orbit.low - LOW)).toBeLessThan(30);
    // To the Moon: up to its distance.
    expect(hohmann(LOW, 384400 - EARTH)[0]).toBeCloseTo(3.1, 1);
  });
  it('the station: chasing it loses ground, braking catches it', () => {
    let start = 0, end = 0;
    run('wrong', x => {
      if (x.say === 'burnChase') start = x.gap;
      if (x.say === 'farther') end = x.gap;
    });
    let low = 0, met = 0;
    run('right', x => {
      low = Math.min(low || 1e9, x.orbit.low);
      if (x.say === 'together') met = x.gap;
    });
    expect(start).toBeCloseTo(1421, -2);
    expect(end).toBeGreaterThan(2 * start);
    expect(low).toBeGreaterThan(200);
    expect(met).toBeLessThan(0.1);
    expect(catchUp(STATION, GAP, 2) * 1000).toBeCloseTo(43, 0);
    expect((orbitOf(circling(STATION, 0)).period * GAP) / 720 / 60).toBeCloseTo(1.5, 0);
  });
  it('docks softly, whatever the pace of the pictures', () => {
    for (const fps of [15, 60]) {
      const d = new Docking(false);
      let s = 0, v = 0;
      for (; !d.ended && s < 100; s += 1 / fps) {
        v = d.closing;
        d.advance(1 / fps);
      }
      expect(d.ended).toBe('docked');
      expect(v).toBeLessThan(0.15);
      expect(s).toBeLessThan(45);
    }
  });
});

describe('flying oneself', () => {
  it('reaches the circle at 2000 km with two burns, as a player would', () => {
    const f = new Flight(DEMOS.free, true);
    const hold = (until: () => boolean, dir: 'forward' | 'back') => {
      f.press = dir;
      for (let k = 0; k < 5000 && !until(); k++) f.advance(1 / 60);
      f.press = null;
    };
    hold(() => f.orbit.high >= GOAL, 'forward');
    for (let k = 0; k < 5000 && f.orbit.toHigh > 60; k++) f.advance(1 / 60);
    hold(() => f.orbit.low >= GOAL - 60, 'forward');
    f.advance(1 / 60);
    expect(f.won).toBe(true);
    expect(f.used).toBeLessThan(0.9);
    expect(hohmann(LOW, GOAL).reduce((a, b) => a + b)).toBeCloseTo(0.8, 1);
  });
  it('time can be slowed down, and the thrust gets finer with it', () => {
    const pushed = PACES.map(pace => {
      const f = new Flight(DEMOS.free, true);
      f.pace = pace;
      f.advance(1 / 60);
      const { rate } = f;
      f.press = 'forward';
      for (let k = 0; k < 60; k++) f.advance(1 / 60);
      return [rate, f.used * 1000];
    });
    expect(pushed[0][0]).toBeLessThan(12);
    expect(pushed[0][1]).toBeLessThan(15);
    for (let k = 1; k < PACES.length; k++) {
      expect(pushed[k][0]).toBeCloseTo(2 * pushed[k - 1][0], 0);
      expect(pushed[k][1]).toBeGreaterThanOrEqual(pushed[k - 1][1]);
    }
    expect(PACES).toContain(new Flight(DEMOS.free, true).pace);
  });
  it('ends in the air after braking too much, and stays bound with an empty tank', () => {
    const f = new Flight(DEMOS.free, true);
    f.press = 'back';
    for (let k = 0; k < 120; k++) f.advance(1 / 60);
    f.press = null;
    for (let k = 0; k < 5000 && !f.ended; k++) f.advance(1 / 60);
    expect(f.ended).toBe('air');
    const g = new Flight(DEMOS.free, true);
    g.press = 'forward';
    for (let k = 0; k < 2000; k++) g.advance(1 / 60);
    expect(g.fuel).toBe(0);
    expect(g.orbit.e).toBeLessThan(1);
  });
  it('too fast or beside the port it does not dock', () => {
    const d = new Docking(true);
    d.p = [20, 0, 0];
    d.v = [-2 * SOFT, 0, 0];
    for (let k = 0; k < 600; k++) d.advance(1 / 60);
    expect(d.ended).toBe('hard');
    const e = new Docking(true);
    e.p = [20, 2, 0];
    e.v = [-0.2, 0, 0];
    for (let k = 0; k < 900; k++) e.advance(1 / 60);
    expect(e.ended).toBe('beside');
  });
});
