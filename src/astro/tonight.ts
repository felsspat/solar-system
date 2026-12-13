// What there is to see with the naked eye in the coming night from a place: light, Moon, planets, comets, close meetings. Pure computation.
import { type CometInfo, cometMagnitude } from './comets';
import { type V3, DEG, sub } from './math';
import { apparentMagnitude } from './magnitude';
import { type Place, altAz, artificialFromSqm, at, observer, separation, skyNow } from './sky';
import { type Shower, dayOfLongitude, showersNow } from './meteors';
import type { Moment } from './passes';
import type { SolarSystem } from './system';

/** The Sun's or Moon's upper edge on the horizon, with the bending of light in the air. */
export const EDGE = -0.833;
/** Height from which a planet counts as seen (over houses and trees it needs more), steps of the search in days. */
const LOWEST = 5, STEP = 5 / 1440;
const EYE = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus'], GLASS = ['uranus', 'neptune'];
/** Closer than this is a meeting worth looking at, degrees. */
const CLOSE = 6;

export interface Seen {
  id: string;
  from: number;
  to: number;
  /** Highest while it is seen. */
  best: Moment;
  mag: number;
  /** Seen right from dusk on / until dawn. */
  evening: boolean;
  morning: boolean;
}
export interface Meeting { ids: [string, string]; degrees: number; when: Moment }
export interface MoonTonight {
  illuminated: number;
  /** 0 new … 2 first quarter … 4 full … 6 last quarter. */
  phase: number;
  rise: number | null;
  set: number | null;
  /** Highest in this night; null: it stays below the horizon. */
  best: Moment | null;
  nextFull: number;
}
export interface Night {
  /** Sunset or, when it is night already, now; null: the Sun does not rise. */
  start: number;
  sunset: number | null;
  sunrise: number | null;
  /** Really dark (Sun 18° down), if it gets so. */
  dark: [number, number] | null;
  moon: MoonTonight;
  planets: Seen[];
  comets: Seen[];
  /** With binoculars only. */
  glass: Seen[];
  meetings: Meeting[];
  showers: ShowerTonight[];
}
/** rate: meteors an hour for one person, at the best moment of the night; peak: the nearest one. */
export interface ShowerTonight { shower: Shower; rate: number; best: Moment; peak: number }

/** Moment at which a height that runs from a (at d) to b (one step later) passes a limit. */
const cross = (d: number, a: number, b: number, limit: number) => d + (STEP * (limit - a)) / (b - a);

/** How far the Moon has gone ahead of the Sun, seen from the Earth, 0 … 360°. */
function age(system: SolarSystem, days: number): number {
  system.update(days);
  const e = system.pos[system.get('earth')!.index], m = sub(system.pos[system.get('moon')!.index], e);
  const turn = (Math.atan2(m[1], m[0]) - Math.atan2(-e[1], -e[0])) / DEG;
  return ((turn % 360) + 360) % 360;
}

/** The next full Moon after a moment. */
export function fullMoon(system: SolarSystem, from: number): number {
  let a = from;
  while (!(age(system, a) < 180 && age(system, a + 1) >= 180)) a++;
  let b = a + 1;
  for (let k = 0; k < 20; k++) {
    const m = (a + b) / 2;
    if (age(system, m) < 180) a = m;
    else b = m;
  }
  return b;
}

/**
 * The night that is now, or the next one. system: Sun, planets and Moon alone (its time is moved); sqm: brightness of the sky there.
 * null: the Sun does not set within the next day.
 */
