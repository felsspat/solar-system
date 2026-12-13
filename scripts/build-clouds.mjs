// The real clouds of the last hours → public/data/clouds.jpg (like earth-clouds.jpg: white = cloud, whole Earth) and
// public/data/clouds.json (when the picture was taken), and the 24 hours before as public/data/clouds/<hour>.jpg. Not in git: .github/workflows/pages.yml makes them anew every few hours.
//   node scripts/build-clouds.mjs
// Source: NOAA GMGSI, the infrared pictures of five weather satellites put together every hour (72.7° N to 72.7° S, 8 km),
// free to use, https://registry.opendata.aws/noaa-gmgsi. Three files of 7 MB per run (60 the first time), kept in .cache/clouds.
//
// Infrared shows temperature: high clouds are cold. So is the ground in a Siberian winter; what counts is therefore how much
// colder a place is than its warmest of the last days at the same hour (a place is seldom under cloud all these days).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import h5 from 'h5wasm/node';
import sharp from 'sharp';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(ROOT, '.cache', 'clouds');
const OUT = path.join(ROOT, 'public', 'data');
const BUCKET = 'https://noaa-gmgsi-pds.s3.amazonaws.com';
const RESULT = ['clouds.jpg', 'clouds.json', 'clouds.cover.json', 'clouds'];
const DAYS = 8; // for the clear sky, today included
const W = 4096, H = 2048;
const FADE = [58, 70]; // degrees of latitude over which the satellites' view gives way to the general cloud map
fs.mkdirSync(CACHE, { recursive: true });

const hour = ms => new Date(ms).toISOString().slice(0, 13).replace(/[-T]/g, '/'); // 2026/12/12/15

async function ask(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'solar-system-viewer-data-build/0.1' } });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r;
}

/** Temperature (°C) of an hour on our map (equirectangular, rows between the data's edges, else NaN); null if there is no file. */
async function picture(ms) {
  const name = hour(ms).replaceAll('/', '-');
  const kept = path.join(CACHE, `${name}.gz`);
  if (!fs.existsSync(kept)) {
    const list = await (await ask(`${BUCKET}/?list-type=2&prefix=GMGSI_LW/${hour(ms)}/`)).text();
    const key = [...list.matchAll(/<Key>([^<]+\.nc)<\/Key>/g)].pop()?.[1];
    if (!key) return null;
    const file = path.join(CACHE, 'now.nc');
    fs.writeFileSync(file, Buffer.from(await (await ask(`${BUCKET}/${key}`)).arrayBuffer()));
    fs.writeFileSync(kept, zlib.gzipSync(read(file)));
  }
  return zlib.gunzipSync(fs.readFileSync(kept));
}

/** The file's grid (Mercator: rows closer together near the equator) → our map, 8 bits as in the file; 0 = nothing. */
function read(file) {
  const f = new h5.File(file, 'r');
  const data = f.get('data'), [, rows, cols] = data.shape;
  const v = data.value, lat = f.get('lat').value, lon = f.get('lon').value;
  f.close();
  const out = Buffer.alloc(W * H);
  const lon0 = lon[0] > 179 ? lon[0] - 360 : lon[0], step = 360 / cols; // the first column is 180°, written as +180
  for (let y = 0, r = 0; y < H; y++) {
    const la = 90 - ((y + 0.5) * 180) / H;
    if (la > lat[0] || la < lat[(rows - 1) * cols]) continue;
    while (r < rows - 2 && lat[(r + 1) * cols] > la) r++;
    const top = lat[r * cols], share = top === lat[(r + 1) * cols] ? 0 : (top - la) / (top - lat[(r + 1) * cols]);
    for (let x = 0; x < W; x++) {
      const c = (((-180 + ((x + 0.5) * 360) / W - lon0) / step) + cols) % cols;
      const c0 = Math.floor(c), c1 = (c0 + 1) % cols, s = c - c0;
      const a = v[r * cols + c0], b = v[r * cols + c1], d = v[(r + 1) * cols + c0], e = v[(r + 1) * cols + c1];
      const value = Math.min(a, b, d, e) < 0 ? 0 : (a * (1 - s) + b * s) * (1 - share) + (d * (1 - s) + e * s) * share;
      out[y * W + x] = Number.isFinite(value) ? Math.round(value) : 0;
    }
  }
  return out;
}

