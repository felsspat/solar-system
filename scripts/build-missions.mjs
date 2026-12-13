// Missions that went into orbit around a planet, or to the Moon and back: Cassini, Juno, Artemis II; or around a comet or asteroid: Rosetta, OSIRIS-REx. → src/data/missions.json (what they
// are), public/data/missions/<name>.json (paths) and tests/missions-check.json (places from Horizons between the samples, for the tests).
//   node scripts/build-missions.mjs [--fresh]       (once by hand; the finished ones never change)
// Their orbits are far too quick for equal steps over many years. So from a dense table (10 minutes) only as many places are kept, each
// with its velocity, as the cubic curve through them (Hermite) needs to stay within `tolerance` of the table.
import fs from 'node:fs';
import path from 'node:path';
import { findArticles, get, horizonsRows, horizonsUrl, ROOT, wikiLink } from './lib.mjs';

const CODE = { venus: 299, earth: 399, moon: 301, mars: 499, jupiter: 599, saturn: 699, 'churyumov-gerasimenko': 1000012, bennu: 2101955 };
const MISSIONS = [
  { file: 'cassini', id: '-82', name: 'Cassini', kind: 'probe', wiki: 'Cassini–Huygens', show: '2004-07-01T02:48', from: '1997-10-15 10:00', to: '2017-09-15 10:31', ended: true,
    passes: [['venus', '1998-04-26'], ['venus', '1999-06-24'], ['earth', '1999-08-18'], ['jupiter', '2000-12-30']], orbit: ['saturn', '2004-05-10'], arrived: '2004-07-01' },
  { file: 'juno', id: '-61', name: 'Juno', kind: 'probe', wiki: 'Juno (spacecraft)', from: '2011-08-05 17:30', to: '2028-09-01 00:00',
    passes: [['earth', '2013-10-09']], orbit: ['jupiter', '2016-05-20'], arrived: '2016-07-05' },
  { file: 'artemis-2', id: '-1024', name: 'Artemis II', kind: 'crewed', wiki: 'Artemis II', show: '2026-04-06T23:01', from: '2026-04-02 02:05', to: '2026-04-10 23:51', ended: true,
    passes: [], orbit: ['earth', null], moon: '2026-04-06' },
  // The only path there is of Apollo 11: its third stage (reconstructed by D. Adamo). It flew on close to the crew, past the Moon and around the Sun.
  { file: 'apollo-11', id: '-399110', name: 'Apollo 11 (S-IVB)', kind: 'probe', wiki: 'Apollo 11', show: '1969-07-19T17:22', from: '1969-07-16 16:50', to: '1969-07-27 12:00', ended: true,
    passes: [], orbit: ['earth', null], moon: '1969-07-19' },
  // Its path at the comet (km away, at walking speed) in units of a metre. The asteroids are not among our bodies: ESA's numbers (from their centres).
  { file: 'rosetta', id: '-226', name: 'Rosetta', kind: 'probe', wiki: 'Rosetta (spacecraft)', show: '2014-09-15T00:00', from: '2004-03-02 09:30', to: '2016-09-30 10:41', ended: true,
    passes: [['earth', '2005-03-04'], ['mars', '2007-02-25'], ['earth', '2007-11-13'], ['earth', '2009-11-13']], orbit: ['churyumov-gerasimenko', '2014-05-20 00:01'], arrived: '2014-08-06', at: [2456875.87917, 100], unit: 0.001,
    others: [{ name: 'Šteins', jd: 2454715.27662, km: 803 }, { name: 'Lutetia', jd: 2455388.15622, km: 3168 }] },
  // On to Apophis (2029) after Bennu: `orbit` ends, the way around the Sun goes on. `fine`: every minute, for the touch of the ground.
  { file: 'osiris-rex', id: '-64', name: 'OSIRIS-REx', kind: 'probe', wiki: 'OSIRIS-REx', from: '2016-09-09 00:10', to: '2028-12-30 00:00',
    passes: [['earth', '2017-09-22'], ['earth', '2023-09-24'], ['earth', '2025-09-23'], ['earth', '2027-03-15']], orbit: ['bennu', '2018-10-01 00:01', '2021-06-20 00:01'],
    arrived: '2018-12-03', at: [2458456.21528, 19], unit: 0.001, fine: ['2020-10-20 16:01', '2020-10-21 04:01'] },
];
const DAY = 86400, jdOf = s => Date.parse(s.replace(' ', 'T') + (s.length > 10 ? 'Z' : 'T00:00Z')) / 864e5 + 2440587.5;
const iso = jd => new Date(Math.round((jd - 2440587.5) * 1440) * 6e4).toISOString().slice(0, 16).replace('T', ' ');

