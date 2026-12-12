// Spacecraft: satellites around the Earth (mean elements for SGP4 from CelesTrak, one download per satellite) and
// probes and telescopes far out (positions sampled once from JPL Horizons). → public/data/spacecraft.json
//   node scripts/build-satellites.mjs [--fresh]       (--fresh: new elements; Earth orbits go stale within weeks)
// CelesTrak asks for one download per update (every 2 hours) and no more: this script, not the page, fetches.
// Runs every week on GitHub (.github/workflows/refresh-data.yml). What cannot be fetched keeps its old data; the file is
// written all the same, and the exit code is 2, so the run shows up as failed.
import fs from 'node:fs';
import path from 'node:path';
import { csv, findArticles, get, horizonsRows, horizonsUrl, ROOT, wikiLink, writeJson } from './lib.mjs';

// NORAD catalogue number, expected name start (checked), kind, Wikipedia title, display name last; standard magnitude (at 1000 km, half
// lit). Only the ISS has one: −1.8 is the value observers commonly use; the others are left without (unknown).
// Swift and TESS: CelesTrak has no current elements for them (404, December 2026), so they are left out.
// Brightness (magnitude at 1000 km, half lit): Mike McCants' quicksat.mag (given fully lit, so + 1.4); Tiangong from its
// brightest, −2.2 mag overhead (Wikipedia). null: not known.
const EARTH = [
  [25544, 'ISS', 'station', 'International Space Station', -1.8, 'ISS'],
  [48274, 'CSS', 'station', 'Tiangong space station', -0.2, 'Tiangong'],
  [20580, 'HST', 'telescope', 'Hubble Space Telescope', 2.9, 'Hubble'],
  [25867, 'CXO', 'telescope', 'Chandra X-ray Observatory', 3.9, 'Chandra'],
  [25989, 'XMM', 'telescope', 'XMM-Newton', 4.9, 'XMM-Newton'],
  [33053, 'FGRST', 'telescope', 'Fermi Gamma-ray Space Telescope', 5.9, 'Fermi'],
  [38358, 'NUSTAR', 'telescope', 'NuSTAR', null, 'NuSTAR'],
  [49954, 'IXPE', 'telescope', 'Imaging X-ray Polarimetry Explorer', null, 'IXPE'],
  [57800, 'XRISM', 'telescope', 'XRISM', null, 'XRISM'],
  [25994, 'TERRA', 'earth', 'Terra (satellite)', 3.4, 'Terra'],
  [27424, 'AQUA', 'earth', 'Aqua (satellite)', 5.4, 'Aqua'],
  [39084, 'LANDSAT 8', 'earth', 'Landsat 8', null, 'Landsat 8'],
  [49260, 'LANDSAT 9', 'earth', 'Landsat 9', null, 'Landsat 9'],
  [40697, 'SENTINEL-2A', 'earth', 'Sentinel-2', null, 'Sentinel-2A'],
  [39634, 'SENTINEL-1A', 'earth', 'Sentinel-1', null, 'Sentinel-1A'],
  [43013, 'NOAA 20', 'weather', 'NOAA-20', null, 'NOAA-20'],
  [51850, 'GOES 18', 'weather', 'GOES-18', null, 'GOES-18'],
  [60133, 'GOES 19', 'weather', 'GOES-19', null, 'GOES-19'],
  [54743, 'METEOSAT-12', 'weather', 'MTG-I1', null, 'Meteosat-12'],
];

