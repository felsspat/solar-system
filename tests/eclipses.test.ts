// Eclipses against an independent ephemeris (Astronomy Engine) and published circumstances.
import * as A from 'astronomy-engine';
import { describe, expect, it } from 'vitest';
import { eclipseEvents, lunarEclipseAt, solarEclipseAt } from '../src/astro/eclipses';
import { cover } from '../src/astro/shadow';
import { SolarSystem } from '../src/astro/system';
import { dateFromDays, daysFromDate } from '../src/astro/time';
import bodies from '../src/data/bodies.json';
import type { BodiesFile } from '../src/data/types';

const system = new SolarSystem((bodies as BodiesFile).bodies);
const day = (iso: string) => daysFromDate(Date.parse(iso));
const from = day('1980-01-01'), to = day('2050-01-01');
const all = eclipseEvents(system.bodies, from, to);
const near = (iso: string) => all.find(e => Math.abs(e.days - day(iso)) < 1)!;

describe('eclipses of the Sun', () => {
  it('are those Astronomy Engine finds, at the same time and place', () => {
    const mine = all.filter(e => e.type === 'solar');
    let n = 0, minutes = 0, place = 0;
    for (let e = A.SearchGlobalSolarEclipse(A.AstroTime.FromTerrestrialTime(from)); e.peak.tt < to; e = A.NextGlobalSolarEclipse(e.peak)) {
      const m = mine[n++];
      minutes = Math.max(minutes, Math.abs(m.days - e.peak.tt) * 1440);
      if (e.kind === A.EclipseKind.Partial) {
        // Astronomy Engine counts the shadow's axis only: three times the shadow itself still touches a pole.
        if (m.eclipse !== 'partial') expect(['2014-04-29', '2043-04-09', '2043-10-03']).toContain(new Date(dateFromDays(m.days)).toISOString().slice(0, 10));
        continue;
      }
      expect(m.eclipse, e.peak.toString()).toBe(e.kind);
      // Their longitudes count with their predicted ΔT (the Earth turns 15° an hour): taken out here.
      const turned = (e.peak.tt - e.peak.ut - (m.days - daysUt(m.days))) * 360;
      const dLon = ((m.lon! - e.longitude! - turned + 540) % 360) - 180;
      place = Math.max(place, Math.hypot(m.lat! - e.latitude!, dLon * Math.cos(m.lat! * Math.PI / 180)) * 111);
    }
    console.log(`${n} eclipses of the Sun: at most ${minutes.toFixed(1)} min and ${place.toFixed(0)} km off`);
    expect(n).toBe(mine.length);
    expect(minutes).toBeLessThan(3);
    expect(place).toBeLessThan(400);
  });

  it('are total in Luxor on 2 August 2027 and partial in Frankfurt', () => {
    const e = near('2027-08-02T10:07:00Z');
    expect(e.eclipse).toBe('total');
    expect(e.lat).toBeCloseTo(25.5, 0);
    expect(e.lon).toBeCloseTo(33.2, 0);
    const luxor = solarEclipseAt(system, { lat: 25.69, lon: 32.64, height: 80 }, e.days)!;
    expect(luxor.cover!.kind).toBe('total');
    expect(Math.abs(luxor.days - day('2027-08-02T10:05:00Z')) * 1440).toBeLessThan(3);
    const frankfurt = solarEclipseAt(system, { lat: 50.11, lon: 8.68, height: 110 }, e.days)!;
    const ref = A.SearchLocalSolarEclipse(A.MakeTime(new Date('2027-07-20')), new A.Observer(50.11, 8.68, 110));
    expect(frankfurt.cover!.kind).toBe('partial');
    expect(frankfurt.cover!.area).toBeCloseTo(ref.obscuration, 1);
    expect(Math.abs(frankfurt.days - daysFromDate(ref.peak.time.date.getTime())) * 1440).toBeLessThan(3);
    expect(solarEclipseAt(system, { lat: -33.9, lon: 151.2, height: 0 }, e.days)).toBeNull(); // Sydney: night
  });
});

/** Days since J2000 in UTC for a time in TT. */
const daysUt = (d: number) => (dateFromDays(d) - Date.UTC(2000, 0, 1, 12)) / 86400000;

describe('eclipses of the Moon', () => {
  it('are those Astronomy Engine finds', () => {
    const mine = all.filter(e => e.type === 'lunar');
    let n = 0, minutes = 0, depth = 0;
    for (let e = A.SearchLunarEclipse(A.AstroTime.FromTerrestrialTime(from)); e.peak.tt < to; e = A.NextLunarEclipse(e.peak)) {
      if (e.kind === A.EclipseKind.Penumbral) continue;
      const m = mine[n++];
      expect(m.eclipse, e.peak.toString()).toBe(e.kind);
      minutes = Math.max(minutes, Math.abs(m.days - e.peak.tt) * 1440);
      if (e.kind === A.EclipseKind.Partial) depth = Math.max(depth, Math.abs(cover(MOON, umbraOf(m.magnitude!), gap(m.magnitude!)).area - e.obscuration));
    }
    console.log(`${n} eclipses of the Moon: at most ${minutes.toFixed(1)} min off, covered share ${depth.toFixed(3)}`);
    expect(n).toBe(mine.length);
    expect(minutes).toBeLessThan(3);
    expect(depth).toBeLessThan(0.04);
  });

  it('are seen where the Moon is up', () => {
    const e = near('2028-12-31T16:52:00Z'); // total, New Year's Eve
    expect(e.eclipse).toBe('total');
    expect(lunarEclipseAt(system, { lat: 50.11, lon: 8.68, height: 110 }, e.days)!.alt).toBeGreaterThan(3);
    expect(lunarEclipseAt(system, { lat: 40.7, lon: -74, height: 0 }, e.days)).toBeNull(); // New York: day
  });
});

const MOON = 1737.4;
const umbraOf = (_: number) => 4650;
const gap = (magnitude: number) => umbraOf(magnitude) + MOON - magnitude * 2 * MOON;