/** Rows [jd, x, y, z, vx, vy, vz] in km and km/s, in pieces Horizons still answers. */
async function table(id, center, from, to, minutes) {
  const out = [], piece = (80000 * minutes) / 1440;
  for (let a = from; a < to - 1e-6; a += piece) {
    const b = Math.min(to, a + piece);
    const text = await get(horizonsUrl(id, center, iso(a), iso(b), `${minutes} m`, 'VECTORS', 2), `hzv_${id}_${center.slice(4)}_${iso(a).replace(/[ :]/g, '-')}_${minutes}.txt`);
    const rows = horizonsRows(text);
    if (!rows) throw new Error(`${id} at ${center}: ` + text.slice(0, 400).replace(/\s+/g, ' '));
    for (const r of rows) {
      const v = [+r[0], ...r.slice(2, 8).map(Number)];
      if (!out.length || v[0] > out[out.length - 1][0] + 1e-6) out.push(v);
    }
  }
  return out;
}

function hermite(a, b, jd) {
  const h = (b[0] - a[0]) * DAY, u = (jd - a[0]) / (b[0] - a[0]), w = 1 - u;
  return [1, 2, 3].map(c => w * w * (1 + 2 * u) * a[c] + u * u * (3 - 2 * u) * b[c] + h * u * w * (w * a[c + 3] - u * b[c + 3]));
}

/** As few rows as possible whose curve stays near all the others. */
function thin(rows, tolerance, longest) {
  const kept = [rows[0]];
  const fits = (i, j) => {
    if (rows[j][0] - rows[i][0] > longest) return false;
    for (let n = 1, steps = Math.min(24, j - i); n < steps; n++) {
      const k = i + Math.round(((j - i) * n) / steps), p = hermite(rows[i], rows[j], rows[k][0]);
      if (Math.hypot(p[0] - rows[k][1], p[1] - rows[k][2], p[2] - rows[k][3]) > tolerance(Math.hypot(rows[k][1], rows[k][2], rows[k][3]))) return false;
    }
    return true;
  };
  for (let i = 0; i < rows.length - 1;) {
    let lo = i + 1, hi = i + 2;
    while (hi < rows.length && fits(i, hi)) [lo, hi] = [hi, i + 2 * (hi - i)];
    hi = Math.min(hi, rows.length);
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (fits(i, m)) lo = m;
      else hi = m;
    }
    kept.push(rows[(i = lo)]);
  }
  return kept;
}

/** minutes since jd0, then places (km) and velocities (0.1 m/s), each as differences from the one before: small numbers.
 *  unit: for slow paths close by, 0.001 makes it metres and 0.1 mm/s. */
function pack(kept, unit = 1) {
  const jd0 = kept[0][0], cols = [kept.map(r => Math.round((r[0] - jd0) * 1440)), ...[1, 2, 3].map(c => kept.map(r => Math.round(r[c] / unit))), ...[4, 5, 6].map(c => kept.map(r => Math.round((r[c] * 1e4) / unit)))];
  return { jd0, ...(unit === 1 ? {} : { unit }), cols: cols.map(c => c.map((v, k) => (k ? v - c[k - 1] : v))) };
}

