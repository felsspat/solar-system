import { describe, expect, it } from 'vitest';
import { decode } from '../scripts/grib2.mjs';
import { Wind } from '../src/astro/wind';

/** Bits one after the other, as GRIB2 packs them. */
class Writer {
  bytes: number[] = [];
  private bit = 0;
  put(v: number, n: number) {
    for (let k = n - 1; k >= 0; k--) {
      if (this.bit % 8 === 0) this.bytes.push(0);
      if (Math.floor(v / 2 ** k) % 2) this.bytes[this.bytes.length - 1] |= 0x80 >> this.bit % 8;
      this.bit++;
    }
  }
  align() {
    this.bit = Math.ceil(this.bit / 8) * 8;
  }
}

function section(n: number, length: number, fill: (v: DataView) => void): number[] {
  const v = new DataView(new ArrayBuffer(length));
  v.setUint32(0, length);
  v.setUint8(4, n);
  fill(v);
  return [...new Uint8Array(v.buffer)];
}

/** A grid of 3 × 2 points packed as GFS does (template 5.3, second differences in two groups), by hand. */
function message(): Uint8Array {
  // Values 10, 12, 15, 19, 18, 20: second differences 1, 1, −5, 3; the smallest (−5) is taken away.
  const w = new Writer();
  w.put(10, 16);
  w.put(12, 16);
  w.put(0x8005, 16); // −5, sign in the highest bit
  w.put(0, 4); // references of the two groups
  w.put(0, 4);
  w.align();
  w.put(3, 3); // widths
  w.put(4, 3);
  w.align();
  w.put(0, 1); // lengths: 3 + 0
  w.put(0, 1);
  w.align();
  for (const x of [0, 0, 6]) w.put(x, 3);
  for (const x of [6, 0, 8]) w.put(x, 4);
  const micro = (deg: number) => (deg < 0 ? 0x80000000 + Math.round(-deg * 1e6) : Math.round(deg * 1e6));
  const body = [
    ...section(1, 21, () => {}),
    ...section(3, 72, v => {
      v.setUint32(30, 3);
      v.setUint32(34, 2);
      v.setUint32(46, micro(10));
      v.setUint32(50, micro(0));
      v.setUint32(55, micro(9.5));
      v.setUint32(59, micro(1));
      v.setUint32(63, micro(0.5));
      v.setUint32(67, micro(0.5));
    }),
    ...section(4, 34, () => {}),
    ...section(5, 49, v => {
      v.setUint32(5, 6);
      v.setUint16(9, 3);
      v.setFloat32(11, 100);
      v.setUint16(17, 1); // decimal scale: tenths
      v.setUint8(19, 4);
      v.setUint32(31, 2);
      v.setUint8(36, 3);
      v.setUint32(37, 3);
      v.setUint8(41, 1);
      v.setUint32(42, 3);
      v.setUint8(46, 1);
      v.setUint8(47, 2);
      v.setUint8(48, 2);
    }),
    ...section(6, 6, v => v.setUint8(5, 255)),
    ...section(7, 5 + w.bytes.length, () => {}).slice(0, 5), ...w.bytes,
    ...[55, 55, 55, 55],
  ];
  return new Uint8Array([71, 82, 73, 66, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 16 + body.length, ...body]);
}

describe('GRIB2 reader (scripts/grib2.mjs)', () => {
  it('unpacks complex packing with second differences', () => {
    const f = decode(message());
    expect([f.ni, f.nj, f.lat1, f.lon1, f.dLat, f.dLon]).toEqual([3, 2, 10, 0, -0.5, 0.5]);
    expect([...f.values].map(x => +x.toFixed(4))).toEqual([11, 11.2, 11.5, 11.9, 11.8, 12]);
  });
});

describe('wind', () => {
  // 720 × 361: eastwards 10 m/s everywhere, northwards growing with the longitude.
  const n = 720 * 361, bytes = new Int8Array(2 * n);
  for (let k = 0; k < n; k++) {
    bytes[k] = 20;
    bytes[n + k] = (k % 720) % 2 ? 4 : 0;
  }
  const wind = new Wind({ time: '2026-12-15T15:00:00Z', run: '2026-12-15T06:00:00Z', width: 720, height: 361, step: 0.5,
    grid: Buffer.from(bytes.buffer).toString('base64'), day: { file: 'wind-day.gz', times: ['2026-12-14T12:00:00Z', '2026-12-14T15:00:00Z', '2026-12-14T18:00:00Z'] } });

  it('reads signed bytes and steps', () => {
    expect(wind.at(48, 11)).toEqual([10, 0]);
    expect(wind.at(48, 11.5)).toEqual([10, 2]);
  });
  it('mixes between the points and across 0°', () => {
    expect(wind.at(-30, 11.25)[1]).toBeCloseTo(1, 6);
    expect(wind.at(10, 359.75)[1]).toBeCloseTo(1, 6);
    expect(wind.at(10, -0.25)[1]).toBeCloseTo(1, 6);
    expect(wind.at(90, 0)).toEqual([10, 0]);
    expect(wind.at(-90, 0.5)).toEqual([10, 2]);
  });
  it('holds six hours either side of its time', () => {
    expect(wind.covers(wind.time + 5.9 / 24)).toBe(true);
    expect(wind.covers(wind.time - 6.1 / 24)).toBe(false);
  });
  it('blends the day before between its times', () => {
    // Northwards 0, 6 and 3 m/s at the three times, eastwards nothing.
    const grids = new Int8Array(3 * 2 * n);
    [0, 12, 6].forEach((x, k) => grids.fill(x, (2 * k + 1) * n, (2 * k + 2) * n));
    const day = wind.dayFrom(grids), [t0, t1, t2] = day.times;
    expect(day.covers(t0 - 0.01)).toBe(false);
    expect(day.covers(t2)).toBe(true);
    day.set(t0);
    expect(day.at(50, 7)).toEqual([0, 0]);
    day.set((t0 + t1) / 2);
    expect(day.at(50, 7)[1]).toBeCloseTo(3, 6);
    day.set(t1 + (t2 - t1) / 3);
    expect(day.at(-20, 300)[1]).toBeCloseTo(5, 6);
    day.set(t2);
    expect(day.at(0, 0)[1]).toBeCloseTo(3, 6);
    expect(() => wind.dayFrom(new Int8Array(10))).toThrow();
  });
});
