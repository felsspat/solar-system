#!/usr/bin/env node
// Builds public/data/stars.json: the stars around the Sun and every known exoplanet. Runs once by hand, the result is in
// git and the page loads it from its own site (no requests to the catalogues from the browser):
//   node scripts/build-stars.mjs [--fresh]
//
// Sources (see CREDITS.md):
//   stars      – HYG database v4.1 (David Nash, astronexus, CC BY-SA 4.0), github.com/astronexus/HYG-Database
//   exoplanets – NASA Exoplanet Archive, "Planetary Systems Composite Parameters" (pscomppars), via its TAP service
//   links      – Wikipedia (English article and German language link)
import path from 'node:path';
import { ROOT, get, num, round, findArticles, wikiLink, writeJson, csv } from './lib.mjs';

const OUT = path.join(ROOT, 'public/data/stars.json');
const PC_LY = 3.261563777;
const OBLIQUITY = 23.4392911 * Math.PI / 180; // J2000, equatorial → ecliptic
// Which HYG stars: everything the naked eye sees, and every star closer than this.
const MAX_MAG = 6.5;
const NEAR_PC = 20;

const GREEK = { Alp: 'Alpha', Bet: 'Beta', Gam: 'Gamma', Del: 'Delta', Eps: 'Epsilon', Zet: 'Zeta', Eta: 'Eta', The: 'Theta',
  Iot: 'Iota', Kap: 'Kappa', Lam: 'Lambda', Mu: 'Mu', Nu: 'Nu', Xi: 'Xi', Omi: 'Omicron', Pi: 'Pi', Rho: 'Rho', Sig: 'Sigma',
  Tau: 'Tau', Ups: 'Upsilon', Phi: 'Phi', Chi: 'Chi', Psi: 'Psi', Ome: 'Omega' };
const CON = { And: 'Andromedae', Ant: 'Antliae', Aps: 'Apodis', Aqr: 'Aquarii', Aql: 'Aquilae', Ara: 'Arae', Ari: 'Arietis',
  Aur: 'Aurigae', Boo: 'Boötis', Cae: 'Caeli', Cam: 'Camelopardalis', Cnc: 'Cancri', CVn: 'Canum Venaticorum',
  CMa: 'Canis Majoris', CMi: 'Canis Minoris', Cap: 'Capricorni', Car: 'Carinae', Cas: 'Cassiopeiae', Cen: 'Centauri',
  Cep: 'Cephei', Cet: 'Ceti', Cha: 'Chamaeleontis', Cir: 'Circini', Col: 'Columbae', Com: 'Comae Berenices',
  CrA: 'Coronae Australis', CrB: 'Coronae Borealis', Crv: 'Corvi', Crt: 'Crateris', Cru: 'Crucis', Cyg: 'Cygni',
  Del: 'Delphini', Dor: 'Doradus', Dra: 'Draconis', Equ: 'Equulei', Eri: 'Eridani', For: 'Fornacis', Gem: 'Geminorum',
  Gru: 'Gruis', Her: 'Herculis', Hor: 'Horologii', Hya: 'Hydrae', Hyi: 'Hydri', Ind: 'Indi', Lac: 'Lacertae', Leo: 'Leonis',
  LMi: 'Leonis Minoris', Lep: 'Leporis', Lib: 'Librae', Lup: 'Lupi', Lyn: 'Lyncis', Lyr: 'Lyrae', Men: 'Mensae',
  Mic: 'Microscopii', Mon: 'Monocerotis', Mus: 'Muscae', Nor: 'Normae', Oct: 'Octantis', Oph: 'Ophiuchi', Ori: 'Orionis',
  Pav: 'Pavonis', Peg: 'Pegasi', Per: 'Persei', Phe: 'Phoenicis', Pic: 'Pictoris', Psc: 'Piscium', PsA: 'Piscis Austrini',
  Pup: 'Puppis', Pyx: 'Pyxidis', Ret: 'Reticuli', Sge: 'Sagittae', Sgr: 'Sagittarii', Sco: 'Scorpii', Scl: 'Sculptoris',
  Sct: 'Scuti', Ser: 'Serpentis', Sex: 'Sextantis', Tau: 'Tauri', Tel: 'Telescopii', Tri: 'Trianguli',
  TrA: 'Trianguli Australis', Tuc: 'Tucanae', UMa: 'Ursae Majoris', UMi: 'Ursae Minoris', Vel: 'Velorum', Vir: 'Virginis',
  Vol: 'Volantis', Vul: 'Vulpeculae' };

