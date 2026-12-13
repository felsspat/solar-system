#!/usr/bin/env node
// Builds src/data/bodies.json from real data. Runs once by hand (not on page load), the result is in git:
//   node scripts/build-data.mjs            (uses the download cache in .cache/)
//   node scripts/build-data.mjs --fresh    (downloads everything again)
//
// Sources (see CREDITS.md):
//   planets  – JPL "Approximate Positions of the Planets", table 1 (1800–2050), ssd.jpl.nasa.gov/planets/approx_pos.html
//   moons    – JPL planetary satellite mean elements and physical parameters, ssd.jpl.nasa.gov/sats/
//   small    – JPL Small-Body Database query API (osculating elements, diameters)
//   Didymos  – JPL Horizons, trajectory of the Hera flight project (orbit, sizes, Dimorphos' path since the DART impact)
//   links    – Wikipedia (English article, German language link), sizes of small moons from Wikidata
//   rotation – IAU WGCCRE 2015 (Archinal et al. 2018), hard-coded below
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, get, horizonsRows, horizonsUrl, num, round, slug, findArticles, wikiLink, writeJson } from './lib.mjs';

const OUT = path.join(ROOT, 'src/data/bodies.json');
const AU_KM = 149597870.7;

// Small bodies: every one with a known diameter above this, plus the big trans-Neptunian objects below.
const MIN_DIAMETER_KM = 200;
const BIG_TNOS = ['Pluto', 'Eris', 'Haumea', 'Makemake', 'Gonggong', 'Quaoar', 'Sedna', 'Orcus', 'Salacia', 'Varda',
  'Ixion', 'Varuna', 'Chaos', 'Arrokoth'];
// Big ones whose names SBDB spells in ASCII or that were named late: by SPK id (Mani, Aya, Chiminigagua, Gǃkúnǁʼhòmdímà).
const BIG_TNO_SPKIDS = [20307261, 20055565, 20532037, 20229762];
const DWARF_PLANETS = new Set(['Ceres', 'Pluto', 'Eris', 'Haumea', 'Makemake']);

// ---------- HTML tables ----------
const clean = s => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&dagger;/g, '').replace(/&[a-z]+;/g, '')
  .replace(/\s+/g, ' ').trim();
