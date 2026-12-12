// The sky seen from a place on Earth: where that place is, which way is up, how bright the sky is and which stars one
// can see. Pure maths, no Three.js.
//
// Sky brightness, extinction and the naked-eye limit follow B. E. Schaefer, "To the Visual Limits", Sky & Telescope
// 95/5 (May 1998) 57–60, built on K. Krisciunas & B. E. Schaefer, "A model of the brightness of moonlight",
// PASP 103 (1991) 1033, and B. E. Schaefer, "Telescopic limiting magnitudes", PASP 102 (1990) 212. V band only.
// Light pollution is added as a measured zenith brightness, spread over the sky like the natural glow.
import { DEG, type V3, add, dot, normalize, scale, sub } from './math';
import { type Cover, moonInShadow, sunBehindMoon } from './shadow';
import type { SolarSystem } from './system';

// ---------- the observer ----------

export interface Place {
  /** Geodetic latitude and east longitude, degrees; height above sea level, metres. */
  lat: number;
  lon: number;
  height: number;
}

export interface Observer {
  /** Heliocentric position (ecliptic J2000, km). */
  pos: V3;
  /** Unit vectors (ecliptic J2000) of east, north and up (the local vertical) at the place. */
  east: V3;
  north: V3;
  up: V3;
}

const WGS84_A = 6378.137;
const WGS84_F = 1 / 298.257223563;

/** Where the place is and how it is turned, at the system's current time (WGS84 ellipsoid on the IAU Earth). */
export function observer(system: SolarSystem, place: Place): Observer {
  const earth = system.get('earth')!;
  const f = system.frame(earth);
  const phi = place.lat * DEG, lam = place.lon * DEG, h = place.height / 1000;
  const e2 = WGS84_F * (2 - WGS84_F);
  const n = WGS84_A / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const fixed = (x: number, y: number, z: number): V3 => add(add(scale(f.x, x), scale(f.y, y)), scale(f.z, z));
  const offset = fixed((n + h) * Math.cos(phi) * Math.cos(lam), (n + h) * Math.cos(phi) * Math.sin(lam), (n * (1 - e2) + h) * Math.sin(phi));
  return {
    pos: add(system.pos[earth.index], offset),
    up: fixed(Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi)),
    east: fixed(-Math.sin(lam), Math.cos(lam), 0),
    north: fixed(-Math.sin(phi) * Math.cos(lam), -Math.sin(phi) * Math.sin(lam), Math.cos(phi)),
  };
}

/** Altitude and azimuth (degrees; azimuth from north through east) of a direction. No refraction. */
export function altAz(o: Observer, dir: V3): { alt: number; az: number } {
  const d = normalize(dir);
  const alt = Math.asin(Math.max(-1, Math.min(1, dot(d, o.up)))) / DEG;
  const az = ((Math.atan2(dot(d, o.east), dot(d, o.north)) / DEG) + 360) % 360;
  return { alt, az };
}

/** Direction (ecliptic J2000) of an altitude and azimuth. */
export function direction(o: Observer, alt: number, az: number): V3 {
  const ca = Math.cos(alt * DEG);
  return add(add(scale(o.north, ca * Math.cos(az * DEG)), scale(o.east, ca * Math.sin(az * DEG))), scale(o.up, Math.sin(alt * DEG)));
}

// ---------- units ----------

/** Sky brightness: nanolamberts ↔ V magnitudes per square arcsecond (Krisciunas & Schaefer 1991, eq. 1). */
export const nLFromMag = (m: number) => 34.08 * Math.exp(20.7233 - 0.92104 * m);
export const magFromNL = (b: number) => (20.7233 - Math.log(b / 34.08)) / 0.92104;
/** The natural night sky that light-pollution atlases compare with: 22.0 mag/arcsec² (≈ 171 µcd/m²). */
export const NATURAL_REFERENCE_MAG = 22.0;
/** Artificial zenith brightness (nL) from a measured total zenith brightness (e.g. a Sky Quality Meter reading). */
export const artificialFromSqm = (sqm: number) => Math.max(0, nLFromMag(sqm) - nLFromMag(NATURAL_REFERENCE_MAG));

// ---------- the model ----------

export interface Conditions {
  place: Place;
  /** Decimal year (for the season and the solar cycle of the airglow). */
  year: number;
  /** Altitude of the Sun and the Moon (degrees). */
  sunAlt: number;
  moonAlt: number;
  /** Angle Sun–observer–Moon (degrees): 0 new moon, 180 full moon. */
  moonElongation: number;
  /** Artificial zenith brightness, nanolamberts (0: no light pollution). */
  artificial: number;
  /** Share of sunlight and moonlight left during an eclipse (1: no eclipse). */
  sunlight?: number;
  moonlight?: number;
  relativeHumidity?: number;
  temperature?: number;
}