const EXOPLANET_QUERY = `SELECT ?plEn ?plDe ?hostEn ?hostDe ?label (GROUP_CONCAT(DISTINCT ?alias; separator="|") AS ?aliases) WHERE {
  ?pl wdt:P31 wd:Q44559 .
  ?a schema:about ?pl; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?plEn .
  OPTIONAL { ?pl rdfs:label ?label FILTER(lang(?label) = "en") }
  OPTIONAL { ?pl skos:altLabel ?alias FILTER(lang(?alias) = "en") }
  OPTIONAL { ?b schema:about ?pl; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?plDe . }
  OPTIONAL { ?pl wdt:P397 ?h . ?c schema:about ?h; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?hostEn .
    OPTIONAL { ?d schema:about ?h; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?hostDe . } }
} GROUP BY ?plEn ?plDe ?hostEn ?hostDe ?label`;

// The archive abbreviates ("eps Eri b", "Proxima Cen b"); Wikipedia spells out ("Epsilon Eridani b"). Compare spelled out.
const GREEK_SHORT = { alf: 'alpha', alp: 'alpha', bet: 'beta', gam: 'gamma', del: 'delta', eps: 'epsilon', zet: 'zeta',
  tet: 'theta', the: 'theta', iot: 'iota', kap: 'kappa', lam: 'lambda', ksi: 'xi', omi: 'omicron', sig: 'sigma',
  ups: 'upsilon', ome: 'omega' };
function nameKey(name) {
  return name.split(/\s+/).map(w => {
    const lw = w.toLowerCase();
    if (GREEK_SHORT[lw]) return GREEK_SHORT[lw];
    const con = Object.keys(CON).find(k => k.toLowerCase() === lw && w.length === 3);
    return con ? CON[con] : w;
  }).join('').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}


/** Equatorial (ICRF) unit vector from RA/Dec in degrees, turned into the ecliptic frame the viewer uses. */
function eclipticFromEquatorial(x, y, z) {
  const c = Math.cos(OBLIQUITY), s = Math.sin(OBLIQUITY);
  return [x, c * y + s * z, -s * y + c * z];
}
function fromRaDec(raDeg, decDeg, dist) {
  const ra = raDeg * Math.PI / 180, dec = decDeg * Math.PI / 180;
  return eclipticFromEquatorial(dist * Math.cos(dec) * Math.cos(ra), dist * Math.cos(dec) * Math.sin(ra), dist * Math.sin(dec));
}
// B−V colour index from effective temperature (Ballesteros 2012, inverted).
function bvFromTeff(t) {
  if (!t) return null;
  const a = 0.92, b = 1.7, c = 0.62; // T = 4600 (1/(a·BV+b) + 1/(a·BV+c))
  let lo = -0.4, hi = 2.0;
  for (let k = 0; k < 40; k++) {
    const m = (lo + hi) / 2;
    const tm = 4600 * (1 / (a * m + b) + 1 / (a * m + c));
    if (tm > t) lo = m; else hi = m;
  }
  return round((lo + hi) / 2, 3);
}

function hygName(r) {
  if (r.proper) return r.proper;
  const con = CON[r.con] ?? r.con;
  if (r.bayer) {
    const [g, n] = r.bayer.split('-');
    return `${GREEK[g] ?? g}${n ? ' ' + n : ''} ${con}`;
  }
  if (r.flam) return `${r.flam} ${con}`;
  if (r.gl) return r.gl.replace(/^Gl /, 'Gliese ').replace(/^GJ /, 'GJ ');
  if (r.hd) return `HD ${r.hd}`;
  if (r.hip) return `HIP ${r.hip}`;
  return null;
}

