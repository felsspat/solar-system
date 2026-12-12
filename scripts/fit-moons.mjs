// Where the moons really are: fits the angles and rates of their mean orbits to JPL Horizons (2000–2031, one request per moon).
// → scripts/moon-fits.json, which build-data.mjs uses, and straight into src/data/bodies.json.
//   node scripts/fit-moons.mjs [id …]
// JPL's table of mean elements (sats/elem) is "not intended for ephemeris computation": its period is the anomalistic one for some
// planets and the sidereal one for others, and Saturn's angles count from another direction. Taken at their word, the moons of Mars,
// Saturn, Uranus and Neptune stood anywhere on their orbits. Shape, tilt and size of the orbits stay those of the table.
import fs from 'node:fs';
import path from 'node:path';
import { get, horizonsRows, horizonsUrl, ROOT, round, writeJson } from './lib.mjs';

const J2000 = 2451545, DEG = Math.PI / 180, EPS = 23.4392911 * DEG;
const file = path.join(ROOT, 'src/data/bodies.json'), fitsFile = path.join(ROOT, 'scripts/moon-fits.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8')), byId = new Map(data.bodies.map(b => [b.id, b]));
const fits = fs.existsSync(fitsFile) ? JSON.parse(fs.readFileSync(fitsFile, 'utf8')) : {};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.sqrt(dot(a, a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mul = (a, k) => a.map(x => x * k), ecl = ([x, y, z]) => [x, y * Math.cos(EPS) + z * Math.sin(EPS), z * Math.cos(EPS) - y * Math.sin(EPS)];
const wrap = x => x - 360 * Math.round(x / 360), mod = x => ((x % 360) + 360) % 360;

/** As planeFromPole and referencePlane in src/astro/orbit.ts. */
function basis(b) {
  const f = b.orbit.frame;
  if (f === 'ecliptic') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const { ra, dec } = f === 'equator' ? byId.get(b.parent).pole : f;
  const p = [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
  const n = cross([0, 0, 1], p), node = mul(n, 1 / len(n));
  return [node, cross(p, node), p].map(ecl);
}
function kepler(M, e) {
  let E = M;
  for (let k = 0; k < 60; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  return E;
}
function position(o, t) {
  const E = kepler((((o.M + o.n * t) % 360) + 360) % 360 * DEG, o.e), w = (o.peri + o.dperi * t) * DEG, O = (o.node + o.dnode * t) * DEG, i = o.i * DEG;
  const x = Math.cos(E) - o.e, y = Math.sqrt(1 - o.e * o.e) * Math.sin(E), r = Math.hypot(x, y), u = Math.atan2(y, x) + w;
  return [r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * Math.cos(i)), r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * Math.cos(i)), r * Math.sin(u) * Math.sin(i)];
}
/** Root mean square of the angle between fitted and true direction, degrees. */
const miss = (o, pts) => Math.sqrt(pts.reduce((s, p) => s + Math.acos(Math.min(1, dot(position(o, p.t), p.r) / len(position(o, p.t)) / len(p.r))) ** 2, 0) / pts.length) / DEG;

/** Start and rate of an angle that grows evenly: the rate (near one of the guesses) at which its values agree best. */
function line(ts, values, guesses, range) {
  const score = rate => { let c = 0, s = 0; ts.forEach((t, k) => { const x = (values[k] - rate * t) * DEG; c += Math.cos(x); s += Math.sin(x); }); return [Math.hypot(c, s) / ts.length, Math.atan2(s, c) / DEG]; };
  let best = [-1];
  for (const g of guesses) {
    const step = 360 / (ts[ts.length - 1] - ts[0]) / 10, n = Math.ceil(range(g) / step);
    for (let k = -n; k <= n; k++) { const [q, at] = score(g + k * step); if (q > best[0]) best = [q, at, g + k * step]; }
  }
  for (let h = 360 / (ts[ts.length - 1] - ts[0]) / 10; h > 1e-9; h /= 2) for (const r of [best[2] - h, best[2] + h]) { const [q, at] = score(r); if (q > best[0]) best = [q, at, r]; }
  return { at: best[1], rate: best[2], q: best[0] };
}

async function fit(b) {
  const o = { dperi: 0, dnode: 0, ...b.orbit }, planet = Math.floor(b.naif >= 10000 ? b.naif / 10000 : b.naif / 100) * 100 + 99;
  const rows = horizonsRows(await get(horizonsUrl(b.naif, `500@${planet}`, '2000-01-02', '2031-01-01', '37 d', 'VECTORS', 2), `hzfit_${b.naif}.txt`));
  if (!rows) throw new Error('no data');
  const gm = byId.get(b.parent).gm, shift = o.epoch - J2000;
  // Uranus turns backwards by the IAU's north pole, the moons' tilts count from the other one.
  const states = rows.map(r => r.slice(2, 8).map(Number)), turns = states.reduce((s, v) => s + dot(basis(b)[2], mul(cross(v.slice(0, 3), v.slice(3)), 1e-9)), 0);
  if (o.frame !== 'ecliptic' && Math.sign(turns) !== Math.sign(Math.cos(o.i * DEG))) {
    const { ra, dec } = o.frame === 'equator' ? byId.get(b.parent).pole : o.frame;
    o.frame = { ra: round((ra + 180) % 360), dec: -dec };
  }
  const B = basis({ ...b, orbit: o });
  const pts = rows.map((r, k) => { const v = states[k], at = a => B.map(x => dot(x, a)); return { t: +r[0] - J2000, r: at(v.slice(0, 3)), v: at(v.slice(3)) }; });
  const ts = pts.map(p => p.t), table = { ...o, M: o.M - o.n * shift, peri: o.peri - o.dperi * shift, node: o.node - o.dnode * shift };
  const hs = pts.map(p => { const h = cross(p.r, p.v); return mul(h, 1 / len(h)); });
  // Longitudes: measured in the reference plane to the node, then on in the orbit.
  const nodes = hs.map(h => Math.atan2(h[0], -h[1]) / DEG), retro = Math.cos(o.i * DEG) < 0;
  const node = o.i < 0.05 ? { at: 0, rate: 0 } : line(ts, nodes, [o.dnode, -o.dnode], g => Math.abs(g) * 0.2 + 1e-4);
  const from = k => { const O = (o.i < 0.05 ? 0 : node.at + node.rate * ts[k]) * DEG, X = [Math.cos(O), Math.sin(O), 0], Y = cross(hs[k], X); return a => Math.atan2(dot(a, Y), dot(a, X)) / DEG; };
  const apsis = pts.map((p, k) => { const e = cross(p.v, cross(p.r, p.v)).map((x, c) => x / gm - p.r[c] / len(p.r)); return from(k)(e); });
  const peri = o.e < 0.0015 ? { at: 0, rate: 0 } : line(ts, apsis, [o.dperi, -o.dperi, o.dperi - o.dnode, o.dperi + o.dnode], g => Math.abs(g) * 0.2 + 1e-4);
  const mean = pts.map((p, k) => { const f = (from(k)(p.r) - peri.at - peri.rate * p.t) * DEG, E = 2 * Math.atan(Math.sqrt((1 - o.e) / (1 + o.e)) * Math.tan(f / 2)); return (E - o.e * Math.sin(E)) / DEG; });
  const sum = o.dperi + (retro ? -1 : 1) * o.dnode, own = peri.rate + (retro ? -1 : 1) * node.rate;
  let M = line(ts, mean, [o.n, o.n - sum, o.n - own, o.n + sum, o.n - peri.rate], () => 0.02 + (o.n * o.n * (o.n > 300 ? 4e-4 : 6e-5)) / 360); // the table's period is rounded
  if (M.q < 0.8) M = line(ts, mean, [o.n], () => 4.8); // much too roughly for some: every rate that steps of 37 days can tell apart
  const out = { ...o, epoch: J2000, node: round(mod(node.at)), peri: round(mod(peri.at)), M: round(mod(M.at)), n: round(M.rate, 12), dperi: round(peri.rate), dnode: round(node.rate) };
  return { out, before: miss(table, pts), after: miss(out, pts) };
}

const wanted = process.argv.slice(2).filter(a => !a.startsWith('-'));
const moons = data.bodies.filter(b => b.kind === 'moon' && b.orbit && b.naif && b.id !== 'moon' && b.parent !== 'pluto' && (wanted.length ? wanted.includes(b.id) : true));
for (const b of moons) {
  try {
    const { out, before, after } = await fit(b);
    const better = after < before - 0.02;
    console.log(b.id.padEnd(14), String(b.orbit.frame === 'ecliptic' ? 'ecl' : 'pl'), before.toFixed(2).padStart(7), '→', after.toFixed(2).padStart(7), better ? '' : 'kept');
    if (better) fits[b.naif] = { ...(out.frame !== b.orbit.frame ? { frame: out.frame } : {}), epoch: out.epoch, node: out.node, peri: out.peri, M: out.M, n: out.n, dperi: out.dperi, dnode: out.dnode };
  } catch (e) { console.log(b.id, e.message.slice(0, 150)); }
}
if (!process.argv.includes('--try')) {
  for (const b of data.bodies) if (fits[b.naif]) Object.assign(b.orbit, fits[b.naif]);
  fs.writeFileSync(fitsFile, '{\n' + Object.entries(fits).map(([k, v]) => `"${k}": ${JSON.stringify(v)}`).join(',\n') + '\n}\n');
  writeJson(file, data, 'id');
}
