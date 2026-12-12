import { createHash } from 'node:crypto';
// Shared helpers of the data scripts: cached downloads and Wikipedia lookups.
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const CACHE = path.join(ROOT, '.cache');
export const FRESH = process.argv.includes('--fresh');
const UA = 'solar-system-viewer-data-build/0.1 (one-time build script, run by hand)';

fs.mkdirSync(CACHE, { recursive: true });

/** Downloads once into .cache/<name>; later runs read the file (unless --fresh). */
export async function get(url, name) {
  const file = path.join(CACHE, name);
  if (!FRESH && fs.existsSync(file)) return fs.readFileSync(file, 'utf8');
  console.log('fetching', url.length > 110 ? url.slice(0, 110) + '…' : url);
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status !== 429 || attempt >= 5) break;
    const wait = Math.max(+(res.headers.get('retry-after') ?? 0), 10 * (attempt + 1));
    console.log(`  too many requests, waiting ${wait} s`);
    await new Promise(r => setTimeout(r, wait * 1000));
  }
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const text = await res.text();
  fs.writeFileSync(file, text);
  await new Promise(r => setTimeout(r, 1500)); // be gentle
  return text;
}

export const round = (v, d = 9) => (v == null || !Number.isFinite(v) ? null : +v.toPrecision(d));
export const num = s => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(v) ? v : null; };
export const slug = s => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

/** One request for up to 50 English titles → Map(title → {en, fragment, de, item}); misses, disambiguations left out. */
export async function wikiQuery(titles) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageprops|langlinks',
    ppprop: 'disambiguation|wikibase_item', lllang: 'de', lllimit: 'max', titles: titles.join('|'),
  });
  // Hash of the whole list: a prefix alone would hand back the answer to another list that starts the same.
  const key = 'wp_' + createHash('sha1').update(titles.join('|')).digest('hex').slice(0, 16) + '.json';
  const j = JSON.parse(await get('https://en.wikipedia.org/w/api.php?' + params, key));
  const resolve = new Map(titles.map(t => [t, { title: t, fragment: null }]));
  for (const n of j.query?.normalized ?? []) for (const [t, r] of resolve) if (r.title === n.from) resolve.set(t, { title: n.to, fragment: null });
  for (const [from, r] of resolve) {
    const red = (j.query?.redirects ?? []).find(x => x.from === r.title);
    if (red) resolve.set(from, { title: red.to, fragment: red.tofragment ?? null });
  }
  const pages = new Map((j.query?.pages ?? []).map(p => [p.title, p]));
  const result = new Map();
  for (const [t, r] of resolve) {
    const p = pages.get(r.title);
    if (!p || p.missing || p.invalid || p.pageprops?.disambiguation !== undefined) continue;
    result.set(t, { en: r.title, fragment: r.fragment, de: p.langlinks?.[0]?.title ?? null, item: p.pageprops?.wikibase_item ?? null });
  }
  return result;
}

/**
 * Finds articles for many things. guesses(x) lists title guesses, best first; round r asks only for the r-th guess
 * of the things still without an article, so there are few requests. Returns Map(x → hit).
 */
export async function findArticles(things, guesses, rounds = 4) {
  const hits = new Map();
  for (let r = 0; r < rounds; r++) {
    const ask = [...new Set(things.filter(x => !hits.has(x)).map(x => guesses(x)[r]).filter(Boolean))];
    const found = new Map();
    for (let k = 0; k < ask.length; k += 50) for (const [t, v] of await wikiQuery(ask.slice(k, k + 50))) found.set(t, v);
    for (const x of things) if (!hits.has(x) && found.get(guesses(x)[r])) hits.set(x, found.get(guesses(x)[r]));
  }
  return hits;
}

/** {en, de} link object for a hit; a redirect to a section keeps its anchor. */
export const wikiLink = hit => {
  const w = { en: hit.en + (hit.fragment ? '#' + hit.fragment : '') };
  if (hit.de) w.de = hit.de;
  return w;
};

/** Writes JSON with one array element per line (readable diffs, still compact). */
export function writeJson(file, data, key) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let s = JSON.stringify(data);
  if (key) s = s.replaceAll(`{"${key}"`, `\n{"${key}"`);
  fs.writeFileSync(file, s + '\n');
}

/** Minimal CSV reader (quoted fields without embedded quotes), rows as objects keyed by the header. */
export function csv(text) {
  const lines = text.trim().split('\n');
  const split = line => {
    const out = []; let cur = ''; let q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur.replace(/\r$/, ''));
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map(l => Object.fromEntries(split(l).map((v, k) => [head[k], v])));
}

const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api?';
/** JPL Horizons request: state vectors (positions, km) or osculating elements (`type` ELEMENTS), ecliptic J2000. */
export function horizonsUrl(id, center, start, stop, step, type = 'VECTORS', table = 1) {
  const q = new URLSearchParams({
    format: 'text', COMMAND: `'${id}'`, EPHEM_TYPE: type, CENTER: `'${center}'`, START_TIME: `'${start}'`,
    STOP_TIME: `'${stop}'`, STEP_SIZE: `'${step}'`, REF_PLANE: 'ECLIPTIC', REF_SYSTEM: 'ICRF', VEC_TABLE: String(table),
    CSV_FORMAT: 'YES', OUT_UNITS: 'KM-S', OBJ_DATA: 'NO', MAKE_EPHEM: 'YES',
  });
  return HORIZONS + q;
}
/** Table rows of a Horizons answer (first column: Julian date TDB); null when it has none. */
export function horizonsRows(text) {
  const body = text.split('$$SOE')[1]?.split('$$EOE')[0];
  return body ? body.trim().split('\n').map(l => l.split(',').map(s => s.trim())) : null;
}