/** The file's numbers are grey values of the weather services: bright = cold. → °C */
const CELSIUS = Float32Array.from({ length: 256 }, (_, c) => (c <= 176 ? 330 - c / 2 : 418 - c) - 273.15);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

await h5.ready;
// The newest picture there is (it appears about 40 minutes later). Only 0, 3, 6 … 21 h: so the pictures of the days before are
// mostly here already.
const STEP = 3 * 3600e3;
let when = Math.floor(Date.now() / STEP) * STEP, now = null;
try {
  for (let k = 0; k < 4 && !(now = await picture(when)); k++) when -= STEP;
  if (!now) throw new Error('no picture of the last hours');
} catch (e) {
  // The last map made will do; the page itself stops showing it once it is a day old.
  console.log(`::warning::no new clouds: ${e}`);
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of RESULT) if (fs.existsSync(path.join(CACHE, 'last', f))) fs.cpSync(path.join(CACHE, 'last', f), path.join(OUT, f), { recursive: true });
  process.exit(0);
}

/** Keeps the warmest (smallest number) of two pictures in the first. */
function warmer(a, b) {
  for (let k = 0; k < a.length; k++) if (b[k] && (!a[k] || b[k] < a[k])) a[k] = b[k];
}
const quiet = e => { console.warn(String(e)); return null; };

/** Clouds (white) from a picture and the clear sky's temperature, on a map w × h; general: the map for the polar regions. */
function clouds(seen, clear, general, w, h) {
  const out = Buffer.alloc(w * h);
  let covered = 0, area = 0;
  for (let y = 0; y < h; y++) {
    const la = Math.abs(90 - ((y + 0.5) * 180) / h), real = 1 - smooth(...FADE, la), weight = Math.cos((la * Math.PI) / 180);
    const cold = 1 - smooth(45, 60, la);
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      let cloud = 0;
      if (real > 0 && seen[k]) {
        const t = CELSIUS[seen[k]], colder = CELSIUS[clear[k] || seen[k]] - t;
        // Colder than the clear ground; and whatever is colder than −45 °C between the polar circles is cloud in any case.
        cloud = Math.max(smooth(3, 38, colder) ** 0.7, (1 - smooth(-60, -35, t)) * cold) * 0.95;
        area += weight;
        if (cloud > 0.3) covered += weight;
      }
      out[k] = Math.round(255 * cloud * real + general[k] * (1 - real));
    }
  }
  return { out, covered: covered / area };
}
const jpeg = (data, w, h, quality, file) =>
  sharp(data, { raw: { width: w, height: h, channels: 1 } }).jpeg({ quality, mozjpeg: true }).toFile(path.join(OUT, file));
const generalMap = (w, h) => sharp(path.join(ROOT, 'public/textures/earth-clouds.jpg')).resize(w, h).greyscale().raw().toBuffer();

// ---------- the newest picture, in full size ----------
fs.mkdirSync(path.join(OUT, 'clouds'), { recursive: true });
const warmest = Buffer.from(now);
let days = 1;
for (let d = 1; d < DAYS; d++) {
  const p = await picture(when - d * 86400e3).catch(quiet);
  if (p) { days++; warmer(warmest, p); }
}
const { out, covered } = clouds(now, warmest, await generalMap(W, H), W, H);
await jpeg(out, W, H, 80, 'clouds.jpg');