async function main() {
  const hyg = csv(await get('https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv', 'hygdata_v41.csv'));
  const planetsCsv = await get('https://exoplanetarchive.ipac.caltech.edu/TAP/sync?format=csv&query=' + encodeURIComponent(
    'select pl_name,hostname,hip_name,hd_name,sy_snum,sy_pnum,sy_dist,ra,dec,sy_vmag,st_spectype,st_teff,st_rad,st_mass,' +
    'pl_orbsmax,pl_orbper,pl_orbeccen,pl_orbincl,pl_rade,pl_bmasse,pl_eqt,disc_year,discoverymethod from pscomppars'),
  'exoplanets.csv');
  const planets = csv(planetsCsv);

  // Hosts by Hipparcos number, so planets attach to the HYG star (better position and colour).
  const hostByHip = new Map();
  for (const p of planets) {
    const hip = p.hip_name?.match(/HIP (\d+)/)?.[1];
    if (hip) hostByHip.set(hip, p.hostname);
  }
  const stars = [];
  const starByHost = new Map();
  for (const r of hyg) {
    const dist = num(r.dist);
    if (r.proper === 'Sol' || !dist || dist >= 100000) continue;
    const host = r.hip ? hostByHip.get(r.hip) : undefined;
    if (!(num(r.mag) <= MAX_MAG || dist <= NEAR_PC || host)) continue;
    const p = eclipticFromEquatorial(num(r.x) * PC_LY, num(r.y) * PC_LY, num(r.z) * PC_LY);
    const s = {
      // Proper name, else Bayer/Flamsteed ("Tau Ceti"), else the archive's host name ("TOI-700"), else a catalogue number.
      name: r.proper || (r.bayer || r.flam ? hygName(r) : null) || host || hygName(r), host, proper: r.proper || undefined, hip: r.hip ? +r.hip : undefined, spect: r.spect || undefined,
      pos: p.map(v => round(v, 7)), absmag: num(r.absmag), ci: num(r.ci),
    };
    if (host && starByHost.has(host)) continue; // two HYG rows for one host: keep the first
    stars.push(s);
    if (host) starByHost.set(host, s);
  }
  // Hosts not in HYG: from the archive's own coordinates.
  for (const p of planets) {
    if (starByHost.has(p.hostname)) continue;
    const dpc = num(p.sy_dist);
    if (!dpc) continue;
    const v = num(p.sy_vmag);
    const s = {
      name: p.hostname, host: p.hostname, spect: p.st_spectype || undefined, pos: fromRaDec(num(p.ra), num(p.dec), dpc * PC_LY).map(x => round(x, 7)),
      absmag: v != null ? round(v - 5 * Math.log10(dpc / 10), 4) : null, ci: bvFromTeff(num(p.st_teff)),
    };
    stars.push(s);
    starByHost.set(p.hostname, s);
  }
  for (const p of planets) {
    const s = starByHost.get(p.hostname);
    if (!s) continue;
    if (!s.planets) Object.assign(s, { teff: num(p.st_teff), radius: num(p.st_rad), mass: num(p.st_mass), planets: [] });
    s.planets.push({
      name: p.pl_name, a: num(p.pl_orbsmax), period: num(p.pl_orbper), e: num(p.pl_orbeccen), i: num(p.pl_orbincl),
      radius: num(p.pl_rade), mass: num(p.pl_bmasse), teq: num(p.pl_eqt), year: num(p.disc_year), method: p.discoverymethod,
    });
  }
  for (const s of stars) s.planets?.sort((a, b) => (a.a ?? 1e9) - (b.a ?? 1e9));

  // Wikipedia: one Wikidata query gives every exoplanet with an English article and its host star's article.
  const wdJson = JSON.parse(await get('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(EXOPLANET_QUERY),
    'wikidata_exoplanets.json'));
  const planetArticle = new Map();
  for (const b of wdJson.results.bindings) {
    const r = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value]));
    for (const n of [r.plEn, r.label, ...(r.aliases ? r.aliases.split('|') : [])]) if (n && !planetArticle.has(nameKey(n))) planetArticle.set(nameKey(n), r);
  }
  const allPlanets = stars.flatMap(s => s.planets ?? []);
  let planetLinks = 0;
  for (const s of stars) for (const p of s.planets ?? []) {
    const r = planetArticle.get(nameKey(p.name));
    if (!r) continue;
    p.wiki = { en: r.plEn, ...(r.plDe ? { de: r.plDe } : {}) };
    planetLinks++;
    if (r.hostEn && !s.wiki) s.wiki = { en: r.hostEn, ...(r.hostDe ? { de: r.hostDe } : {}) };
  }
  // Named and near stars without a link yet: ask Wikipedia (few requests).
  const named = stars.filter(s => !s.wiki && (s.proper || Math.hypot(...s.pos) < NEAR_PC * PC_LY));
  const starHits = await findArticles(named, s => [s.name, `${s.name} (star)`, s.proper && s.proper !== s.name ? s.proper : null], 3);
  for (const [s, hit] of starHits) if (!hit.fragment) s.wiki = wikiLink(hit);

  // Compact: drop empty fields.
  const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const out = stars.map(s => ({ ...clean(s), planets: s.planets?.map(clean) })).map(clean);
  out.sort((a, b) => Math.hypot(...a.pos) - Math.hypot(...b.pos));
  writeJson(OUT, {
    generated: new Date().toISOString().slice(0, 10),
    units: 'pos: light years, ecliptic J2000 (x to the vernal equinox, z to ecliptic north); planet a: AU, period: days, radius: Earth radii, mass: Earth masses; star radius/mass: solar units',
    sources: {
      stars: 'HYG database v4.1, David Nash (astronexus), CC BY-SA 4.0, https://github.com/astronexus/HYG-Database',
      exoplanets: 'NASA Exoplanet Archive, Planetary Systems Composite Parameters, https://exoplanetarchive.ipac.caltech.edu/',
    },
    stars: out,
  }, 'name');
  const withPlanets = out.filter(s => s.planets);
  console.log(`wrote ${out.length} stars, ${withPlanets.length} with ${allPlanets.length} planets;`,
    `${stars.filter(s => s.wiki).length} star articles, ${planetLinks} planet articles`);
}
main().catch(e => { console.error(e); process.exit(1); });
