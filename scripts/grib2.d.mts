// Types for grib2.mjs, for the tests.
export interface Field {
  ni: number;
  nj: number;
  lat1: number;
  lon1: number;
  dLat: number;
  dLon: number;
  values: Float32Array;
}
export function decode(buf: Uint8Array | ArrayBuffer): Field;
