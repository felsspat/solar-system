// Reads one GRIB2 message of NOAA's GFS: a field on a latitude/longitude grid (template 3.0), packed simply (5.0) or with complex
// packing and spatial differencing (5.3, what GFS uses). Enough for scripts/build-wind.mjs, not a general reader.
// After WMO's manual on codes (FM 92 GRIB edition 2) and NOAA's g2clib (comunpack.c).

/** Signed numbers in GRIB2 keep the sign in the highest bit. */
const signed = (v, bits) => (v >= 2 ** (bits - 1) ? -(v - 2 ** (bits - 1)) : v);

class Bits {
  constructor(bytes, at) {
    this.b = bytes;
    this.at = at * 8;
  }
  read(n) {
    let v = 0;
    for (let k = 0; k < n; k++, this.at++) v = v * 2 + ((this.b[this.at >> 3] >> (7 - (this.at & 7))) & 1);
    return v;
  }
  /** To the next whole byte. */
  align() {
    this.at = Math.ceil(this.at / 8) * 8;
  }
}

/** → { ni, nj, lat1, lon1, dLat, dLon, values } with values row after row as the grid lies (GFS: from the north, eastwards). */
export function decode(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'GRIB' || b[7] !== 2) throw new Error('not GRIB2');
  let grid = null, pack = null, data = null;
  for (let o = 16; o < b.length - 4;) {
    if (String.fromCharCode(...b.subarray(o, o + 4)) === '7777') break;
    const len = v.getUint32(o), n = b[o + 4];
    if (n === 3) {
      if (v.getUint16(o + 12) !== 0) throw new Error(`grid template 3.${v.getUint16(o + 12)}`);
      const micro = x => signed(x, 32) / 1e6;
      grid = { ni: v.getUint32(o + 30), nj: v.getUint32(o + 34), lat1: micro(v.getUint32(o + 46)), lon1: micro(v.getUint32(o + 50)),
        lat2: micro(v.getUint32(o + 55)), lon2: micro(v.getUint32(o + 59)), di: micro(v.getUint32(o + 63)), dj: micro(v.getUint32(o + 67)), scan: b[o + 71] };
    } else if (n === 5) {
      pack = { points: v.getUint32(o + 5), template: v.getUint16(o + 9), R: v.getFloat32(o + 11), E: signed(v.getUint16(o + 15), 16), D: signed(v.getUint16(o + 17), 16),
        bits: b[o + 19], at: o };
    } else if (n === 6) {
      if (b[o + 5] !== 255) throw new Error('bitmap not supported');
    } else if (n === 7) data = o + 5;
    o += len;
  }
  if (!grid || !pack || data == null) throw new Error('section missing');
  if (grid.scan & 0b11100000 & ~0b01000000) throw new Error(`scanning mode ${grid.scan}`);
  const ints = pack.template === 0 ? simple(b, data, pack) : pack.template === 3 ? complex(b, data, pack, v) : null;
  if (!ints) throw new Error(`packing 5.${pack.template}`);
  const scale = 2 ** pack.E, dec = 10 ** -pack.D, values = new Float32Array(pack.points);
  for (let k = 0; k < values.length; k++) values[k] = (pack.R + ints[k] * scale) * dec;
  if (values.length !== grid.ni * grid.nj) throw new Error('grid and data differ');
  return { ni: grid.ni, nj: grid.nj, lat1: grid.lat1, lon1: grid.lon1, dLat: grid.scan & 0b01000000 ? grid.dj : -grid.dj, dLon: grid.di, values };
}

function simple(b, data, pack) {
  const out = new Float64Array(pack.points);
  if (pack.bits === 0) return out;
  const r = new Bits(b, data);
  for (let k = 0; k < out.length; k++) out[k] = r.read(pack.bits);
  return out;
}

function complex(b, data, pack, v) {
  const o = pack.at;
  if (b[o + 22] !== 0) throw new Error('missing values not supported');
  const groups = v.getUint32(o + 31), refWidth = b[o + 35], widthBits = b[o + 36], refLength = v.getUint32(o + 37), lengthStep = b[o + 41],
    lastLength = v.getUint32(o + 42), lengthBits = b[o + 46], order = b[o + 47], extra = b[o + 48];
  const r = new Bits(b, data);
  // Spatial differencing: the first one or two values and the smallest difference come first.
  const head = [];
  if (order === 1 || order === 2) {
    for (let k = 0; k < order + 1; k++) {
      const sign = r.read(1), x = r.read(extra * 8 - 1);
      head.push(sign ? -x : x);
    }
  } else if (order !== 0) throw new Error(`spatial differencing of order ${order}`);
  const refs = new Float64Array(groups), widths = new Uint8Array(groups), lengths = new Uint32Array(groups);
  for (let g = 0; g < groups; g++) refs[g] = r.read(pack.bits);
  r.align();
  for (let g = 0; g < groups; g++) widths[g] = r.read(widthBits) + refWidth;
  r.align();
  for (let g = 0; g < groups; g++) lengths[g] = r.read(lengthBits) * lengthStep + refLength;
  lengths[groups - 1] = lastLength;
  r.align();
  const out = new Float64Array(pack.points);
  let n = 0;
  for (let g = 0; g < groups; g++) {
    for (let k = 0; k < lengths[g]; k++) out[n++] = refs[g] + (widths[g] ? r.read(widths[g]) : 0);
  }
  if (n !== pack.points) throw new Error(`${n} values, ${pack.points} expected`);
  if (order === 1) {
    out[0] = head[0];
    for (let k = 1; k < n; k++) out[k] += head[1] + out[k - 1];
  } else if (order === 2) {
    out[0] = head[0];
    out[1] = head[1];
    for (let k = 2; k < n; k++) out[k] += head[2] + 2 * out[k - 1] - out[k - 2];
  }
  return out;
}
