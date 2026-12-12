// Comets and interstellar visitors → public/data/comets.json (run by hand, rarely: node scripts/build-comets.mjs [--fresh])
// Planets, above all Jupiter, keep changing a comet's orbit, and gas streaming off pushes it. So there is not one set of
// orbital elements per comet, but one per year (JPL Horizons, osculating, 1980–2070); the viewer blends between
// neighbours. Positions in between go to tests/comets-check.json: the tests compare with them.
import path from 'node:path';
import { findArticles, get, horizonsRows, horizonsUrl, num, ROOT, round, wikiLink, writeJson } from './lib.mjs';

// Designation (SBDB), id, name, Wikipedia title.
const COMETS = [
  ['1P', 'halley', 'Halley', "Halley's Comet"],
  ['2P', 'encke', 'Encke', 'Comet Encke'],
  ['9P', 'tempel-1', 'Tempel 1', 'Tempel 1'],
  ['12P', 'pons-brooks', 'Pons–Brooks', '12P/Pons–Brooks'],
  ['13P', 'olbers', 'Olbers', '13P/Olbers'],
  ['19P', 'borrelly', 'Borrelly', '19P/Borrelly'],
  ['21P', 'giacobini-zinner', 'Giacobini–Zinner', '21P/Giacobini–Zinner'],
  ['29P', 'schwassmann-wachmann-1', 'Schwassmann–Wachmann 1', '29P/Schwassmann–Wachmann'],
  ['55P', 'tempel-tuttle', 'Tempel–Tuttle', '55P/Tempel–Tuttle'],
  ['67P', 'churyumov-gerasimenko', 'Churyumov–Gerasimenko', '67P/Churyumov–Gerasimenko', 'Tschurjumow-Gerassimenko'],
  ['81P', 'wild-2', 'Wild 2', '81P/Wild'],
  ['103P', 'hartley-2', 'Hartley 2', '103P/Hartley'],
  ['109P', 'swift-tuttle', 'Swift–Tuttle', 'Comet Swift–Tuttle'],
  ['C/1995 O1', 'hale-bopp', 'Hale–Bopp', 'Comet Hale–Bopp'],
  ['C/1996 B2', 'hyakutake', 'Hyakutake', 'Comet Hyakutake'],
  ['C/2006 P1', 'mcnaught', 'McNaught', 'C/2006 P1'],
  ['C/2013 A1', 'siding-spring', 'Siding Spring', 'C/2013 A1'],
  ['C/2014 UN271', 'bernardinelli-bernstein', 'Bernardinelli–Bernstein', 'C/2014 UN271 (Bernardinelli–Bernstein)'],
  ['C/2020 F3', 'neowise', 'NEOWISE', 'C/2020 F3 (NEOWISE)'],
  ['C/2023 A3', 'tsuchinshan-atlas', 'Tsuchinshan–ATLAS', 'C/2023 A3 (Tsuchinshan–ATLAS)'],
  ['C/2024 G3', 'atlas-2024', 'ATLAS (2024)', 'C/2024 G3 (ATLAS)'],
  ['C/2025 A6', 'lemmon', 'Lemmon', 'C/2025 A6 (Lemmon)'],
  ['1I', 'oumuamua', 'ʻOumuamua', 'ʻOumuamua'],
  ['2I', 'borisov', 'Borisov', '2I/Borisov'],
  ['3I', 'atlas-3i', '3I/ATLAS', '3I/ATLAS'],
];
// Magnitude people saw on a day (Wikipedia articles of the comets). JPL's brightness laws are fitted to measurements far from
// the Sun and make the great comets 2 to 6 magnitudes too faint. Hale–Bopp: from its total magnitude −1.3 at 1 AU.
const SEEN = {
  halley: ['1986-04-07', 2.1], 'hale-bopp': ['1997-04-01', -1.0], hyakutake: ['1996-03-25', 0], mcnaught: ['2007-01-15', -4.0],
  neowise: ['2020-07-15', 2.0], 'tsuchinshan-atlas': ['2024-10-01', 2.0], 'atlas-2024': ['2025-01-13', -3.8],
  lemmon: ['2025-10-21', 4.0], 'pons-brooks': ['2024-04-10', 3.8], olbers: ['2024-06-30', 6.0], 'hartley-2': ['2010-10-20', 5.0],
  encke: ['2026-10-08', 15.0], 'giacobini-zinner': ['2018-09-10', 7.5],
  'churyumov-gerasimenko': ['2021-11-12', 9.0], 'siding-spring': ['2014-10-19', 11.0], 'atlas-3i': ['2025-11-15', 9.5],
};
const FROM = '1980-01-01', TO = '2070-12-31';

const comets = [], check = {};
for (const [des, id, name, wikiTitle, nameDe] of COMETS) {
  const db = JSON.parse(await get(`https://ssd-api.jpl.nasa.gov/sbdb.api?des=${encodeURIComponent(des)}&phys-par=1`, `sbdb_comet_${id}.json`));
  const phys = Object.fromEntries((db.phys_par ?? []).map(p => [p.name, num(p.value)]));
  // CAP: the newest solution of a comet seen at several returns; NOFRAG: not its fragments.
  const command = `DES=${db.object.des};` + (des === '1I' ? '' : 'CAP;NOFRAG');
  const el = await get(horizonsUrl(command, '500@10', FROM, TO, '365 d', 'ELEMENTS'), `hz_comet_${id}_el.txt`);
  const rows = horizonsRows(el);
  if (!rows) throw new Error(`${name}: ${el.slice(0, 600)}`);
  const jd0 = +rows[0][0];
  // Per year: perihelion distance (km), e, inclination, node, argument of perihelion (degrees), time of perihelion (JD).
  const sets = rows.flatMap(r => [round(+r[3], 10), round(+r[2], 10), round(+r[4], 9), round(+r[5], 9), round(+r[6], 9), +(+r[7]).toFixed(5)]);
  comets.push({
    id, name, ...(nameDe ? { nameDe } : {}), designation: db.object.fullname, class: db.object.orbit_class.code, wikiTitle,
    radius: phys.diameter ? phys.diameter / 2 : null, rotationHours: phys.rot_per ?? null, m1: phys.M1 ?? null, k1: phys.K1 ?? null,
    ...(SEEN[id] ? { seen: [Date.parse(SEEN[id][0]) / 86400000 + 2440587.5, SEEN[id][1]] } : {}),
    jd0, step: 365, sets,
  });
  const vec = horizonsRows(await get(horizonsUrl(command, '500@10', '1980-03-11', '2070-06-01', '1117 d'), `hz_comet_${id}_vec.txt`));
  check[id] = vec.map(r => [+r[0], Math.round(+r[2]), Math.round(+r[3]), Math.round(+r[4])]);
}
const hits = await findArticles(comets, c => [c.wikiTitle], 1);
for (const c of comets) {
  const hit = hits.get(c);
  if (hit) c.wiki = wikiLink(hit);
  else console.warn('no Wikipedia article for', c.name);
  delete c.wikiTitle;
}
writeJson(path.join(ROOT, 'public/data/comets.json'), { generated: new Date().toISOString().slice(0, 10), comets }, 'id');
writeJson(path.join(ROOT, 'tests/comets-check.json'), check);
for (const c of comets) console.log(c.name, '|', c.designation, '| r', c.radius, '| e', c.sets[1], '→', c.sets.at(-5), '|', c.wiki?.de ?? c.wiki?.en);