const closest = rows => rows.reduce((a, b) => (Math.hypot(b[1], b[2], b[3]) < Math.hypot(a[1], a[2], a[3]) ? b : a));
const near = r => Math.max(5, r * 5e-5);
const wiki = await findArticles(MISSIONS, m => [m.wiki], 1);
const check = {}, heads = [];
fs.mkdirSync(path.join(ROOT, 'public/data/missions'), { recursive: true });
for (const m of MISSIONS) {
  const from = jdOf(m.from), to = jdOf(m.to), legs = [], [home, since, until] = m.orbit, start = since ? jdOf(since) : from, end = until ? jdOf(until) : to;
  const points = (check[`sc${m.id}`] = []);
  const test = (rows, body, n) => { for (let k = 1; k <= n; k++) { const r = rows[Math.floor((rows.length * k) / (n + 1))]; points.push([body, +r[0].toFixed(6), ...r.slice(1, 4).map(v => (m.unit && body === home ? +v.toFixed(3) : Math.round(v)))]); } };
  let way = null, last = to;
  if (since) {
    const rows = await table(m.id, '500@10', from, until ? to : start + 60, 240);
    way = thin(rows, r => r * 2e-6 + 100, 30);
    test(until ? rows.filter(r => r[0] < start - 1 || r[0] > end + 1) : rows, 'sun', 40);
  }
  for (const [body, day] of m.passes) {
    const d = jdOf(day), rows = await table(m.id, `500@${CODE[body]}`, Math.max(from, d - 1.5), d + 2.5, 2);
    const c = closest(rows), side = body === 'jupiter' ? 1.4 : 0.6;
    const part = rows.filter(r => Math.abs(r[0] - c[0]) < side);
    legs.push({ body, jd: +c[0].toFixed(5), km: Math.round(Math.hypot(c[1], c[2], c[3])), path: pack(thin(part, near, 1)) });
    test(part, body, 5);
  }
  {
    let rows = await table(m.id, `500@${CODE[home]}`, start, end, since ? 10 : 2);
    if (m.fine) {
      const [a, b] = m.fine.map(jdOf), dense = await table(m.id, `500@${CODE[home]}`, a, b, 1);
      rows = [...rows.filter(r => r[0] < a - 1e-6), ...dense, ...rows.filter(r => r[0] > dense[dense.length - 1][0] + 1e-6)];
    }
    const kept = thin(rows, m.fine ? r => (r < 0.45 ? 0.001 : Math.max(0.005, r * 1e-4)) : m.unit ? r => Math.max(0.02, r * 1e-4) : near, 4);
    test(rows, home, 200);
    if (since) {
      const c = closest((await table(m.id, `500@${CODE[home]}`, jdOf(m.arrived) - 1, jdOf(m.arrived) + 2, 1)));
      legs.push({ body: home, jd: m.at?.[0] ?? +c[0].toFixed(5), km: m.at?.[1] ?? Math.round(Math.hypot(c[1], c[2], c[3])), arrival: true, orbit: true, path: pack(kept, m.unit) });
    } else legs.push({ body: home, jd: start, km: 0, orbit: true, whole: true, path: pack(kept) });
    last = until ? way[way.length - 1][0] : rows[rows.length - 1][0];
    console.log(m.name, home, rows.length, '→', kept.length);
  }
  if (m.moon) {
    const c = closest(await table(m.id, '500@301', jdOf(m.moon), jdOf(m.moon) + 2, 1));
    legs.push({ body: 'moon', jd: +c[0].toFixed(5), km: Math.round(Math.hypot(c[1], c[2], c[3])) });
  }
  legs.push(...(m.others ?? []));
  if (m.others || until) legs.sort((a, b) => a.jd - b.jd);
  const hit = wiki.get(m);
  const file = path.join(ROOT, `public/data/missions/${m.file}.json`);
  fs.writeFileSync(file, JSON.stringify({ id: `sc${m.id}`, ...(way ? { way: pack(way) } : {}), legs: legs.map(l => l.path ?? null) }) + '\n');
  heads.push({ id: `sc${m.id}`, file: m.file, name: m.name, kind: m.kind, horizons: m.id, from, to: last, ended: m.ended, show: m.show, tour: m.file, wiki: hit && wikiLink(hit),
    passes: legs.map(({ path, ...l }) => l) });
  console.log(m.name, 'way', way?.length, fs.statSync(file).size, legs.map(l => `${l.body ?? l.name} ${iso(l.jd)} ${l.km}`).join('; '));
}
fs.writeFileSync(path.join(ROOT, 'src/data/missions.json'), JSON.stringify(heads, null, 1) + '\n');
fs.writeFileSync(path.join(ROOT, 'tests/missions-check.json'), '{\n' + Object.entries(check).map(([id, rows]) => `"${id}": [\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]`).join(',\n') + '\n}\n');