// ---------- how cloudy it is where (for "Tonight in the sky"): one digit for every half degree, as far as the satellites see well ----------
const STEPS = 2, TO = FADE[0]; // cells per degree, latitude
const rows = [];
for (let r = 0; r < 2 * TO * STEPS; r++) {
  let row = '';
  const y0 = Math.round(((90 - TO + r / STEPS) / 180) * H), y1 = Math.round(((90 - TO + (r + 1) / STEPS) / 180) * H);
  for (let c = 0; c < 360 * STEPS; c++) {
    const x0 = Math.round((c / (360 * STEPS)) * W), x1 = Math.round(((c + 1) / (360 * STEPS)) * W);
    let sum = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (now[y * W + x]) { sum += out[y * W + x]; n++; }
    row += n ? Math.min(9, Math.floor((sum / n / 255) * 10)) : '-';
  }
  rows.push(row);
}
fs.writeFileSync(path.join(OUT, 'clouds.cover.json'), JSON.stringify({ time: new Date(when).toISOString(), to: TO, perDegree: STEPS, rows }) + '\n');

// ---------- the last 24 hours, one picture an hour, in half the size: to see the clouds move ----------
const w = W / 2, h = H / 2;
/** Half the size: the mean of four, leaving out what is empty. */
function half(p) {
  const o = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (const k of [2 * y * W + 2 * x, 2 * y * W + 2 * x + 1, (2 * y + 1) * W + 2 * x, (2 * y + 1) * W + 2 * x + 1]) if (p[k]) { sum += p[k]; n++; }
    o[y * w + x] = n ? Math.round(sum / n) : 0;
  }
  return o;
}
const frames = [];
try {
  // Clear sky at 0, 3, 6 … 21 h; in between it is mixed.
  const clear = new Map();
  for (let s = 0; s < 8; s++) {
    let c = null;
    for (let d = 0; d < DAYS; d++) {
      const p = await picture(when - s * STEP - d * 86400e3).catch(quiet);
      if (!p) continue;
      if (c) warmer(c, half(p));
      else c = half(p);
    }
    if (c) clear.set(new Date(when - s * STEP).getUTCHours(), c);
  }
  const general = await generalMap(w, h);
  for (let k = 24; k >= 0; k--) {
    const ms = when - k * 3600e3, hr = new Date(ms).getUTCHours(), lo = hr - (hr % 3), share = (hr % 3) / 3;
    const p = await picture(ms).catch(quiet), a = clear.get(lo), b = clear.get((lo + 3) % 24);
    if (!p || !a || !b) continue;
    const c = Buffer.alloc(w * h);
    for (let n = 0; n < c.length; n++) c[n] = a[n] && b[n] ? Math.round(a[n] * (1 - share) + b[n] * share) : a[n] || b[n];
    const name = `${hour(ms).replaceAll('/', '-')}.jpg`;
    await jpeg(clouds(half(p), c, general, w, h).out, w, h, 72, `clouds/${name}`);
    frames.push(new Date(ms).toISOString());
  }
} catch (e) {
  console.log(`::warning::no moving clouds: ${e}`); // the newest picture is there all the same
}
for (const f of fs.readdirSync(path.join(OUT, 'clouds'))) if (!frames.some(t => f === `${t.slice(0, 13).replace('T', '-')}.jpg`)) fs.unlinkSync(path.join(OUT, 'clouds', f));
fs.writeFileSync(path.join(OUT, 'clouds.json'), JSON.stringify({ time: new Date(when).toISOString(), days, frames }) + '\n');

// ---------- keep the result for a day without pictures, and drop what is too old to be compared with ----------
fs.rmSync(path.join(CACHE, 'last'), { recursive: true, force: true });
for (const f of RESULT) fs.cpSync(path.join(OUT, f), path.join(CACHE, 'last', f), { recursive: true });
for (const f of fs.readdirSync(CACHE)) {
  if (!f.endsWith('.gz')) continue;
  const at = Date.parse(`${f.slice(0, 10)}T${f.slice(11, 13)}:00:00Z`);
  if (at < when - (+f.slice(11, 13) % 3 ? 1.1 : DAYS + 0.1) * 86400e3) fs.unlinkSync(path.join(CACHE, f));
}
fs.rmSync(path.join(CACHE, 'now.nc'), { force: true });
console.log(`clouds of ${new Date(when).toISOString()}, compared with ${days} days, ${(100 * covered).toFixed(0)} % covered, ${frames.length} pictures of the last 24 hours`);