export function nightAt(system: SolarSystem, place: Place, now: number, sqm: number, comets: [string, CometInfo][] = []): Night | null {
  const sunAlt = (d: number) => {
    system.update(d);
    const o = observer(system, place);
    return altAz(o, sub([0, 0, 0], o.pos)).alt;
  };
  // The first stretch without Sun that still lasts a while: shortly before sunrise it is about the next evening.
  const down: { d: number; alt: number }[] = [];
  let sunset: number | null = null, sunrise: number | null = null, before = sunAlt(now - STEP);
  for (let d = now; d < now + 2.1; d += STEP) {
    const alt = sunAlt(d);
    if (alt < EDGE) {
      if (!down.length) {
        if (d > now + 1) return null;
        sunset = before >= EDGE ? cross(d - STEP, before, alt, EDGE) : null;
      }
      down.push({ d, alt });
      if (down.length * STEP >= 1) break; // the Sun stays down
    } else if (down.length) {
      if (down.length * STEP > 45 / 1440) {
        sunrise = cross(d - STEP, before, alt, EDGE);
        break;
      }
      down.length = 0;
    }
    before = alt;
  }
  if (!down.length) return null;

  const start = down[0].d, year = 2000 + start / 365.25, artificial = artificialFromSqm(sqm);
  const earthAt = (d: number) => {
    system.update(d);
    return system.pos[system.get('earth')!.index];
  };
  interface Look { days: number; alt: number; az: number; mag: number; seen: boolean; dir: V3 }
  const looks = new Map<string, Look[]>(), moons: Look[] = [];
  let lit = 0;
  const showers = new Map<string, ShowerTonight>();
  for (const { d } of down) {
    system.update(d);
    const s = skyNow(system, place, year, artificial), from = s.observer.pos;
    moons.push({ days: d, alt: s.moon.alt, az: s.moon.az, mag: -12, seen: s.moon.alt > 2, dir: s.moon.dir });
    if (moons.length * 2 <= down.length + 1) lit = s.moon.illuminated;
    for (const x of showersNow(system, s)) {
      if (x.rate > (showers.get(x.shower.code)?.rate ?? 0)) showers.set(x.shower.code, { shower: x.shower, rate: x.rate, best: { days: d, alt: x.alt, az: x.az }, peak: NaN });
    }
    const add = (id: string, pos: V3, mag: number | null) => {
      const dir = sub(pos, from), p = altAz(s.observer, dir);
      if (!looks.has(id)) looks.set(id, []);
      looks.get(id)!.push({ days: d, ...p, mag: mag ?? 99, seen: mag != null && p.alt >= LOWEST && mag < at(s, dir).limit, dir });
    };
    for (const id of new Set([...EYE, ...GLASS])) {
      const pos = system.pos[system.get(id)!.index];
      add(id, pos, apparentMagnitude(id, pos, from));
    }
    for (const [id, info] of comets) {
      const mag = cometMagnitude(info, d, from, earthAt);
      if (mag == null || mag > 7) continue;
      add(id, info.position(d), mag);
    }
  }

  const summary = (id: string, use: (l: Look) => boolean): Seen | null => {
    const all = looks.get(id) ?? [], seen = all.filter(use);
    if (seen.length < 3) return null;
    const best = seen.reduce((a, b) => (b.alt > a.alt ? b : a)), hour = 1 / 24;
    return { id, from: seen[0].days, to: seen[seen.length - 1].days, best: { days: best.days, alt: best.alt, az: best.az }, mag: best.mag,
      evening: seen[0].days - start < 1.2 * hour, morning: down[down.length - 1].d - seen[seen.length - 1].days < 1.2 * hour };
  };
  const list = (ids: string[], use: (l: Look) => boolean) => ids.map(id => summary(id, use)).filter(s => s != null);
  const planets = list(EYE, l => l.seen).sort((a, b) => a.mag - b.mag);
  const sun = new Map(down.map(x => [x.d, x.alt]));
  const glass = list(GLASS.filter(id => !planets.some(p => p.id === id)), l => l.alt > 15 && sun.get(l.days)! < -12);
  const cometIds = comets.map(c => c[0]);

  // Meetings: the Moon with planets, planets with each other, both seen at that moment.
  const meetings: Meeting[] = [], bright = planets.filter(p => p.id !== 'uranus').map(p => p.id);
  const meet = (a: string, b: string, x: Look[], y: Look[]) => {
    let best: Meeting | null = null;
    x.forEach((l, k) => {
      const m = y[k];
      if (!l.seen || !m.seen) return;
      const degrees = separation(l.dir, m.dir);
      if (degrees < (best?.degrees ?? CLOSE)) best = { ids: [a, b], degrees, when: { days: l.days, alt: (l.alt + m.alt) / 2, az: m.az } };
    });
    if (best) meetings.push(best);
  };
  bright.forEach((a, k) => {
    meet('moon', a, moons, looks.get(a)!);
    for (const b of bright.slice(k + 1)) meet(a, b, looks.get(a)!, looks.get(b)!);
  });

  let rise: number | null = null, set: number | null = null;
  for (let k = 1; k < moons.length; k++) {
    const a = moons[k - 1], b = moons[k];
    if (a.alt < EDGE && b.alt >= EDGE) rise ??= cross(a.days, a.alt, b.alt, EDGE);
    if (a.alt >= EDGE && b.alt < EDGE) set ??= cross(a.days, a.alt, b.alt, EDGE);
  }
  const top = moons.reduce((a, b) => (b.alt > a.alt ? b : a)), black = down.filter(x => x.alt < -18);
  const middle = down[down.length >> 1].d;
  const many = [...showers.values()].filter(x => x.rate >= 2).sort((a, b) => b.rate - a.rate);
  for (const x of many) x.peak = dayOfLongitude(d => [...earthAt(d)] as V3, x.shower.peak, middle);
  return {
    start: sunset ?? start, sunset, sunrise, dark: black.length ? [black[0].d, black[black.length - 1].d] : null,
    moon: { illuminated: lit, phase: Math.round(age(system, middle) / 45) % 8, rise, set, best: top.alt > 2 ? { days: top.days, alt: top.alt, az: top.az } : null,
      nextFull: fullMoon(system, start) },
    planets, glass, meetings, showers: many, comets: list(cometIds, l => l.seen).sort((a, b) => a.mag - b.mag),
  };
}
