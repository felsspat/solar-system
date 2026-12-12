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
const EARTH = [
  [25544, 'ISS', 'station', 'International Space Station', -1.8, 'ISS'],
  [48274, 'CSS', 'station', 'Tiangong space station', null, 'Tiangong'],
  [20580, 'HST', 'telescope', 'Hubble Space Telescope', null, 'Hubble'],
  [25867, 'CXO', 'telescope', 'Chandra X-ray Observatory', null, 'Chandra'],
  [25989, 'XMM', 'telescope', 'XMM-Newton', null, 'XMM-Newton'],
  [33053, 'FGRST', 'telescope', 'Fermi Gamma-ray Space Telescope', null, 'Fermi'],
  [38358, 'NUSTAR', 'telescope', 'NuSTAR', null, 'NuSTAR'],
  [49954, 'IXPE', 'telescope', 'Imaging X-ray Polarimetry Explorer', null, 'IXPE'],
  [57800, 'XRISM', 'telescope', 'XRISM', null, 'XRISM'],
  [25994, 'TERRA', 'earth', 'Terra (satellite)', null, 'Terra'],
  [27424, 'AQUA', 'earth', 'Aqua (satellite)', null, 'Aqua'],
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
    let start = FROM, stop = TO, text = '';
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
