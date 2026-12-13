// The second flight school: the computation, and what its texts and shows claim.
import { describe, expect, it } from 'vitest';
import { EARTH, GM, circling, coast } from '../src/astro/flight';
import { type V3, add, cross, dot, length, normalize, scale, sub } from '../src/astro/math';
import { moonPosition } from '../src/astro/moon';
import { SolarSystem } from '../src/astro/system';
import { FIRE, Launch, MOON, MOON_DAY, MOON_STARS, MOON_TANK, MoonTrip, Swing, TRIPS, type Trip, ahead, burn, fly, moonAt, moonOrbit, moonSpeed, parking } from '../src/astro/trips';
import bodies from '../src/data/bodies.json';
import tours from '../src/data/tours.json';
import type { BodiesFile } from '../src/data/types';
import type { Tour } from '../src/tours';
import de from '../locales/de.json';

const value = (t: Trip, key: string) => t.values().find(v => v.key === key)!.v;
/** Runs a show to its end, calling see() whenever the line changes. */
function run<T extends Trip>(t: T, see: (say: string) => void = () => {}) {
  let said = '', screen = 0;
  for (; !t.ended && screen < 200; screen += 1 / 60) {
    t.advance(1 / 60);
    if (t.say !== said) see(said = t.say);
    expect(de).toHaveProperty([`flight.say.${t.say}`]);
    for (const m of t.picture().marks) if (m.key) expect(de).toHaveProperty([`flight.mark.${m.key}`]);
    for (const v of t.values()) {
      expect(de).toHaveProperty([`flight.value.${v.key}`]);
      expect(Number.isFinite(v.v), v.key).toBe(true);
    }
  }
  expect(t.ended).toBe('done');
  expect(screen).toBeLessThan(75);
  return t;
}
const cape = () => new Launch({ up: [0.8788, 0, 0.4772], east: [0, 1, 0], lat: 0.4974 });

describe('between Earth and Moon', () => {
  it('the Moon is where the lunar theory has it', () => {
    for (const t of [0, 5000, 86400 * 3.3, 86400 * 9]) expect(length(sub(moonAt(t), moonPosition(MOON_DAY + t / 86400)))).toBeLessThan(0.5);
  });
  it('near the Earth the ship moves as on a two-body orbit, and small steps give the same', () => {
    const s = circling(400, 20);
    s.v = scale(s.v, 1.1);
    expect(length(sub(fly(s, 0, 6000).r, coast(s, 6000).r))).toBeLessThan(5);
    const b = burn(parking(FIRE.deg), 0, FIRE.dv), days = 2.9 * 86400;
    let small = b.s;
    for (let k = 0; k < days; k += 30) small = fly(small, b.t + k, Math.min(30, days - k));
    expect(length(sub(fly(b.s, b.t, days).r, small.r))).toBeLessThan(5);
  });
});

describe('what the second flight school says', () => {
  it('launch: straight up almost 300 km and back; with 7.8 km/s sideways into orbit for 9.4 km/s', () => {
    const l = cape();
    let top = 0;
    const said: string[] = [];
    run(l, say => {
      said.push(say);
      if (say === 'launchFall') top = l.height;
      if (say === 'launchOrbit') {
        expect(value(l, 'side')).toBeCloseTo(7.8, 1);
        expect(value(l, 'low')).toBeGreaterThan(120);
        expect(l.used).toBeGreaterThan(9);
        expect(l.used).toBeLessThan(9.6);
        expect(l.used / FIRE.dv).toBeCloseTo(3, 0);
      }
    });
    expect(top).toBeGreaterThan(280);
    expect(top).toBeLessThan(300);
    expect(said).toEqual(['launchUp', 'launchCoast', 'launchFall', 'launchAgain', 'launchTilt', 'launchSide', 'launchOrbit']);
  });

  it('to the Moon: 3.2 km/s, a good three days, the Moon moves on by about 40°', () => {
    expect(FIRE.dv).toBeCloseTo(3.2, 1);
    const m = run(new MoonTrip('moon', false));
    expect(m.t / 86400).toBeGreaterThan(3);
    expect(m.t / 86400).toBeLessThan(3.4);
    const turned = (Math.acos(dot(normalize(moonAt(0)), normalize(moonAt(m.t)))) * 180) / Math.PI;
    expect(turned).toBeCloseTo(40, -1);
    expect(value(m, 'aboveMoon')).toBeLessThan(1000);
    expect(m.view.name).toBe('far');
  });

  it('without braking: under 500 km above the Moon, around it, and home into the air or close by', () => {
    const m = new MoonTrip('pass', false);
    expect(m.plan.near!.height).toBeGreaterThan(440);
    expect(m.plan.near!.height).toBeLessThan(500);
    expect(m.plan.back).toBeLessThan(400);
    run(m);
    expect(length(m.ship.r)).toBeLessThan(EARTH + 2100);
    expect(m.used).toBe(FIRE.dv);
    // Where the Moon rules: a (m/M)^(2/5).
    expect(384400 * (1 / 81.3) ** 0.4).toBeCloseTo(66000, -3);
  });

  it('braking: under 900 m/s, then rounds of a good two and a half hours', () => {
    const m = run(new MoonTrip('brake', false));
    expect(m.used - FIRE.dv).toBeGreaterThan(0.82);
    expect(m.used - FIRE.dv).toBeLessThan(0.9);
    const o = moonOrbit(m.ship, m.t)!;
    expect(o.period / 3600).toBeGreaterThan(2.5);
    expect(o.period / 3600).toBeLessThan(2.8);
    expect(o.low).toBeGreaterThan(350);
  });

  it('at Jupiter: as fast as before at the planet, 26 instead of 14 km/s around the Sun, slower in front of it', () => {
    const system = new SolarSystem((bodies as BodiesFile).bodies), day = 9851, at = (d: number) => { system.update(d); return [...system.pos[system.get('jupiter')!.index]] as V3; };
    const way = scale(sub(at(day + 0.5), at(day - 0.5)), 1 / 86400), along = normalize(way), out = normalize(at(day));
    const w = new Swing(normalize(sub(out, scale(along, dot(out, along)))), along, length(way)), before = value(w, 'speedSun'), rel = value(w, 'speedJupiter');
    expect(before).toBeCloseTo(14, 0);
    const seen: Record<string, number> = {};
    run(w, say => {
      seen[say] = value(w, 'speedSun');
      if (say === 'swingFast' || say === 'swingSlow') expect(value(w, 'speedJupiter')).toBeCloseTo(rel, 2);
      expect(length(w.picture().ship)).toBeGreaterThan(340000);
    });
    expect(Math.round(seen.swingFast)).toBe(26);
    expect(seen.swingSlow).toBeLessThan(10);
  });
});