// Horizons id, name, kind, Wikipedia title, centre (Sun, or the Earth for those that circle near it). Optional: the small
// body it stays at (our id, Horizons centre, from when): there it gets a second, fine path relative to that body, because
// 2-day steps around the Sun cannot show a flight a few dozen km from an asteroid.
const DEEP = [
  ['-31', 'Voyager 1', 'probe', 'Voyager 1', 'sun'],
  ['-32', 'Voyager 2', 'probe', 'Voyager 2', 'sun'],
  ['-98', 'New Horizons', 'probe', 'New Horizons', 'sun'],
  ['-96', 'Parker Solar Probe', 'probe', 'Parker Solar Probe', 'sun'],
  ['-144', 'Solar Orbiter', 'probe', 'Solar Orbiter', 'sun'],
  ['-121', 'BepiColombo', 'probe', 'BepiColombo', 'sun'],
  ['-28', 'Juice', 'probe', 'Jupiter Icy Moons Explorer', 'sun'],
  ['-159', 'Europa Clipper', 'probe', 'Europa Clipper', 'sun'],
  ['-49', 'Lucy', 'probe', 'Lucy (spacecraft)', 'sun'],
  ['-255', 'Psyche', 'probe', 'Psyche (spacecraft)', 'sun'],
  ['-91', 'Hera', 'probe', 'Hera (space mission)', 'sun', { body: 'didymos', center: '500@920065803', from: '2026-10-16', step: '2 h' }],
  ['-170', 'James Webb Space Telescope', 'telescope', 'James Webb Space Telescope', 'earth'],
  ['-680', 'Euclid', 'telescope', 'Euclid (spacecraft)', 'earth'],
  ['-211', 'Nancy Grace Roman Space Telescope', 'telescope', 'Nancy Grace Roman Space Telescope', 'earth'],
  // At Sun–Earth L1, before the Earth: watching the Sun and the solar wind.
  ['-21', 'SOHO', 'probe', 'Solar and Heliospheric Observatory', 'earth'],
  ['-92', 'ACE', 'probe', 'Advanced Composition Explorer', 'earth'],
  ['-8', 'Wind', 'probe', 'Wind (spacecraft)', 'earth'],
  ['-78', 'DSCOVR', 'probe', 'Deep Space Climate Observatory', 'earth'],
  ['-156', 'Aditya-L1', 'probe', 'Aditya-L1', 'earth'],
  ['-43', 'IMAP', 'probe', 'Interstellar Mapping and Acceleration Probe', 'earth'],
  ['-231', 'SWFO-L1', 'probe', 'Space Weather Follow On-Lagrange 1', 'earth'],
];
const FROM = '2020-01-01', TO = '2036-01-01';
// Those whose whole way is shown, from before the launch on (Horizons then names the day its data start).
const SINCE = { '-31': '1977-08-01', '-32': '1977-08-01', '-98': '2006-01-01', '-96': '2018-08-01', '-121': '2018-10-01' };

// Planets the probes fly past or arrive at; asteroids (name, number, month or day of the encounter) by hand, all checked against Horizons.
// `stay`: farther away than this (km) it is not in orbit there. `since`, `step`: what we need of the planet's own path.
const PLANETS = {
  mercury: { code: 199, since: '2018-08-01', step: 2, stay: 3e6 }, venus: { code: 299, since: '2018-08-01', step: 2, stay: 3e6 },
  earth: { code: 399, since: '2018-08-01', step: 2, stay: 3e6 }, mars: { code: 499, since: '2018-08-01', step: 2, stay: 3e6 },
  jupiter: { code: 599, since: '1977-08-01', step: 5, stay: 3.7e7 }, saturn: { code: 699, since: '1977-08-01', step: 5, stay: 3.7e7 },
  uranus: { code: 799, since: '1977-08-01', step: 5, stay: 3.7e7 }, neptune: { code: 899, since: '1977-08-01', step: 5, stay: 3.7e7 },
  pluto: { code: 999, since: '2006-01-01', step: 5, stay: 1e6 },
};
const ASTEROIDS = {
  // Arrokoth: Horizons' orbit of it is too rough (5500 km, half an hour late): time and distance as NASA published them.
  '-98': [['Arrokoth', 486958, '2019-01-01', { jd: 2458484.73125, km: 3538 }]],
  '-49': [['Dinkinesh', 152830, '2023-11'], ['Donaldjohanson', 52246, '2025-04'], ['Eurybates', 3548, '2027-08'], ['Polymele', 15094, '2027-09'],
    ['Leucus', 11351, '2028-04'], ['Orus', 21900, '2028-11'], ['Patroclus', 617, '2033-03-03']],
};

