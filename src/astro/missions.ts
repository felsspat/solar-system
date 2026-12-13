// Missions that stayed at a planet or went to the Moon (Cassini, Juno, Artemis II), or around a comet (Rosetta) or asteroid (OSIRIS-REx): what they are comes with the page
// (src/data/missions.json), their paths only when needed (public/data/missions/, scripts/build-missions.mjs). Positions and velocities
// at uneven times, dense where the path bends; between them a cubic curve that fits both (Hermite).
import type { BodyData, WikiLink } from '../data/types';
import { type V3, add, scale } from './math';
import type { SampledPath } from './paths';
import type { CraftInfo, CraftKind, Flyby } from './spacecraft';
import type { SolarSystem } from './system';
import { J2000_JD, daysFromDate } from './time';

/** cols: minutes since jd0; x, y, z in km; their velocities in 0.1 m/s; each the difference from the value before. */
export interface PackedWay {
  jd0: number;
  /** For slow paths close by: places in so many km, velocities in so many 0.1 m/s. */
  unit?: number;
  cols: number[][];
}
export interface MissionFile {
  id: string;
  /** Around the Sun, until some weeks after the arrival. */
  way?: PackedWay;
  /** Relative to a planet, in the order of `passes`. */
  legs: (PackedWay | null)[];
}
export interface MissionHead {
  id: string;
  file: string;
  name: string;
  kind: CraftKind;
  horizons: string;
  from: number;
  to: number;
  ended?: boolean;
  /** Finished ones: the moment shown when someone chooses it while the clock stands at another time. */
  show?: string;
  tour: string;
  wiki?: WikiLink;
  passes: { body?: string; /** Not one of our bodies. */ name?: string; jd: number; km: number; arrival?: boolean; orbit?: boolean; whole?: boolean }[];
}

/** Part of a mission's CraftInfo: whether its path is here yet, and how to get it. */
export interface Mission {
  ready: boolean;
  failed: boolean;
  /** false: could not be loaded (`failed`; it can be tried again). */
  load: () => Promise<boolean>;
  ended: boolean;
  show?: number;
  tour: string;
}

/** Points drawn between two samples. */
const DRAWN = 5;
/** How long before its first day around a planet the path relative to it fades in (days): our planets are a little off. */
const ARRIVE = 20, PASS = 0.15;

export function mission(p: PackedWay): SampledPath {
  const sum = (c: number[], k: number) => { let v = 0; const f = k ? p.unit ?? 1 : 1; return Float64Array.from(c, x => (v += x) * f); };
  const [minutes, x, y, z, vx, vy, vz] = p.cols.map(sum);
  const t = minutes.map(m => p.jd0 - J2000_JD + m / 1440), n = t.length;
  const place = [x, y, z], speed = [vx, vy, vz];
  const at = (days: number): V3 | null => {
    if (!(days >= t[0] && days <= t[n - 1])) return null;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (t[m] <= days) lo = m;
      else hi = m;
    }
    const u = (days - t[lo]) / (t[hi] - t[lo]), w = 1 - u, h = (t[hi] - t[lo]) * 8.64; // 0.1 m/s × days → km
    return [0, 1, 2].map(c => w * w * (1 + 2 * u) * place[c][lo] + u * u * (3 - 2 * u) * place[c][hi] + h * u * w * (w * speed[c][lo] - u * speed[c][hi])) as V3;
  };
  let drawn: { times: number[]; xyz: number[] } | null = null;
  const points = () => {
    if (drawn) return drawn;
    drawn = { times: [], xyz: [] };
    for (let k = 0; k < n; k++) for (let j = 0; j < (k < n - 1 ? DRAWN : 1); j++) {
      const d = j ? t[k] + ((t[k + 1] - t[k]) * j) / DRAWN : t[k];
      drawn.times.push(d);
      drawn.xyz.push(...at(d)!);
    }
    return drawn;
  };
  return { from: t[0], to: t[n - 1], step: (t[n - 1] - t[0]) / (n - 1), at, get xyz() { return points().xyz; }, get times() { return points().times; } };
}

export function missionBodies(heads: MissionHead[], fetchFile: (file: string) => Promise<MissionFile | null>): BodyData[] {
  return heads.map(head => {
    const from = head.from - J2000_JD, to = head.to - J2000_JD;
    const flybys = head.passes.map((p): Flyby => ({ body: p.body, name: p.name, days: p.jd - J2000_JD, km: p.km, arrival: p.arrival, orbit: p.orbit, whole: p.whole }));
    /** Asked for a place before the path was here: with the clock stopped it would not ask again. */
    let asked: SolarSystem | null = null;
    let way: SampledPath | null = null, loading: Promise<boolean> | null = null;
    const info: Mission = {
      ready: false, failed: false, ended: !!head.ended, show: head.show ? daysFromDate(Date.parse(head.show + 'Z')) : undefined, tour: head.tour,
      load: () => loading ??= fetchFile(head.file).then(f => {
        if (!f) {
          loading = null;
          info.failed = true;
          return false;
        }
        if (f.way) craft.path = way = mission(f.way);
        f.legs.forEach((l, k) => { if (l) flybys[k].path = mission(l); });
        if (asked) asked.days = NaN;
        return (info.ready = true);
      }),
    };
    const craft: CraftInfo = { kind: head.kind, horizons: head.horizons, from, to, centre: 'sun', flybys, mission: info };
    const track = (days: number, system: SolarSystem): V3 | null => {
      if (!(days >= from && days <= to)) return null;
      if (!info.ready) {
        asked = system;
        if (!info.failed) void info.load(); // not again and again by itself
        return null;
      }
      const far = way?.at(days) ?? null;
      const f = flybys.find(f => f.path && days >= f.path.from && days <= f.path.to);
      const centre = f && system.get(f.body!); // comets come after the start
      if (!f || !centre) return far;
      const here = add(centre.comet ? centre.comet.position(days) /* may come after us in this update */ : system.place(centre), f.path!.at(days)!);
      if (!far) return here;
      const u = Math.min(1, (days - f.path!.from) / (f.orbit ? ARRIVE : PASS), !f.orbit ? (f.path!.to - days) / PASS : f.path!.to < to - 1 ? (f.path!.to - days) / ARRIVE /* goes on elsewhere */ : 1), w = u * u * (3 - 2 * u);
      return add(scale(far, 1 - w), scale(here, w));
    };
    return { id: head.id, name: head.name, kind: 'spacecraft', parent: 'sun', radius: null, wiki: head.wiki, craft, track };
  });
}