const MAG = (m: number) => 10 ** (-0.4 * m);
/** Schaefer's brightness unit → nanolamberts. */
const TO_NL = 1 / 1.11e-15;

/** Air mass along a zenith angle (radians), for scattered light (Schaefer). */
const airMass = (z: number) => {
  const c = Math.cos(z);
  return c > 0 ? 1 / (c + 0.025 * Math.exp(-11 * c)) : 40;
};

/** Scattering of a point source's light at angular distance rho (degrees) (Krisciunas & Schaefer 1991, eq. 21). */
function scattering(rho: number): number {
  const r = Math.max(rho, 0.25);
  return 6.2e7 / (r * r) + 10 ** (6.15 - r / 40) + 229086 * (1.06 + Math.cos(r * DEG) ** 2);
}

export class SkyModel {
  /** Extinction coefficients in V (magnitudes per air mass): Rayleigh, aerosol, ozone, water vapour. */
  readonly kr: number;
  readonly ka: number;
  readonly ko: number;
  readonly kw: number;
  readonly k: number;
  private yearTerm: number;
  private moonMag: number;
  private c3: number;
  private c4: number;
  private artificialZenith: number;

  constructor(readonly c: Conditions) {
    const lat = c.place.lat * DEG, h = c.place.height;
    const rh = c.relativeHumidity ?? 40, temp = c.temperature ?? 15;
    const month = ((c.year % 1) + 1) % 1 * 12 + 1;
    const ma = ((month - 3) * Math.PI) / 6;
    this.kr = 0.1066 * Math.exp(-h / 8200);
    let ka = 0.1 * Math.exp(-h / 1500);
    if (rh > 0) ka *= (rh >= 100 ? 1e6 : 1 - 0.32 / Math.log(rh / 100)) ** 1.33;
    // Aerosols grow in summer (sign follows the hemisphere).
    this.ka = ka * (1 + Math.sin(ma) * Math.sin(lat));
    this.ko = (0.031 * (3 + 0.4 * (lat * Math.cos(ma) - Math.cos(3 * lat)))) / 3;
    this.kw = 0.031 * 0.94 * (rh / 100) * Math.exp(temp / 15) * Math.exp(-h / 8200);
    this.k = this.kr + this.ka + this.ko + this.kw;
    // Airglow follows the 11-year solar cycle (±30 %).
    this.yearTerm = 1 + 0.3 * Math.cos((2 * Math.PI * (c.year - 1992)) / 11);
    const phase = Math.abs(180 - c.moonElongation); // 0 at full moon
    this.moonMag = -12.73 + 0.026 * phase + 4e-9 * phase ** 4 - 2.5 * Math.log10(c.moonlight ?? 1);
    this.c3 = MAG(this.k * airMass((90 - c.moonAlt) * DEG));
    this.c4 = MAG(this.k * airMass((90 - c.sunAlt) * DEG));
    this.artificialZenith = c.artificial / this.glow(0);
  }

  /** Shape of a glow spread over the sky (natural airglow; also used for light pollution): 1 at the zenith before extinction. */
  private glow(z: number): number {
    const s = Math.sin(z);
    return (0.4 + 0.6 / Math.sqrt(1 - 0.96 * s * s)) * MAG(this.k * airMass(z));
  }

  /** Extinction (magnitudes) of a star at altitude alt (degrees). */
  extinction(alt: number): number {
    const z = (90 - Math.max(alt, -1)) * DEG;
    const c = Math.cos(z);
    const t = Math.sin(z) / (1 + 20 / 6378);
    const gas = 1 / (c + 0.0286 * Math.exp(-10.5 * c));
    const aerosol = 1 / (c + 0.0123 * Math.exp(-24.5 * c));
    const ozone = 1 / Math.sqrt(1 - t * t);
    return (this.kr + this.kw) * gas + this.ka * aerosol + this.ko * ozone;
  }

