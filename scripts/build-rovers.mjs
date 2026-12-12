// Rovers (and the Ingenuity helicopter) on Mars → public/data/rovers.json
//   node scripts/build-rovers.mjs [--fresh]
// Curiosity and Perseverance: current place and driven path from NASA's mission maps (MMGIS; fetched once here, never
// by the page). Spirit and Opportunity: scripts/mer-paths.json (made once by build-mer-paths.py; Wikidata gives their landing
// places). The others that ended: their last place from Wikidata (CC0). Mission dates written by hand below.
import fs from 'node:fs';
import path from 'node:path';
import { findArticles, get, ROOT, wikiLink, writeJson } from './lib.mjs';

const MMGIS = 'https://mars.nasa.gov/mmgis-maps';
const SOL_S = 88775.244; // one Mars solar day in seconds

// id, name, kind, Wikipedia title, Commons category, landed, ended (null: still working), what the end was.
const ROVERS = [
  ['sojourner', 'Sojourner', 'rover', 'Sojourner (rover)', 'Mars Pathfinder rover', '1997-07-04', '1997-09-27'],
  ['spirit', 'Spirit', 'rover', 'Spirit (rover)', 'Spirit rover', '2004-01-04', '2010-03-22'],
  ['opportunity', 'Opportunity', 'rover', 'Opportunity (rover)', 'Opportunity rover', '2004-01-25', '2018-06-10'],
  ['curiosity', 'Curiosity', 'rover', 'Curiosity (rover)', 'Curiosity rover', '2012-08-06', null],
  ['perseverance', 'Perseverance', 'rover', 'Perseverance (rover)', 'Perseverance rover', '2021-02-18', null],
  ['zhurong', 'Zhurong', 'rover', 'Zhurong (rover)', 'Zhurong rover', '2021-05-14', '2022-05-20'],
  ['ingenuity', 'Ingenuity', 'helicopter', 'Ingenuity (helicopter)', 'Ingenuity helicopter', '2021-02-18', '2024-01-18'],
];
// Sol 0 (landing, UTC) of the rovers whose current place comes in sols.
const SOL0 = { curiosity: '2012-08-06T05:17:57Z', perseverance: '2021-02-18T20:55:00Z' };

const json = async (url, key) => JSON.parse(await get(url, key));

/** Points of GeoJSON lines in order, thinned to one every `step` metres (Mars: 59 160 m per degree). */
function thin(features, step = 30) {
  const out = [];
  let last = null;
  const push = ([lon, lat]) => {
    if (last && Math.hypot((lon - last[0]) * Math.cos(lat * Math.PI / 180), lat - last[1]) * 59160 < step) return;
    last = [lon, lat];
    out.push(+lon.toFixed(6), +lat.toFixed(6));
  };
  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const l of lines) for (const p of l) push(p);
  }
  return out;
}

const dateOfSol = (id, sol) => new Date(Date.parse(SOL0[id]) + sol * SOL_S * 1000).toISOString().slice(0, 10);

// ---------- NASA mission maps ----------
const live = {};
for (const [id, mission] of [['perseverance', 'M20'], ['curiosity', 'MSL']]) {
  const now = (await json(`${MMGIS}/${mission}/Layers/json/${mission}_waypoints_current.json`, `mmgis_${mission}_now.json`)).features[0].properties;
  const path = await json(`${MMGIS}/${mission}/Layers/json/${mission}_traverse.json`, `mmgis_${mission}_traverse.json`);
  live[id] = { lat: now.lat, lon: now.lon, sol: now.sol, date: dateOfSol(id, now.sol), distKm: +(now.dist_total_m / 1000).toFixed(2), track: thin(path.features), source: 'nasa' };
}
{
  const way = (await json(`${MMGIS}/M20/Layers/json/m20_heli_waypoints.json`, 'mmgis_heli_waypoints.json')).features.map(f => f.properties);
  const lastStop = way.reduce((a, b) => (b.Flight >= a.Flight ? b : a));
  const flights = await json(`${MMGIS}/M20/Layers/json/m20_heli_flight_path.json`, 'mmgis_heli_flights.json');
  const km = flights.features.reduce((s, f) => s + (f.properties.Length_m ?? 0), 0) / 1000;
  live.ingenuity = { lat: lastStop.Lat, lon: lastStop.Lon, flights: lastStop.Flight, distKm: +km.toFixed(2), track: thin(flights.features, 10), source: 'nasa' };
}

const mer = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/mer-paths.json'), 'utf8'));
for (const id in mer) live[id] = { ...mer[id], source: 'mer' };

// ---------- Wikidata: last place of the others (only when Wikidata has exactly one place on Mars) ----------
const titles = ROVERS.filter(r => !live[r[0]]).map(r => r[3]);
const query = `SELECT ?title ?lat ?lon WHERE { VALUES ?title { ${titles.map(t => `"${t}"@en`).join(' ')} }
  ?a schema:name ?title; schema:isPartOf <https://en.wikipedia.org/>; schema:about ?item.
  ?item p:P625/psv:P625 [ wikibase:geoLatitude ?lat; wikibase:geoLongitude ?lon; wikibase:geoGlobe wd:Q111 ] }`;
const wd = await json('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query), 'wd_rovers.json');
const places = new Map();
for (const b of wd.results.bindings) places.set(b.title.value, [...(places.get(b.title.value) ?? []), [+b.lat.value, +b.lon.value]]);

// ---------- together ----------
const rovers = [];
for (const [id, name, kind, wiki, commons, landed, ended] of ROVERS) {
  const r = { id: `rover-${id}`, name, kind, landed, ended, commons, wikiTitle: wiki };
  if (live[id]) Object.assign(r, live[id]);
  else {
    const p = places.get(wiki);
    if (p?.length !== 1) {
      console.warn(`skip ${name}: Wikidata has ${p?.length ?? 0} places on Mars`);
      continue;
    }
    Object.assign(r, { lat: p[0][0], lon: p[0][1], source: 'wikidata' });
  }
  rovers.push(r);
}
const hits = await findArticles(rovers, r => [r.wikiTitle], 1);
for (const r of rovers) {
  const hit = hits.get(r);
  if (hit) r.wiki = wikiLink(hit);
  else console.warn('no Wikipedia article for', r.name);
  delete r.wikiTitle;
}
const fetched = new Date().toISOString().slice(0, 10);
writeJson(path.join(ROOT, 'public/data/rovers.json'), { fetched, rovers }, 'id');
console.log(`wrote ${rovers.length} rovers: ` + rovers.map(r => `${r.name} ${r.lat.toFixed(3)}/${r.lon.toFixed(3)}` +
  (r.sol ? ` sol ${r.sol} (${r.date})` : '') + (r.track ? ` ${r.track.length / 2} track points` : '')).join(', '));
