// The cloud of asteroids → public/data/belt.json (run by hand, rarely: node scripts/build-belt.mjs [--fresh])
// All known asteroids of the main belt (with Hungarias, Cybeles and Hildas) and all Jupiter trojans brighter than absolute
// magnitude 13.5 (about 10 km and larger), from the JPL Small-Body Database. Those the viewer shows as bodies with a name
// are left out. Some positions from Horizons go to tests/belt-check.json: the tests compare with them.
import fs from 'node:fs';
import path from 'node:path';
import { get, horizonsRows, horizonsUrl, ROOT, writeJson } from './lib.mjs';

const GROUPS = { belt: ['IMB', 'MBA', 'OMB'], trojans: ['TJN'] };
const H_MAX = 13.5;
// Small numbered ones to check (not among the named bodies), and the days.
const CHECK = { belt: ['1000', '1300', '1400', '1512'], trojans: ['659', '1143', '1172', '3317'] };

const shown = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/bodies.json'), 'utf8')).bodies.map(b => b.name));
const out = { epoch: 0, hMax: H_MAX }, check = {};
for (const [group, classes] of Object.entries(GROUPS)) {
  const rows = [];
  for (const c of classes) {
    const q = new URLSearchParams({ fields: 'pdes,name,epoch,a,e,i,om,w,ma', 'sb-class': c, 'sb-cdata': `{"AND":["H|LT|${H_MAX}"]}`, 'full-prec': '1' });
    rows.push(...JSON.parse(await get(`https://ssd-api.jpl.nasa.gov/sbdb_query.api?${q}`, `sbdb_belt_${c}_${H_MAX}.json`)).data);
  }
  const list = rows.filter(r => !shown.has(r[1]) && r.slice(2).every(v => v != null && Number.isFinite(+v)));
  out.epoch ||= +list[0][2];
  // Per asteroid: a (AU), e, inclination, node, argument of perihelion, mean anomaly at the epoch (degrees).
  out[group] = list.flatMap(r => {
    const a = +r[3], M = +r[8] + (0.9856076686 / a ** 1.5) * (out.epoch - +r[2]); // a few have an epoch of their own
    return [+a.toFixed(5), +(+r[4]).toFixed(4), ...[r[5], r[6], r[7], ((M % 360) + 360) % 360].map(v => +(+v).toFixed(2))];
  });
  check[group] = [];
  for (const n of CHECK[group]) {
    const at = list.findIndex(r => r[0] === n);
    if (at < 0) throw new Error(`${n} is not in the list`);
    const v = horizonsRows(await get(horizonsUrl(`${n};`, '500@10', '1980-01-01', '2070-01-01', '3650 d'), `hz_belt_${n}.txt`));
    check[group].push({ at, name: list[at][1], pos: v.map(r => [+r[0], ...[2, 3, 4].map(k => Math.round(+r[k]))]) });
  }
  console.log(group, list.length, 'asteroids of', rows.length);
}
writeJson(path.join(ROOT, 'public/data/belt.json'), out);
writeJson(path.join(ROOT, 'tests/belt-check.json'), check);
