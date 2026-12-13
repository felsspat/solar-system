// The cloud cover of "Tonight in the sky": the right cell, over the date line too, nothing far north or from an old picture.
import { describe, expect, it } from 'vitest';
import { cloudAt, coverAt, type CoverFile } from '../src/astro/cover';
import { daysFromDate } from '../src/astro/time';

const to = 58, n = 2;
const file = (digit: (lat: number, lon: number) => string): CoverFile => ({ time: '2026-12-13T15:00:00.000Z', to, perDegree: n,
  rows: Array.from({ length: 2 * to * n }, (_, r) => Array.from({ length: 360 * n }, (_, c) => digit(to - (r + 0.5) / n, (c + 0.5) / n - 180)).join('')) });
const now = daysFromDate(Date.parse('2026-12-13T17:00:00Z'));

describe('cloud cover over a place', () => {
  it('finds the place', () => {
    const germany = file((lat, lon) => (lat > 47 && lat < 55 && lon > 6 && lon < 15 ? '9' : '0'));
    expect(coverAt(germany, 50.1, 8.7, now)?.cover).toBe('cloudy');
    expect(coverAt(germany, -50.1, 8.7, now)?.cover).toBe('clear');
    expect(coverAt(germany, 50.1, -8.7, now)?.cover).toBe('clear');
    expect(coverAt(germany, 40.4, -3.7, now)?.cover).toBe('clear');
    expect(cloudAt(germany, 47, 10)).toBeCloseTo(0.5, 1); // on the edge
    expect(coverAt(germany, 47, 10, now)?.cover).toBe('some');
  });

  it('goes on across the date line', () => {
    const f = file((_, lon) => (Math.abs(lon) > 179 ? '9' : '0'));
    for (const lon of [180, -180, 179.9, -179.9]) expect(cloudAt(f, 0, lon)).toBeCloseTo(0.95, 6);
  });

  it('says nothing where the satellites see badly, without data, or from an old picture', () => {
    const f = file(() => '9');
    expect(coverAt(f, 60.2, 24.9, now)).toBeNull();
    expect(coverAt(file(() => '-'), 50, 8, now)).toBeNull();
    expect(coverAt(f, 50, 8, now + 1)).toBeNull();
    expect(coverAt(f, 57.99, 8, now)?.cover).toBe('cloudy');
  });
});