  /**
   * Sky brightness (nanolamberts) at altitude alt, at angular distances distMoon and distSun (degrees) from the Moon
   * and the Sun, split by source.
   */
  brightness(alt: number, distMoon: number, distSun: number) {
    const z = (90 - Math.max(alt, 0)) * DEG;
    const direct = MAG(this.k * airMass(z));
    const natural = 1e-13 * this.yearTerm * this.glow(z) * TO_NL;
    const artificial = this.artificialZenith * this.glow(z);
    let moon = MAG(this.moonMag + 11.05 + 43.27) * (1 - direct)
      * (scattering(distMoon) * this.c3 + 440000 * (1 - this.c3)) * TO_NL;
    if (this.c.moonAlt < 0) moon *= Math.exp(100 * this.c.moonAlt * DEG);
    let twilight = MAG(-26.74 + 11.05 + 32.5 - this.c.sunAlt - z / (2 * Math.PI * this.k));
    twilight *= (100 / Math.max(distSun, 1)) * (1 - MAG(this.k)) * TO_NL;
    const day = MAG(-26.74 + 11.05 + 43.27) * (1 - direct)
      * (scattering(distSun) * this.c4 + 440000 * (1 - this.c4)) * TO_NL;
    const sun = Math.min(day, twilight) * (this.c.sunlight ?? 1);
    return { natural, artificial, moon, sun, total: natural + artificial + moon + sun };
  }

  /** Faintest star (V magnitude, before extinction) an eye adapted to the dark sees against a sky of b nanolamberts. */
  static limitAgainst(b: number): number {
    const [c1, c2] = b > 1500 ? [4.4668e-9, 1.2589e-6] : [1.5849e-10, 1.2589e-2];
    const th = c1 * (1 + Math.sqrt(c2 * b)) ** 2;
    return -16.57 - 2.5 * Math.log10(th);
  }

  /** Faintest star (catalogue V magnitude) one can see at altitude alt with the given distances to Moon and Sun. */
  limit(alt: number, distMoon: number, distSun: number): number {
    return SkyModel.limitAgainst(this.brightness(alt, distMoon, distSun).total) - this.extinction(alt);
  }
}

// ---------- everything at once for a place and time ----------

export interface SkyNow {
  observer: Observer;
  model: SkyModel;
  /** cover: what the Moon hides of the Sun. */
  sun: { alt: number; az: number; dir: V3; cover: Cover };
  moon: { alt: number; az: number; dir: V3; elongation: number; illuminated: number; umbra: number };
}

/** Angle between two directions, degrees. */
export const separation = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(normalize(a), normalize(b))))) / DEG;

/** In a total eclipse of the Sun the sky is about as dark as 40 minutes after sunset; the eclipsed Moon is ~10 mag fainter. */
const CORONA_LIGHT = 2.5e-4, COPPER_LIGHT = 1e-4;

export function skyNow(system: SolarSystem, place: Place, year: number, artificial: number): SkyNow {
  const o = observer(system, place);
  const earthPos = system.pos[system.get('earth')!.index];
  const sunDir = sub([0, 0, 0], o.pos);
  const moonDir = sub(system.pos[system.get('moon')!.index], o.pos);
  const sun = { ...altAz(o, sunDir), dir: normalize(sunDir), cover: sunBehindMoon(sunDir, moonDir) };
  const elongation = separation(sunDir, moonDir);
  // Phase angle at the Moon (Sun–Moon–observer), for the lit fraction.
  const moonToSun = sub([0, 0, 0], system.pos[system.get('moon')!.index]);
  const phaseAngle = separation(moonToSun, scale(moonDir, -1));
  const moon = { ...altAz(o, moonDir), dir: normalize(moonDir), elongation, illuminated: (1 + Math.cos(phaseAngle * DEG)) / 2,
    /** Share of the Moon's diameter in the Earth's dark shadow (from 1 on: all of it). */
    umbra: Math.max(0, moonInShadow(scale(earthPos, -1), sub(system.pos[system.get('moon')!.index], earthPos)).umbra) };
  const model = new SkyModel({ place, year, sunAlt: sun.alt, moonAlt: moon.alt, moonElongation: elongation, artificial,
    sunlight: Math.max(CORONA_LIGHT, 1 - sun.cover.area), moonlight: Math.max(COPPER_LIGHT, 1 - Math.min(1, moon.umbra)) });
  return { observer: o, model, sun, moon };
}

/** Limit and brightness at a direction. */
export function at(s: SkyNow, dir: V3) {
  const { alt } = altAz(s.observer, dir);
  const dm = separation(dir, s.moon.dir), ds = separation(dir, s.sun.dir);
  const b = s.model.brightness(alt, dm, ds);
  return { alt, brightness: b, limit: SkyModel.limitAgainst(b.total) - s.model.extinction(alt), extinction: s.model.extinction(alt) };
}

/** Name of the light: day, the three twilights, night (Sun altitude in degrees). */
export function daylight(sunAlt: number): 'day' | 'civil' | 'nautical' | 'astronomical' | 'night' {
  return sunAlt > -0.833 ? 'day' : sunAlt > -6 ? 'civil' : sunAlt > -12 ? 'nautical' : sunAlt > -18 ? 'astronomical' : 'night';
}
