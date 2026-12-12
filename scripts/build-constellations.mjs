// Constellations: lines and names from d3-celestial (Olaf Frohn, BSD-3-Clause), each line point matched to the HYG star
// it marks, so the page can tell which lines one can actually see. → public/data/constellations.json
//   node scripts/build-constellations.mjs [--fresh]
import path from 'node:path';
import { csv, get, ROOT, round, writeJson } from './lib.mjs';

const D3C = 'https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/';
const lines = JSON.parse(await get(D3C + 'constellations.lines.json', 'd3c_lines.json')).features;
const names = JSON.parse(await get(D3C + 'constellations.json', 'd3c_names.json')).features;
const hyg = csv(await get('https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv', 'hygdata_v41.csv'))
  .filter(s => s.mag !== '' && +s.mag < 7.5 && s.proper !== 'Sol')
  .map(s => ({ ra: +s.ra * 15, dec: +s.dec, mag: +s.mag }));

// Coarse grid on the sky for the nearest-star search.
const cell = (ra, dec) => `${Math.floor(((ra % 360) + 360) % 360)}:${Math.floor(dec)}`;
const grid = new Map();
for (const s of hyg) {
  const k = cell(s.ra, s.dec);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(s);
}
const DEG = Math.PI / 180;
const sep = (a, b) => {
  const c = Math.sin(a.dec * DEG) * Math.sin(b.dec * DEG) + Math.cos(a.dec * DEG) * Math.cos(b.dec * DEG) * Math.cos((a.ra - b.ra) * DEG);
  return Math.acos(Math.min(1, Math.max(-1, c))) / DEG;
};
let worst = 0, unmatched = 0;
function star(ra, dec) {
  const p = { ra, dec };
  let best = null, bestSep = Infinity;
  for (let dr = -2; dr <= 2; dr++) for (let dd = -1; dd <= 1; dd++) {
    const scale = Math.max(1, Math.round(1 / Math.max(0.05, Math.cos(dec * DEG))));
    for (const s of grid.get(cell(ra + dr * scale, dec + dd)) ?? []) {
      const d = sep(p, s);
      // Prefer the brighter of near neighbours: the line marks the bright star.
      const score = d + Math.max(0, s.mag) * 0.002;
      if (score < bestSep) { bestSep = score; best = { s, d }; }
    }
  }
  if (!best || best.d > 0.2) { unmatched++; return { ra, dec, mag: null }; }
  worst = Math.max(worst, best.d);
  return { ra: round(best.s.ra, 7), dec: round(best.s.dec, 7), mag: best.s.mag };
}

const byId = new Map(names.map(f => [f.id, f.properties]));
const out = [];
for (const f of lines) {
  const n = byId.get(f.id);
  const ra0 = r => (r < 0 ? r + 360 : r);
  const segs = f.geometry.coordinates.map(line => line.map(([ra, dec]) => {
    const s = star(ra0(ra), dec);
    return [s.ra, s.dec, s.mag];
  }));
  const label = names.find(x => x.id === f.id).geometry.coordinates;
  // Serpens comes in two pieces (head and tail) under one id: one constellation.
  const same = out.find(c => c.id === f.id);
  if (same) { same.lines.push(...segs); continue; }
  out.push({ id: f.id, la: n.name, de: n.de, en: n.en, label: [round(ra0(label[0]), 6), label[1]], lines: segs });
}
const file = path.join(ROOT, 'public/data/constellations.json');
writeJson(file, { source: 'd3-celestial (Olaf Frohn, BSD-3-Clause), stars matched to HYG v4.1', constellations: out }, 'id');
console.log(`wrote ${out.length} constellations, ${out.reduce((a, c) => a + c.lines.flat().length, 0)} points, ` +
  `${unmatched} without a star, worst match ${worst.toFixed(3)}°`);
