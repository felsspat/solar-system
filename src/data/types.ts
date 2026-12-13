// Shape of src/data/bodies.json (made by scripts/build-data.mjs) and public/data/stars.json (scripts/build-stars.mjs).

/** Pole and prime meridian (IAU): W = w0 + wd · days since J2000, degrees. */
export interface Pole {
  ra: number;
  dec: number;
  w0: number;
  wd: number;
  /** Turning faster and faster: w2 · days². */
  w2?: number;
  /** Drift of the pole, degrees per Julian century (IAU T terms). */
  dra?: number;
  ddec?: number;
}

/**
 * Keplerian elements. Angles in degrees, a in km, rates per day. Frame: the plane the angles refer to:
 * the ecliptic J2000, a Laplace plane given by its pole (ICRF), or the parent's equator.
 */
export interface Orbit {
  frame: 'ecliptic' | 'equator' | { ra: number; dec: number };
  /** Elements describe the barycentre of the body and its moons (planet tables, Pluto). */
  barycentric?: boolean;
  /** Julian date of the elements. */
  epoch: number;
  a: number;
  e: number;
  i: number;
  node: number;
  /** Argument of periapsis. */
  peri: number;
  /** Mean anomaly at epoch. */
  M: number;
  /** Mean motion, deg/day. */
  n: number;
  da?: number;
  de?: number;
  di?: number;
  dnode?: number;
  dperi?: number;
}

export type Kind = 'star' | 'planet' | 'dwarf' | 'moon' | 'asteroid' | 'trojan' | 'centaur' | 'tno' | 'hypothetical' | 'spacecraft' | 'lagrange' | 'comet';

/** A scientific paper, linked by DOI (and arXiv for a free copy). */
export interface Paper {
  authors: string;
  year: number;
  title: string;
  journal: string;
  doi: string;
  arxiv?: string;
}

/** A published value with its uncertainty: value (+plus/−minus), a range min–max, or ≈ value. */
export interface Range {
  key: string;
  unit: 'au' | 'deg' | 'earthMasses';
  value?: number;
  plus?: number;
  minus?: number;
  min?: number;
  max?: number;
  approx?: boolean;
}

export interface WikiLink {
  en: string;
  de?: string;
}

export interface BodyData {
  id: string;
  name: string;
  nameDe?: string;
  kind: Kind;
  parent: string | null;
  number?: number | null;
  designation?: string;
  class?: string;
  naif?: number;
  /** Mean radius in km; null when unknown. */
  radius?: number | null;
  radiusEq?: number;
  radiusPolar?: number;
  radiusSource?: 'wikidata';
  /** GM in km³/s². */
  gm?: number | null;
  rotationHours?: number | null;
  orbit?: Orbit;
  pole?: Pole;
  /** Turns the same side to its planet. */
  locked?: boolean;
  texture?: string;
  /** Its measured shape, public/models/<shape>.glb (km), instead of a ball. */
  shape?: string;
  rings?: { inner: number; outer: number; texture: string };
  wiki?: WikiLink;
  /** The Wikipedia link is an overview article, not one about this body. */
  wikiOverview?: boolean;
  // Proposed planets (src/data/hypothetical.json):
  radiusEstimated?: boolean;
  massEarth?: number;
  /** What the view makes up: 'position' on the orbit, 'orientation' of the orbit, 'orientationML' (best-fit model). */
  assumed?: string[];
  ranges?: Range[];
  papers?: Paper[];
  // Spacecraft (src/astro/spacecraft.ts): what it is, and its position relative to the parent at a time (null: unknown).
  craft?: import('../astro/spacecraft').CraftInfo;
  /** Comets (src/astro/comets.ts). */
  comet?: import('../astro/comets').CometInfo;
  /** Lagrange points (src/astro/lagrange.ts). */
  lagrange?: import('../astro/lagrange').LagrangeInfo;
  track?: (days: number, system: import('../astro/system').SolarSystem) => import('../astro/math').V3 | null;
}

export interface BodiesFile {
  generated: string;
  sources: Record<string, string>;
  bodies: BodyData[];
}

export interface ExoplanetData {
  name: string;
  /** Semi-major axis, AU. */
  a?: number;
  /** Orbital period, days. */
  period?: number;
  e?: number;
  /** Inclination against the plane of the sky, deg. */
  i?: number;
  /** Earth radii. */
  radius?: number;
  /** Earth masses. */
  mass?: number;
  /** Equilibrium temperature, K. */
  teq?: number;
  year?: number;
  method?: string;
  wiki?: WikiLink;
}

export interface StarData {
  name: string;
  /** Host name in the NASA Exoplanet Archive. */
  host?: string;
  proper?: string;
  hip?: number;
  spect?: string;
  /** Light years, ecliptic J2000. */
  pos: [number, number, number];
  absmag?: number;
  /** B−V colour index. */
  ci?: number;
  teff?: number;
  /** Solar radii. */
  radius?: number;
  /** Solar masses. */
  mass?: number;
  planets?: ExoplanetData[];
  wiki?: WikiLink;
}

export interface StarsFile {
  generated: string;
  sources: Record<string, string>;
  stars: StarData[];
}