const file = path.join(ROOT, 'public/data/spacecraft.json');
const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { fetched: null, earth: [], deep: [] };
const old = new Map([...before.earth, ...before.deep].map(x => [x.id, x]));
const kept = [];
/** Keeps the data of the last run for something that could not be fetched now. */
function keepOld(list, id, name, why) {
  console.warn(`${old.has(id) ? 'keeping the old data of' : 'no data for'} ${name}: ${why}`);
  kept.push(name);
  if (old.has(id)) list.push(old.get(id));
}

// ---------- around the Earth ----------
const earth = [];
let errors = 0;
for (const [catnr, expect, kind, wiki, stdMag, name] of EARTH) {
  const id = `sat-${catnr}`;
  // CelesTrak blocks addresses after many errors: after two in a row ask for nothing more.
  if (errors >= 2) {
    keepOld(earth, id, name, 'not asked after errors');
    continue;
  }
  let text;
  try {
    text = await get(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${catnr}&FORMAT=csv`, `gp_${catnr}.csv`);
    errors = 0;
  } catch (e) {
    // 404: no current elements (e.g. re-entered), so it is left out. Anything else: CelesTrak is not reachable.
    if (e.message.startsWith('404')) console.warn(`skip ${name}: ${e.message}`);
    else {
      errors++;
      keepOld(earth, id, name, e.message);
    }
    continue;
  }
  const [row] = csv(text);
  if (!row || !row.OBJECT_NAME?.startsWith(expect)) {
    keepOld(earth, id, name, `expected ${expect}, got ${row?.OBJECT_NAME ?? text.slice(0, 80)}`);
    continue;
  }
  const num = k => +row[k];
  earth.push({
    id, name, kind, norad: catnr, wikiTitle: wiki, stdMag,
    // OMM mean elements as CelesTrak gives them (TEME, for SGP4).
    omm: {
      OBJECT_NAME: row.OBJECT_NAME, OBJECT_ID: row.OBJECT_ID, EPOCH: row.EPOCH, MEAN_MOTION: num('MEAN_MOTION'),
      ECCENTRICITY: num('ECCENTRICITY'), INCLINATION: num('INCLINATION'), RA_OF_ASC_NODE: num('RA_OF_ASC_NODE'),
      ARG_OF_PERICENTER: num('ARG_OF_PERICENTER'), MEAN_ANOMALY: num('MEAN_ANOMALY'), EPHEMERIS_TYPE: num('EPHEMERIS_TYPE'),
      CLASSIFICATION_TYPE: row.CLASSIFICATION_TYPE, NORAD_CAT_ID: num('NORAD_CAT_ID'), ELEMENT_SET_NO: num('ELEMENT_SET_NO'),
      REV_AT_EPOCH: num('REV_AT_EPOCH'), BSTAR: num('BSTAR'), MEAN_MOTION_DOT: num('MEAN_MOTION_DOT'), MEAN_MOTION_DDOT: num('MEAN_MOTION_DDOT'),
    },
  });
}

// ---------- far out: positions every 2 days (6 hours for Parker, which passes the Sun in days) ----------
const deep = [];
for (const [id, name, kind, wiki, centre, at] of DEEP) {
  const center = centre === 'sun' ? '500@10' : '500@399';
  try {
    deep.push(await probe());
  } catch (e) {
    keepOld(deep, `sc${id}`, name, e.message);
  }
  async function probe() {
    const step = id === '-96' ? '6 h' : '2 d';
    let start = SINCE[id] ?? FROM, stop = TO, text = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      text = await get(horizonsUrl(id, center, start, stop, step), `hz_${id}_${start}_${stop}.txt`);
      // Out of the spacecraft's ephemeris: Horizons names the span it has; ask again within it.
      const before = text.match(/prior to A\.D\. (\d{4}-[A-Z]{3}-\d{2})/i), after = text.match(/after A\.D\. (\d{4}-[A-Z]{3}-\d{2})/i);
      if (!before && !after) break;
      const iso = s => new Date(s.replace(/-([A-Z]{3})-/i, ' $1 ') + ' UTC').toISOString().slice(0, 10);
      const next = d => new Date(Date.parse(d) + 2 * 86400000).toISOString().slice(0, 10);
      const prev = d => new Date(Date.parse(d) - 2 * 86400000).toISOString().slice(0, 10);
      if (before) start = next(iso(before[1]));
      if (after) stop = prev(iso(after[1]));
    }
    const rows = horizonsRows(text);
    if (!rows) throw new Error(text.slice(0, 300).replace(/\s+/g, ' '));
    const jd0 = +rows[0][0];
    const dt = rows.length > 1 ? +rows[1][0] - jd0 : 1;
    const xyz = rows.flatMap(r => [Math.round(+r[2]), Math.round(+r[3]), Math.round(+r[4])]);
    const out = { id: `sc${id}`, name, kind, horizons: id, wikiTitle: wiki, centre, jd0, step: +dt.toFixed(6), xyz };
    if (centre === 'sun') {
      const flybys = await findFlybys(out);
      if (flybys.length) out.flybys = flybys;
    }
    if (at) {
      const near = horizonsRows(await get(horizonsUrl(id, at.center, at.from, stop, at.step), `hz_${id}_near_${at.from}_${stop}.txt`));
      if (!near) throw new Error(`no path of ${name} near ${at.body}`);
      const days = +near[1][0] - +near[0][0];
      // To the metre: the distances are a few dozen km.
      out.near = { body: at.body, jd0: +near[0][0], step: +days.toFixed(9), xyz: near.flatMap(r => [2, 3, 4].map(k => +(+r[k]).toFixed(3))) };
    }
    return out;
  }
}

/**
 * Passes of a planet (and the arrival there), with the path relative to it every 5 minutes for half a day before and after:
 * the 2-day steps around the Sun are far too coarse for that. Passes long over keep the data of the last run.
 */
async function findFlybys(s) {
  const out = [];
  const pastOnes = (old.get(s.id)?.flybys ?? []).filter(f => f.jd < Date.now() / 86400000 + 2440587.5 - 60);
  const n = s.xyz.length / 3;
  for (const [body, { code, since, step, stay }] of Object.entries(PLANETS)) {
    const rows = horizonsRows(await get(horizonsUrl(code, '500@10', since, TO, `${step} d`), `hz_planet_${code}_${since}_${TO}.txt`)).map(r => r.slice(0, 5).map(Number));
    // Jupiter's pull reaches far: New Horizons swung around it 2.3 million km away.
    const near = step === 5 ? 3e6 : 1.5e6;
    const dist = Array.from({ length: n }, (_, k) => {
      const t = (s.jd0 + k * s.step - rows[0][0]) / step;
      if (t < 0) return Infinity;
      const i = Math.min(rows.length - 2, Math.max(0, Math.floor(t))), u = t - i;
      return Math.hypot(...[2, 3, 4].map((c, j) => rows[i][c] * (1 - u) + rows[i + 1][c] * u - s.xyz[3 * k + j]));
    });
    for (let k = 1; k < n - 1; k++) {
      if (dist[k] > near + 2e6 || dist[k] > dist[k - 1] || dist[k] >= dist[k + 1]) continue;
      // It stays from here on: the arrival.
      const arrival = dist.slice(k).every(d => d < stay);
      const jd = s.jd0 + k * s.step;
      const f = pastOnes.find(p => p.body === body && Math.abs(p.jd - jd) < 3) ?? await fine(s.horizons, body, `500@${code}`, jd, 1);
      if (f.km < near) out.push(arrival ? { ...f, arrival } : f);
      if (arrival) break;
    }
  }
  for (const [name, number, month, published] of ASTEROIDS[s.horizons] ?? []) {
    const exact = month.length > 7; // a day: look only close to it (the probe's data may end soon after)
    const start = Date.parse(exact ? month : month + '-15') / 86400000 + 2440587.5;
    const f = pastOnes.find(p => p.name === name) ?? await fine(`${number};`, null, `500@${s.horizons}`, start, exact ? 5 : 16) // seen from the probe: Horizons takes few asteroids as centre;
    const { xyz, jd0, step, body, ...event } = f;
    out.push({ name, ...event, ...published }); // not among our bodies: only the day and the distance
  }
  return out.sort((a, b) => a.jd - b.jd);
}

/** Path relative to a body around a day; `search`: how many days around it the closest point may be. */
async function fine(id, body, center, jd, search) {
  const iso = d => new Date((d - 2440587.5) * 86400000).toISOString().slice(0, 16).replace('T', ' ');
  const minutes = search > 2 ? 60 : 5;
  const text = await get(horizonsUrl(id, center, iso(jd - search - 1), iso(jd + search + 1), `${minutes} m`), `hz_${id.replace(';', '')}_by_${center.slice(4)}_${Math.round(jd)}_${minutes}.txt`);
  const rows = horizonsRows(text)?.map(r => r.slice(0, 5).map(Number));
  if (!rows) throw new Error(`no path of ${id} at ${center}: ` + text.slice(0, 300).replace(/\s+/g, ' '));
  const d = rows.map(r => Math.hypot(r[2], r[3], r[4]));
  const k = d.indexOf(Math.min(...d));
  if (k === 0 || k === rows.length - 1) throw new Error(`${id} is not closest to ${center} around ${iso(jd)}`);
  if (minutes === 60) return fine(id, body, center, rows[k][0], 0);
  const step = minutes / 1440, side = 144;
  // The closest point itself: minute by minute, and between the minutes a parabola through the squared distances.
  const m = horizonsRows(await get(horizonsUrl(id, center, iso(rows[k][0] - 0.005), iso(rows[k][0] + 0.006), '1 m'),
    `hz_${id.replace(';', '')}_by_${center.slice(4)}_${Math.round(jd)}_1.txt`)).map(r => r.slice(0, 5).map(Number));
  const d2 = m.map(r => r[2] ** 2 + r[3] ** 2 + r[4] ** 2);
  const c = Math.min(m.length - 2, Math.max(1, d2.indexOf(Math.min(...d2))));
  const u = (d2[c - 1] - d2[c + 1]) / (2 * (d2[c - 1] - 2 * d2[c] + d2[c + 1]));
  const best = [Math.sqrt(d2[c] - ((d2[c - 1] - d2[c + 1]) * u) / 4), m[c][0] + u / 1440];
  const part = rows.slice(Math.max(0, k - side), k + side + 1);
  return { body, jd: +best[1].toFixed(5), km: Math.round(best[0]), jd0: part[0][0], step, xyz: part.flatMap(r => [Math.round(r[2]), Math.round(r[3]), Math.round(r[4])]) };
}

// ---------- Wikipedia (only for what is new: articles rarely move) ----------
const all = [...earth, ...deep];
for (const x of all) x.wiki ??= old.get(x.id)?.wiki;
const ask = all.filter(x => !x.wiki);
const hits = ask.length ? await findArticles(ask, x => [x.wikiTitle], 1) : new Map();
for (const x of ask) {
  const hit = hits.get(x);
  if (hit) x.wiki = wikiLink(hit);
  else console.warn('no Wikipedia article for', x.name);
}
for (const x of all) delete x.wikiTitle;

// Day of the satellites' elements; unchanged when none could be fetched.
const fetched = earth.some(x => !kept.includes(x.name)) ? new Date().toISOString().slice(0, 10) : before.fetched;
writeJson(file, { fetched, earth, deep }, 'id');
console.log(`wrote ${earth.length} Earth satellites (elements of ${fetched}) and ${deep.length} probes/telescopes: ` +
  deep.map(d => `${d.name} ${(d.xyz.length / 3)} points`).join(', '));
if (kept.length) {
  console.warn(`old data kept or missing for ${kept.length}: ${kept.join(', ')}`);
  process.exitCode = 2;
}
