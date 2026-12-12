// Time: the simulation counts days since J2000.0 (2000-01-01 12:00 TT) in Terrestrial Time, which the IAU rotation
// models and the ephemerides use. Clocks show UTC; the difference ΔT = TT − UTC (69 s since 2017) turns the Earth by
// about 17′, so it is not ignored.

export const J2000_JD = 2451545.0;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const DAY_MS = 86400000;

// Leap seconds: UTC instants (ms) from which TAI − UTC has the given value (IERS Bulletin C). TT = TAI + 32.184 s.
const LEAP: [number, number][] = [
  [1972, 0, 10], [1972, 6, 11], [1973, 0, 12], [1974, 0, 13], [1975, 0, 14], [1976, 0, 15], [1977, 0, 16], [1978, 0, 17],
  [1979, 0, 18], [1980, 0, 19], [1981, 6, 20], [1982, 6, 21], [1983, 6, 22], [1985, 6, 23], [1988, 0, 24], [1990, 0, 25],
  [1991, 0, 26], [1992, 6, 27], [1993, 6, 28], [1994, 6, 29], [1996, 0, 30], [1997, 6, 31], [1999, 0, 32], [2006, 0, 33],
  [2009, 0, 34], [2012, 6, 35], [2015, 6, 36], [2017, 0, 37],
].map(([y, m, s]) => [Date.UTC(y, m, 1), s]);

/** TT − UTC in seconds. Leap seconds since 1972; before that the Espenak–Meeus fit (NASA eclipse pages) for ΔT. */
export function deltaT(ms: number): number {
  if (ms >= LEAP[0][0]) {
    let s = 10;
    for (const [from, v] of LEAP) if (ms >= from) s = v;
    return s + 32.184;
  }
  const y = 1970 + ms / (365.2425 * DAY_MS);
  if (y >= 1961) { const t = y - 1975; return 45.45 + 1.067 * t - t * t / 260 - t ** 3 / 718; }
  if (y >= 1941) { const t = y - 1950; return 29.07 + 0.407 * t - t * t / 233 + t ** 3 / 2547; }
  if (y >= 1920) { const t = y - 1920; return 21.2 + 0.84493 * t - 0.0761 * t * t + 0.0020936 * t ** 3; }
  if (y >= 1900) { const t = y - 1900; return -2.79 + 1.494119 * t - 0.0598939 * t * t + 0.0061966 * t ** 3 - 0.000197 * t ** 4; }
  const u = (y - 1820) / 100; // long-term parabola, good to a minute over the last centuries
  return -20 + 32 * u * u;
}

/** Days since J2000 (TT) for a UTC instant. */
export const daysFromDate = (ms: number) => (ms + deltaT(ms) * 1000 - J2000_MS) / DAY_MS;
/** UTC instant for days since J2000 (TT). */
export const dateFromDays = (d: number) => {
  const tt = J2000_MS + d * DAY_MS;
  return tt - deltaT(tt - deltaT(tt) * 1000) * 1000;
};
export const daysFromJd = (jd: number) => jd - J2000_JD;