describe('flying to the Moon oneself', () => {
  const hold = (f: MoonTrip, press: 'forward' | 'back' | null, pace: number, until: () => boolean) => {
    f.press = press;
    f.pace = pace;
    for (let k = 0; k < 30000 && !until() && !f.ended; k++) f.advance(1 / 60);
    f.press = null;
    expect(until()).toBe(true);
  };
  /** As the lines say: at the mark forwards until the line reaches the Moon, at the lowest point brake. */
  const start = () => {
    const f = new MoonTrip('moon', true);
    hold(f, null, 1 / 4, () => f.say === 'fireNow');
    hold(f, null, 1 / 4, () => f.beforeFire() < 4);
    hold(f, 'forward', 1 / 4, () => !!f.plan.near && f.plan.near.height < 3000);
    return f;
  };
  it('works by following the lines, with three stars', () => {
    const f = start();
    expect(f.view.name).toBe('near');
    f.advance(1 / 60);
    expect(f.say).toBe('onTheWay');
    expect(f.view.name).toBe('far');
    hold(f, null, 1, () => f.say === 'brakeNow');
    expect(f.view.name).toBe('moon');
    hold(f, null, 1 / 8, () => f.t > f.plan.near!.t - 60);
    hold(f, 'back', 1 / 4, () => (moonOrbit(f.ship, f.t)?.high ?? Infinity) < 8000);
    hold(f, null, 1 / 4, () => f.won);
    expect(f.used).toBeLessThan(MOON_STARS[0]);
    expect(f.stars).toBe(3);
    // It stays there.
    for (let k = 0; k < 3000; k++) f.advance(1 / 60);
    expect(f.ended).toBe(null);
    expect(moonOrbit(f.ship, f.t)!.low).toBeGreaterThan(10);
  });
  it('three stars take care, a ship at rest falls into the Moon, and the tank runs dry', () => {
    expect(FIRE.dv + 0.86).toBeGreaterThan(MOON_STARS[0] - 0.1);
    expect(MOON_STARS[1]).toBeLessThan(MOON_TANK);
    const at = parking(0), o = { r: add(moonAt(0), scale(normalize(moonAt(0)), MOON + 100)), v: moonSpeed(0) };
    expect(ahead(o, 0).hits).toBe('moon');
    expect(ahead(at, 0).near).toBe(null);
    const f = new MoonTrip('moon', true);
    f.press = 'up';
    for (let k = 0; k < 4000 && !f.ended; k++) f.advance(1 / 60);
    expect(f.used).toBeLessThanOrEqual(MOON_TANK + 1e-9);
    // Out of the Earth's reach: still only numbers.
    const g = new MoonTrip('moon', true);
    g.press = 'forward';
    for (let k = 0; k < 4000 && !g.ended; k++) g.advance(1 / 60);
    for (const v of g.values()) expect(Number.isFinite(v.v), v.key).toBe(true);
  });
  it('the parking orbit lies in the plane of the Moon, 200 km up', () => {
    const s = parking(50), n = normalize(cross(moonAt(0), moonSpeed(0)));
    expect(dot(s.r, n)).toBeCloseTo(0, 6);
    expect(length(s.v)).toBeCloseTo(Math.sqrt(GM / (EARTH + 200)), 9);
  });
  it('every trip has its stop, and the text names the limit for three stars', () => {
    const stops = (tours.tours as unknown as Tour[]).find(t => t.id === 'orbits-2')!.stops;
    expect(stops.map(s => s.demo)).toEqual([...TRIPS, 'moon']);
    expect(stops[5].text.de).toContain(String(MOON_STARS[0] * 1000));
    expect(stops[5].text.de).toContain(String(MOON_TANK * 1000));
  });
});
