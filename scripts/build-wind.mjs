// The wind 10 m above the ground → public/data/wind.json, and that of the day before → public/data/wind-day.gz. Not in git: .github/workflows/pages.yml makes it anew with the clouds.
//   node scripts/build-wind.mjs
// Source: NOAA's Global Forecast System (GFS), half a degree, https://registry.opendata.aws/noaa-gfs-bdp-pds (public domain). Of the newest run
// the forecast for about the middle of the next three hours (the page is renewed every three hours), two pieces of one file (0.6 MB) read by
// range requests with the help of the file's index; the same for every three hours of the day before.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { decode } from './grib2.mjs';

const DATA = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'public', 'data');
const OUT = path.join(DATA, 'wind.json'), DAY = path.join(DATA, 'wind-day.gz');
const BUCKET = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const HOUR = 3600e3;
/** Stored as whole multiples of this, m/s, in one signed byte: up to ±63.5 m/s. */
const STEP = 0.5;

async function ask(url, range) {
  const r = await fetch(url, { signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'solar-system-viewer-data-build/0.1', ...(range ? { Range: `bytes=${range}` } : {}) } });
  if (!r.ok) throw Object.assign(new Error(`${r.status} for ${url}`), { status: r.status });
  return r;
}

/** The newest run whose forecast for `want` (ms) is there: { run, hour, url, index }. */
async function newest(want) {
  for (let run = Math.floor(Date.now() / (6 * HOUR)) * 6 * HOUR, tries = 0; tries < 5; tries++, run -= 6 * HOUR) {
    const hour = Math.max(0, Math.min(120, Math.round((want - run) / (3 * HOUR)) * 3));
    const d = new Date(run).toISOString(), hh = d.slice(11, 13);
    const url = `${BUCKET}/gfs.${d.slice(0, 10).replaceAll('-', '')}/${hh}/atmos/gfs.t${hh}z.pgrb2.0p50.f${String(hour).padStart(3, '0')}`;
    try {
      return { run, hour, url, index: await (await ask(`${url}.idx`)).text() };
    } catch (e) {
      if (e.status !== 404 && e.status !== 403) throw e;
    }
  }
  throw new Error('no run of the last day found');
}

/** One field of the file, by its name in the index (e.g. "UGRD:10 m above ground"). */
async function field(url, index, name) {
  const lines = index.trim().split('\n'), k = lines.findIndex(l => l.split(':').slice(3, 5).join(':') === name);
  if (k < 0) throw new Error(`${name} not in the index`);
  const from = +lines[k].split(':')[1], to = k + 1 < lines.length ? +lines[k + 1].split(':')[1] - 1 : '';
  return decode(new Uint8Array(await (await ask(url, `${from}-${to}`)).arrayBuffer()));
}

/** Both parts of the wind of one file → signed bytes (all u, then all v), checked. */
async function wind(url, index) {
  const [u, v] = [await field(url, index, 'UGRD:10 m above ground'), await field(url, index, 'VGRD:10 m above ground')];
  for (const f of [u, v]) {
    if (f.ni !== 720 || f.nj !== 361 || f.lat1 !== 90 || f.lon1 !== 0 || f.dLat !== -0.5 || f.dLon !== 0.5) throw new Error(`unexpected grid ${JSON.stringify({ ...f, values: undefined })}`);
  }
  const n = u.values.length, bytes = new Int8Array(2 * n);
  let top = 0, sum = 0;
  for (let k = 0; k < n; k++) {
    const s = Math.hypot(u.values[k], v.values[k]);
    if (!(s < 150)) throw new Error(`wind of ${s} m/s`);
    top = Math.max(top, s);
    sum += s;
    bytes[k] = Math.max(-127, Math.min(127, Math.round(u.values[k] / STEP)));
    bytes[n + k] = Math.max(-127, Math.min(127, Math.round(v.values[k] / STEP)));
  }
  // Too calm or too stormy on average: something was read wrongly.
  if (sum / n < 3 || sum / n > 15) throw new Error(`mean wind ${sum / n} m/s`);
  return { bytes, mean: sum / n, top };
}

const iso = ms => new Date(ms).toISOString();
const { run, hour, url, index } = await newest(Date.now() + 1.5 * HOUR);
const now = await wind(url, index);
const time = run + hour * HOUR;
console.log(`wind for ${iso(time)} (run ${iso(run)} + ${hour} h), mean ${now.mean.toFixed(1)} m/s, up to ${now.top.toFixed(0)} m/s`);

// The day before, for the clouds of 24 hours: every three hours from 27 hours ago to the time above, each from the run that began last before
// it (its analysis or three hours ahead), the newest ones from the newest run. All in one gzipped file, loaded only when the clouds play.
let day = null;
try {
  const times = [], parts = [];
  for (let t = Math.floor((Date.now() - 27 * HOUR) / (3 * HOUR)) * 3 * HOUR; t <= time; t += 3 * HOUR) {
    const from = Math.min(run, Math.floor(t / (6 * HOUR)) * 6 * HOUR), h = (t - from) / HOUR, d = iso(from);
    const file = `${BUCKET}/gfs.${d.slice(0, 10).replaceAll('-', '')}/${d.slice(11, 13)}/atmos/gfs.t${d.slice(11, 13)}z.pgrb2.0p50.f${String(h).padStart(3, '0')}`;
    parts.push((await wind(file, await (await ask(`${file}.idx`)).text())).bytes);
    times.push(iso(t));
  }
  const packed = zlib.gzipSync(Buffer.concat(parts.map(p => Buffer.from(p.buffer))), { level: 9 });
  fs.writeFileSync(DAY, packed);
  day = { file: path.basename(DAY), times };
  console.log(`and ${times.length} times from ${times[0]}, ${(packed.length / 1048576).toFixed(1)} MB`);
} catch (e) {
  fs.rmSync(DAY, { force: true });
  console.error(`no wind for the day before: ${e.message}`);
  process.exitCode = 2;
}
fs.writeFileSync(OUT, JSON.stringify({ time: iso(time), run: iso(run), width: 720, height: 361, step: STEP, grid: Buffer.from(now.bytes.buffer).toString('base64'), ...(day ? { day } : {}) }));
console.log(`${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
