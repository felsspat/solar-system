// Smaller files for the page: what scripts/ write (and Git keeps, easy to read and to check) is packed at every build
// (vite.config.ts) and unpacked here. Without loss. Positions along a smooth path: only how much each differs from what its
// neighbours let expect (differences of differences …), small numbers that gzip well. Tables: column after column.
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** x, y, z, x, y, z … (whole numbers) → [order, first values and differences of x, of y, of z]. */
export function packPath(xyz: number[]): number[] {
  let best: number[] | null = null, size = Infinity;
  for (let order = 1; order <= 6; order++) {
    const out = [order];
    for (let c = 0; c < 3; c++) {
      let row = xyz.filter((_, k) => k % 3 === c);
      const heads: number[] = [];
      for (let n = 0; n < order && row.length; n++) {
        heads.push(row[0]);
        row = row.slice(1).map((v, k) => v - row[k]);
      }
      for (const v of heads) out.push(v);
      for (const v of row) out.push(v);
    }
    const s = JSON.stringify(out).length;
    if (s < size) [best, size] = [out, s];
  }
  return best!;
}

export function unpackPath(packed: number[]): number[] {
  const order = packed[0], n = (packed.length - 1) / 3, out = new Array<number>(n * 3);
  for (let c = 0; c < 3; c++) {
    const row = packed.slice(1 + c * n, 1 + (c + 1) * n);
    // The innermost differences first: each running sum, started by its first value, gives the next ones outwards.
    for (let level = Math.min(order, n) - 1; level >= 0; level--) for (let k = level + 1; k < n; k++) row[k] += row[k - 1];
    for (let k = 0; k < n; k++) out[3 * k + c] = row[k];
  }
  return out;
}

const whole = (v: Json): v is number[] => Array.isArray(v) && v.length >= 12 && v.every(x => Number.isInteger(x));

/** spacecraft.json: every `xyz` becomes `pxyz`. */
export function packCraft(v: Json): Json {
  if (Array.isArray(v)) return v.map(packCraft);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => (k === 'xyz' && whole(x) ? ['pxyz', packPath(x)] : [k, packCraft(x)])));
}
export function unpackCraft(v: Json): Json {
  if (Array.isArray(v)) return typeof v[0] === 'number' ? v : v.map(unpackCraft);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => (k === 'pxyz' ? ['xyz', unpackPath(x as number[])] : [k, unpackCraft(x)])));
}

type Row = { [k: string]: Json };
/** Rows with the same few fields → one list per field; null: the row does not have it. */
function columns(rows: Row[]): { n: number; of: { [k: string]: Json[] } } {
  const keys = [...new Set(rows.flatMap(r => Object.keys(r)))];
  return { n: rows.length, of: Object.fromEntries(keys.map(k => [k, rows.map(r => r[k] ?? null)])) };
}
function rows({ n, of }: ReturnType<typeof columns>): Row[] {
  const out: Row[] = Array.from({ length: n }, () => ({}));
  for (const [k, list] of Object.entries(of)) list.forEach((v, i) => { if (v !== null) out[i][k] = v; });
  return out;
}

/** stars.json: stars and planets as columns; with each star the number of its planets. */
export function packStars(file: Json): Json {
  const { stars, ...rest } = file as { stars: Row[] };
  return { ...rest, packed: { stars: columns(stars.map(s => ({ ...s, ...(s.planets ? { planets: (s.planets as Json[]).length } : {}) }))),
    planets: columns(stars.flatMap(s => (s.planets ?? []) as Row[])) } } as unknown as Json;
}
export function unpackStars(file: Json): Json {
  const { packed, ...rest } = file as { packed?: { stars: ReturnType<typeof columns>; planets: ReturnType<typeof columns> } };
  if (!packed) return file;
  const planets = rows(packed.planets);
  let k = 0;
  return { ...rest, stars: rows(packed.stars).map(s => (s.planets == null ? s : { ...s, planets: planets.slice(k, (k += s.planets as number)) })) } as Json;
}