const rows = html => html.split(/<tr[\s>]/).slice(1)
  .map(r => [...r.split('</tr>')[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => clean(m[1])))
  .filter(c => c.length > 1);

// Calendar date "2000-01-01.5" → Julian date.
function jdOf(date) {
  const [y, m, dFrac] = date.split('-');
  let Y = +y, M = +m; const D = +dFrac;
  if (M <= 2) { Y -= 1; M += 12; }
  const A = Math.floor(Y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + D + B - 1524.5;
}
const J2000 = 2451545.0;

// ---------- planets ----------
// IAU WGCCRE 2015: pole right ascension / declination (deg, ICRF, J2000) with their drift per century (dra, ddec; the
// T terms, small periodic terms left out) and prime meridian W = w0 + wd·d (deg, d = days since J2000 TDB).
const IAU = {
  sun: { ra: 286.13, dec: 63.87, w0: 84.176, wd: 14.1844 },
  mercury: { ra: 281.0103, dec: 61.4155, dra: -0.0328, ddec: -0.0049, w0: 329.5988, wd: 6.1385108 },
  venus: { ra: 272.76, dec: 67.16, w0: 160.2, wd: -1.4813688 },
  earth: { ra: 0, dec: 90, dra: -0.641, ddec: -0.557, w0: 190.147, wd: 360.9856235 },
  mars: { ra: 317.269202, dec: 54.432516, dra: -0.10927547, ddec: -0.05827105, w0: 176.049863, wd: 350.891982443297 },
  jupiter: { ra: 268.056595, dec: 64.495303, dra: -0.006499, ddec: 0.002413, w0: 284.95, wd: 870.536 },
  saturn: { ra: 40.589, dec: 83.537, dra: -0.036, ddec: -0.004, w0: 38.9, wd: 810.7939024 },
  uranus: { ra: 257.311, dec: -15.175, w0: 203.81, wd: -501.1600928 },
  neptune: { ra: 299.36, dec: 43.46, w0: 249.978, wd: 541.1397757 },
  moon: { ra: 269.9949, dec: 66.5392, dra: 0.0031, ddec: 0.013, w0: 38.3213, wd: 13.17635815 },
  pluto: { ra: 132.993, dec: -6.163, w0: 302.695, wd: 56.3625225 },
  ceres: { ra: 291.418, dec: 66.764, w0: 170.65, wd: 952.1532635 },
  vesta: { ra: 309.031, dec: 42.235, w0: 285.39, wd: 1617.3329428 },
};
// JPL planetary physical parameters (ssd.jpl.nasa.gov/planets/phys_par.html): mean, equatorial and polar radius (km), GM (km³/s²).
const PLANET_PHYS = {
  sun: { r: 695700, req: 695700, rpol: 695700, gm: 132712440041.279 },
  mercury: { r: 2439.4, req: 2440.53, rpol: 2438.26, gm: 22031.868551 },
  venus: { r: 6051.8, req: 6051.8, rpol: 6051.8, gm: 324858.592 },
  earth: { r: 6371.0084, req: 6378.137, rpol: 6356.752, gm: 398600.435507 },
  mars: { r: 3389.5, req: 3396.19, rpol: 3376.2, gm: 42828.375816 },
  jupiter: { r: 69911, req: 71492, rpol: 66854, gm: 126686531.9 },
  saturn: { r: 58232, req: 60268, rpol: 54364, gm: 37931206.23 },
  uranus: { r: 25362, req: 25559, rpol: 24973, gm: 5793951.3 },
  neptune: { r: 24622, req: 24764, rpol: 24341, gm: 6835099.97 },
};
// Pluto's GM (km³/s²), JPL satellite physical parameters (PLU060).
const PLUTO_GM = 869.3;
const WIKI_GUESS = {
  sun: ['Sun'], mercury: ['Mercury (planet)'], venus: ['Venus'], earth: ['Earth'], mars: ['Mars'], jupiter: ['Jupiter'],
  saturn: ['Saturn'], uranus: ['Uranus'], neptune: ['Neptune'], moon: ['Moon'],
};

async function planets() {
  const html = await get('https://ssd.jpl.nasa.gov/planets/approx_pos.html', 'approx_pos.html');
  // Table 1 is in a <pre>: name line with elements, next line with rates per century.
  const pre = html.split(/<pre[^>]*>/).slice(1).map(p => p.split('</pre>')[0]).find(p => p.includes('EM Bary')) ?? '';
  const lines = pre.replace(/<[^>]*>/g, '').split('\n');
  const out = [];
  for (let k = 0; k < lines.length; k++) {
    const m = lines[k].match(/^(Mercury|Venus|EM Bary|Mars|Jupiter|Saturn|Uranus|Neptune)\s+(-?\d.*)$/);
    if (!m) continue;
    const el = m[2].trim().split(/\s+/).map(Number);
    const rate = lines[k + 1].trim().split(/\s+/).map(Number);
    const [a, e, i, L, varpi, node] = el;
    const [da, de, di, dL, dvarpi, dnode] = rate.map(v => v / 36525); // per day
    const id = m[1] === 'EM Bary' ? 'earth' : m[1].toLowerCase();
    out.push({
      id, name: m[1] === 'EM Bary' ? 'Earth' : m[1], kind: 'planet', parent: 'sun',
      orbit: {
        frame: 'ecliptic', barycentric: true, epoch: J2000,
        a: round(a * AU_KM), e, i, node, peri: round(varpi - node), M: round(L - varpi),
        da: round(da * AU_KM), de: round(de), di: round(di), dnode: round(dnode), dperi: round(dvarpi - dnode), n: round(dL - dvarpi),
      },
    });
  }
  if (out.length !== 8) throw new Error('planet table not understood: ' + out.length);
  return out;
}

// ---------- moons ----------
// Moons whose eccentricity is forced by a mean-motion resonance, so their apsides regress (the JPL table gives only the
// length of the precession period, not its direction). Io and Europa: Laplace resonance, checked against Astronomy
// Engine (tests/verify.test.ts); Hyperion: 4:3 resonance with Titan, apocentre locked to Titan conjunctions.
const FORCED_APSIDES = new Set(['501', '502', '607']);
async function moons() {
  const elem = rows(await get('https://ssd.jpl.nasa.gov/sats/elem/', 'sats_elem.html')).filter(r => r.length === 20);
  const phys = rows(await get('https://ssd.jpl.nasa.gov/sats/phys_par/', 'sats_phys.html')).filter(r => r.length === 6);
  const physByCode = new Map(phys.map(r => [r[2], { gm: num(r[3].split(' ')[0]), r: num(r[4].split(' ')[0]) }]));
  const byCode = new Map();
  for (const r of elem) {
    const [, planet, sat, code, ephem, frame, epochStr, a, e, w, M, i, node, P, Papsis, Pnode, ra, dec] = r;
    const epoch = jdOf(epochStr);
    const old = byCode.get(code);
    if (old && old.orbit.epoch >= epoch) continue; // newest solution wins (e.g. Puck is listed twice)
    const name = sat.replace(/_/g, ' ').replace(/^S(\d{4}) /, 'S/$1 ');
    const inc = num(i);
    const sgn = v => (v >= 0 ? 1 : -1);
    const cosI = Math.cos(inc * Math.PI / 180);
    const ap = num(Papsis), np = num(Pnode);
    // Apsides advance and nodes regress for prograde orbits (sign follows the J2 / solar perturbation formulas),
    // except where a mean-motion resonance forces the eccentricity: there the apsides regress.
    const dperi = ap ? (FORCED_APSIDES.has(code) ? -1 : sgn(5 * cosI * cosI - 1)) * 360 / (ap * 365.25) : 0;
    const dnode = np ? -sgn(cosI) * 360 / (np * 365.25) : 0;
    // The tables give the period of the mean anomaly, except the Moon's row (lunar ephemeris DE405/LE405), which gives
    // the sidereal month (27.322 d; the anomalistic month is 27.555 d): there the anomaly turns slower by the precession.
    const nM = 360 / num(P) - (ephem.startsWith('DE') ? dperi + dnode : 0);
    const orbit = {
      frame: frame === 'ecliptic' ? 'ecliptic' : frame === 'Laplace' ? { ra: num(ra), dec: num(dec) } : 'equator',
      epoch, a: num(a), e: num(e), i: inc, node: num(node), peri: num(w), M: num(M), n: round(nM),
      dperi: round(dperi), dnode: round(dnode),
    };
    const p = physByCode.get(code);
    byCode.set(code, {
      id: code === '301' ? 'moon' : slug(name), name, kind: 'moon', parent: slug(planet), naif: +code,
      radius: p?.r ?? null, gm: p?.gm ?? null, orbit,
    });
  }
  // The angles and rates that put the moons where they are (scripts/fit-moons.mjs).
  const fits = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/moon-fits.json'), 'utf8'));
  for (const [code, m] of byCode) if (fits[code]) Object.assign(m.orbit, fits[code]);
  return [...byCode.values()];
}

// ---------- small bodies ----------
const SBDB_FIELDS = 'spkid,full_name,pdes,name,class,epoch,a,e,i,om,w,ma,n,diameter,GM,rot_per';
async function sbdb(cdata, cacheName) {
  const url = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api?fields=' + SBDB_FIELDS + '&sb-cdata=' + encodeURIComponent(JSON.stringify(cdata));
  const j = JSON.parse(await get(url, cacheName));
  return j.data.map(row => Object.fromEntries(j.fields.map((f, k) => [f, row[k]])));
}
async function smallBodies() {
  const big = await sbdb({ AND: [`diameter|GT|${MIN_DIAMETER_KM}`] }, 'sbdb_big.json');
  const named = await sbdb({ OR: BIG_TNOS.map(n => `name|EQ|${n}`) }, 'sbdb_tno_named.json');
  const desig = await sbdb({ OR: BIG_TNO_SPKIDS.map(n => `spkid|EQ|${n}`) }, 'sbdb_tno_spkid.json');
  const seen = new Set();
  const out = [];
  for (const b of [...big, ...named, ...desig]) {
    if (seen.has(b.spkid)) continue;
    seen.add(b.spkid);
    const number = /^\d+$/.test(b.pdes) ? +b.pdes : null;
    const name = b.name ?? b.pdes;
    const provisional = b.full_name.match(/\(([^)]+)\)\s*$/)?.[1] ?? null;
    const kindOf = { MBA: 'asteroid', OMB: 'asteroid', IMB: 'asteroid', TJN: 'trojan', CEN: 'centaur', TNO: 'tno' };
    out.push({
      id: slug(name), name, number, designation: provisional ?? b.pdes,
      kind: DWARF_PLANETS.has(name) ? 'dwarf' : (kindOf[b.class] ?? 'asteroid'), class: b.class, parent: 'sun',
      radius: b.diameter ? num(b.diameter) / 2 : null, gm: num(b.GM) ? num(b.GM) : null, rotationHours: num(b.rot_per),
      orbit: {
        frame: 'ecliptic', barycentric: name === 'Pluto', epoch: num(b.epoch),
        a: round(num(b.a) * AU_KM), e: num(b.e), i: num(b.i), node: num(b.om), peri: num(b.w), M: num(b.ma), n: num(b.n),
      },
    });
  }
  return out;
}

// ---------- Didymos and Dimorphos (target of DART and Hera) ----------
// Both from the Hera project's trajectory in Horizons, so the probe's path fits them. Dimorphos: its osculating elements
// mislead (Didymos' flattening makes the nearly circular orbit look like an ellipse whose periapsis runs along with the
// moon), so a circle is fitted to its positions.
const DIDYMOS_EPOCH = '2026-12-01';
async function didymos() {
  const day = '2026-12-02', last = '2027-01-12';
  const [el] = horizonsRows(await get(horizonsUrl('20065803', '500@10', DIDYMOS_EPOCH, day, '1 d', 'ELEMENTS'), `hz_didymos_${DIDYMOS_EPOCH}.txt`));
  const text = await get(horizonsUrl('120065803', '500@920065803', DIDYMOS_EPOCH, last, '1 h'), `hz_dimorphos_${DIDYMOS_EPOCH}_${last}.txt`);
  const rows = horizonsRows(text);
  // Radii in the page's head: "Center radii : .3917, .3917, .2919 km {Equator_a, b, pole_c}".
  const radii = text.match(/Center radii\s*:\s*([\d.]+),\s*([\d.]+),\s*([\d.]+) km/)?.slice(1).map(Number);
  if (!el || !rows || !radii) throw new Error('Horizons answer for Didymos not understood');

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = v => v.map(x => x / Math.hypot(...v));
  const deg = 180 / Math.PI;
  const p = rows.map(r => [+r[2], +r[3], +r[4]]), jd = rows.map(r => +r[0]);
  const n = unit(p.slice(1).reduce((s, q, k) => cross(p[k], q).map((x, c) => x + s[c]), [0, 0, 0]));
  const node = unit([-n[1], n[0], 0]), ahead = cross(n, node);
  // Angle from the ascending node, unwrapped (31.7° per step), and a straight line through it.
  let turns = 0;
  const ang = p.map(q => Math.atan2(dot(q, ahead), dot(q, node)) * deg);
  const u = ang.map((a, k) => { if (k && a < ang[k - 1]) turns += 360; return a + turns; });
  const t = jd.map(d => d - jd[0]), mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const tm = mean(t), um = mean(u);
  const rate = t.reduce((s, x, k) => s + (x - tm) * (u[k] - um), 0) / t.reduce((s, x) => s + (x - tm) ** 2, 0);
  const a = mean(p.map(q => Math.hypot(...q)));
  const worst = Math.max(...p.map((q, k) => {
    const w = (um + rate * (t[k] - tm)) / deg;
    return Math.hypot(...q.map((x, c) => x - a * (Math.cos(w) * node[c] + Math.sin(w) * ahead[c])));
  }));
  console.log(`Dimorphos: circle of ${a.toFixed(4)} km, ${(8640 / rate).toFixed(3)} h, at most ${(worst * 1000).toFixed(0)} m from Horizons`);

  // Didymos turns the way Dimorphos circles (same pole); its prime meridian is not known to us (no map, so it shows nowhere).
  const eps = 84381.448 / 3600 / deg;
  const eq = [n[0], n[1] * Math.cos(eps) - n[2] * Math.sin(eps), n[1] * Math.sin(eps) + n[2] * Math.cos(eps)];
  const rotationHours = 2.2593; // SBDB
  return [{
    id: 'didymos', name: 'Didymos', number: 65803, designation: '1996 GT', kind: 'asteroid', class: 'APO', parent: 'sun',
    radius: round(Math.cbrt(radii[0] * radii[1] * radii[2]), 4), radiusEq: radii[0], radiusPolar: radii[2],
    gm: 3.54405e-8, rotationHours, // GM: "Keplerian GM" of the pair in the same Horizons trajectory
    pole: { ra: round((Math.atan2(eq[1], eq[0]) * deg + 360) % 360, 6), dec: round(Math.asin(eq[2]) * deg, 6), w0: 0, wd: round(8640 / rotationHours) },
    orbit: {
      frame: 'ecliptic', epoch: +el[0], a: round(+el[11]), e: round(+el[2]), i: round(+el[4]), node: round(+el[5]), peri: round(+el[6]),
      M: round(+el[9]), n: round(+el[8] * 86400),
    },
  }, {
    id: 'dimorphos', name: 'Dimorphos', kind: 'moon', parent: 'didymos', radius: 0.0755, gm: null, // 151 m across (Horizons, Hera page)
    orbit: {
      frame: 'ecliptic', epoch: jd[0], a: round(a, 6), e: 0, i: round(Math.acos(n[2]) * deg, 6),
      node: round((Math.atan2(node[1], node[0]) * deg + 360) % 360, 6), peri: 0, M: round((((um - rate * tm) % 360) + 360) % 360, 6), n: round(rate),
    },
  }];
}

// ---------- Wikipedia / Wikidata ----------
function wikiCandidates(b) {
  if (WIKI_GUESS[b.id]) return WIKI_GUESS[b.id];
  if (b.kind === 'moon') return [`${b.name} (moon)`, `${b.name} (satellite)`, b.name];
  if (b.number) {
    const c = [`${b.number} ${b.name}`];
    if (b.name !== b.designation) c.push(`${b.name} (dwarf planet)`, b.name);
    if (b.designation) c.push(`(${b.number}) ${b.designation}`);
    return c;
  }
  return [b.name];
}
async function addWikipedia(bodies) {
  const hits = await findArticles(bodies, wikiCandidates);
  for (const b of bodies) {
    const hit = hits.get(b);
    if (!hit) { console.warn('no Wikipedia article for', b.name); continue; }
    b.wiki = wikiLink(hit);
    // A redirect to a section means: no own article, only an entry in a list (the German link then is the list too).
    if (hit.fragment) continue;
    b.item = hit.item;
    if (hit.de) {
      // German name from the German article, when it is about this body: planets have their own names (Erde, Merkur),
      // other bodies keep theirs (a German group article such as "Nordische Gruppe" is no name).
      const deName = hit.de.replace(/\s*\(.*\)$/, '');
      const same = editDistance(deName.toLowerCase(), b.name.toLowerCase()) <= 2; // Callisto – Kallisto
      if (deName !== b.name && !/^\(?\d/.test(deName) && (WIKI_GUESS[b.id] || same)) b.nameDe = deName;
    }
  }
}
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

// Diameter (P2386) from Wikidata for bodies JPL gives no size for.
async function addWikidataSizes(bodies) {
  const need = bodies.filter(b => b.radius == null && b.item);
  for (let k = 0; k < need.length; k += 50) {
    const part = need.slice(k, k + 50);
    const params = new URLSearchParams({ action: 'wbgetentities', format: 'json', props: 'claims', ids: part.map(b => b.item).join('|') });
    const j = JSON.parse(await get('https://www.wikidata.org/w/api.php?' + params, `wd_sizes_${k}_${part.length}.json`));
    for (const b of part) {
      const claims = j.entities?.[b.item]?.claims?.P2386 ?? [];
      const best = claims.find(c => c.rank === 'preferred') ?? claims.find(c => c.rank === 'normal');
      const v = best?.mainsnak?.datavalue?.value;
      if (!v) continue;
      const unit = v.unit.split('/').pop();
      const factor = { Q828224: 1, Q11573: 0.001 }[unit]; // kilometre, metre
      if (!factor) continue;
      b.radius = round(Math.abs(+v.amount) * factor / 2, 5);
      b.radiusSource = 'wikidata';
    }
  }
}

// ---------- assemble ----------
const TEXTURES = new Set(['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune',
  'io', 'europa', 'ganymede', 'callisto', 'mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus', 'triton',
  'pluto', 'charon', 'ceres', 'vesta', 'bennu']);

// ---------- Bennu (target of OSIRIS-REx) ----------
// Orbit at the time of the visit, from the mission's final trajectory in Horizons (2101955); an orbit fixed then is 0.2 million km off in 2026.
// Axis, rotation (sunlight makes it faster: w2) and sizes: the mission's SPICE kernel bennu_v17.tpc; shape and map: scripts/build-bennu.py.
async function bennu() {
  const [el] = horizonsRows(await get(horizonsUrl('2101955', '500@10', '2019-12-01', '2019-12-02', '1 d', 'ELEMENTS'), 'hz_bennu_2019-12-01.txt')) ?? [];
  if (!el) throw new Error('Horizons answer for Bennu not understood');
  return [{
    id: 'bennu', name: 'Bennu', number: 101955, designation: '1999 RQ36', kind: 'asteroid', class: 'APO', parent: 'sun',
    radius: 0.2446, radiusEq: 0.283065, radiusPolar: 0.24972, shape: 'bennu',
    gm: 4.8904e-9, rotationHours: 4.29607, // GM: Scheeres et al. 2019
    pole: { ra: 85.45864, dec: -60.36468, w0: 150.48977, wd: 2011.143058731885, w2: 2e-6 },
    orbit: {
      frame: 'ecliptic', epoch: +el[0], a: round(+el[11]), e: round(+el[2]), i: round(+el[4]), node: round(+el[5]), peri: round(+el[6]),
      M: round(+el[9]), n: round(+el[8] * 86400),
    },
  }];
}

async function main() {
  const sun = { id: 'sun', name: 'Sun', nameDe: 'Sonne', kind: 'star', parent: null };
  const list = [sun, ...await planets(), ...await moons(), ...await smallBodies(), ...await didymos(), ...await bennu()];
  const ids = new Set();
  for (const b of list) {
    if (ids.has(b.id) && b.number) b.id = `${b.number}-${b.id}`; // asteroid 52 Europa next to the moon Europa
    if (ids.has(b.id)) throw new Error('duplicate id ' + b.id);
    ids.add(b.id);
  }
  const bodies = list.filter(b => !b.parent || ids.has(b.parent));
  for (const b of bodies) {
    const ph = PLANET_PHYS[b.id];
    if (ph) Object.assign(b, { radius: ph.r, radiusEq: ph.req, radiusPolar: ph.rpol, gm: ph.gm });
    if (b.id === 'pluto') b.gm = PLUTO_GM; // SBDB has no mass for Pluto; needed for the Pluto–Charon barycentre
    if (IAU[b.id]) b.pole = IAU[b.id];
    else if (b.kind === 'moon') b.locked = true; // regular moons turn the same side to their planet
    if (TEXTURES.has(b.id)) b.texture = b.id;
    // The edges of the map, fitted to the edges of the B and A rings and the Encke gap in it (tests/rings.test.ts).
    if (b.id === 'saturn') b.rings = { inner: 69678, outer: 140978, texture: 'saturn-rings' };
  }
  await addWikipedia(bodies);
  await addWikidataSizes(bodies);
  for (const b of bodies) delete b.item;
  // Planets with moons of known mass: their tables give the system barycentre (see the viewer's position code).
  const data = {
    generated: new Date().toISOString().slice(0, 10),
    sources: {
      planets: 'https://ssd.jpl.nasa.gov/planets/approx_pos.html',
      moons: 'https://ssd.jpl.nasa.gov/sats/elem/',
      moonSizes: 'https://ssd.jpl.nasa.gov/sats/phys_par/',
      smallBodies: 'https://ssd-api.jpl.nasa.gov/doc/sbdb_query.html',
      rotation: 'IAU WGCCRE 2015 (Archinal et al. 2018)',
      links: 'https://en.wikipedia.org/ , https://www.wikidata.org/',
    },
    bodies,
  };
  writeJson(OUT, data, 'id');
  const count = k => bodies.filter(b => b.kind === k).length;
  console.log(`wrote ${bodies.length} bodies: ${count('planet')} planets, ${count('dwarf')} dwarf planets, ${count('moon')} moons,`,
    `${bodies.length - 1 - count('planet') - count('dwarf') - count('moon')} other small bodies;`,
    `${bodies.filter(b => !b.wiki).length} without article, ${bodies.filter(b => b.radius == null).length} without size`);
}
main().catch(e => { console.error(e); process.exit(1); });
