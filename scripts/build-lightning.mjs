// Lightning over the Americas, Europe, Africa and the oceans beside them → public/data/lightning.json: every flash of the last 20 minutes, and for the moving
// clouds of the last 24 hours (scripts/build-clouds.mjs) those of 20 seconds out of every half hour. Not in git:
// .github/workflows/pages.yml makes it anew with the clouds.   node scripts/build-lightning.mjs
// Source: NOAA, Geostationary Lightning Mapper (GLM) on GOES-18 and GOES-19, one file per satellite and 20 seconds (240 files, 85 MB
// per run), free to use, https://registry.opendata.aws/noaa-goes. They see from New Zealand to West Africa, up to about 54° latitude.
// And EUMETSAT, Lightning Imager on Meteosat-12 (above 0° N 0° E), one file per ten minutes (63 files, 40 MB), CC BY 4.0; needs an account
// (scripts/eumetsat.mjs). Without it, or when it fails, the file holds the Americas only (no `meteosat` in it, and the page says so).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import h5 from 'h5wasm/node';
import { credentials, download, login, products } from './eumetsat.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(ROOT, '.cache', 'lightning');
const OUT = path.join(ROOT, 'public', 'data', 'lightning.json');
const MINUTES = 20, LATE = 3; // how much is taken; the files appear within a minute or so
const HALF = 1800e3, DAY = 60; // half hours: 24 hours, and as much as the clouds are older than now
const MIDDLE = -106; // halfway between the satellites (75.2° and 137.0° W): each counts on its own side, so no flash counts twice
const ATLANTIC = -38; // the same between GOES-19 and Meteosat; there both find equally many
const LI = 'EO:EUM:DAT:0691', LI_LATE = 60 * 60e3; // "LI Lightning Flashes"; older than that: something is wrong there
const BYTES = 8;
// Empty folder of its own for what is downloaded.
fs.rmSync(CACHE, { recursive: true, force: true });
fs.mkdirSync(CACHE, { recursive: true });

async function ask(url) {
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'solar-system-viewer-data-build/0.1' } });
      if (!r.ok) throw new Error(`${r.status} for ${url}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (k === 2) throw e;
      await new Promise(f => setTimeout(f, 2000 * (k + 1)));
    }
  }
}

let to = Math.floor(Date.now() / 60e3 - LATE) * 60e3, meteosat = null;
try {
  const who = credentials();
  if (!who) console.warn('Meteosat: no EUMETSAT_USER and EUMETSAT_PASSWORD, the Americas only');
  else {
    const list = (await products(LI, to - (DAY + 3) * HALF, to)).map(p => ({ ...p, url: p.files.find(f => /CHK-BODY.*\.nc$/.test(f.name))?.url })).filter(p => p.url);
    const last = list.at(-1);
    if (!last || Date.now() - last.to > LI_LATE) throw new Error('nothing new');
    meteosat = { list, token: await login(who) };
    to = last.to; // all satellites show the same minutes
  }
} catch (e) {
  failed(e);
}
/** Without Meteosat the Americas are still worth publishing; the exit code tells of it. */
function failed(e) {
  console.error(`Meteosat: ${e.message}`);
  process.exitCode = 2;
  meteosat = null;
}
const from = to - MINUTES * 60e3;
/** s20263471016200 in a file's name (year, day of the year, hour, minute, second, tenth) → ms */
const started = key => {
  const m = key.match(/_s(\d{4})(\d{3})(\d\d)(\d\d)(\d\d)\d_/);
  return m ? Date.UTC(+m[1], 0, +m[2], +m[3], +m[4], +m[5]) : NaN;
};
const folder = ms => {
  const d = new Date(ms), day = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400e3);
  return `GLM-L2-LCFA/${d.getUTCFullYear()}/${String(day).padStart(3, '0')}/${String(d.getUTCHours()).padStart(2, '0')}/`;
};

await h5.ready;
/** Flashes of a file: { lat, lon, at (ms), energy (J), area (km²) }. */
function read(file, start) {
  const f = new h5.File(file, 'r');
  try {
    const column = name => {
      const d = f.get(name), a = k => Number(d.attrs[k]?.value ?? NaN), v = d.value;
      // Written as signed, meant as unsigned.
      return d.attrs.scale_factor ? Array.from(v, x => (x & 0xffff) * a('scale_factor') + (a('add_offset') || 0)) : v;
    };
    if (!f.get('flash_lat').shape[0]) return [];
    const [lat, lon, at, energy, area] = ['flash_lat', 'flash_lon', 'flash_time_offset_of_first_event', 'flash_energy', 'flash_area'].map(column);
    const good = f.get('flash_quality_flag').value;
    return Array.from(lat, (_, k) => ({ lat: lat[k], lon: lon[k], at: start + at[k] * 1000, energy: energy[k], area: area[k] / 1e6, good: good[k] === 0 }))
      .filter(x => x.good && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180);
  } finally {
    f.close();
  }
}

/** The same of a file of Meteosat's. It has radiance and pixels instead of energy and area: both are scaled so that the middle flash is like GOES'. */
function readMeteosat(file) {
  const f = new h5.File(file, 'r');
  try {
    const raw = n => f.get(n).value, scale = n => Number(f.get(n).attrs.scale_factor.value);
    const [lat, lon, at, light, pixels, events] = ['latitude', 'longitude', 'flash_time', 'radiance', 'flash_footprint', 'number_of_events'].map(raw);
    const a = scale('latitude'), b = scale('longitude'), rad = Math.PI / 180;
    return Array.from(lat, (v, k) => {
      const la = v * a, lo = lon[k] * b;
      // 4.5 km wide below the satellite, longer the more slantwise it looks.
      const area = (pixels[k] * 4.5 ** 2) / Math.max(0.25, Math.cos(la * rad) * Math.cos(lo * rad));
      return { lat: la, lon: lo, at: Date.UTC(2000, 0, 1) + at[k] * 1000, energy: light[k] * 3.8e-16, area, good: events[k] >= 3 && light[k] !== 65535 };
    }).filter(x => x.good && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 90);
  } finally {
    f.close();
  }
}

/** Eight bytes each (see src/astro/lightning.ts): latitude, longitude, time; energy on a logarithmic scale, radius in km. */
function pack(list, from, to) {
  const inside = list.filter(x => x.at >= from && x.at < to).sort((a, b) => a.at - b.at);
  const data = Buffer.alloc(inside.length * BYTES), byte = v => Math.max(0, Math.min(255, Math.round(v)));
  inside.forEach((x, k) => {
    const o = k * BYTES;
    data.writeInt16LE(Math.round((x.lat / 90) * 32767), o);
    data.writeInt16LE(Math.round((x.lon / 180) * 32767), o + 2);
    data.writeUInt16LE(Math.floor(((x.at - from) / (to - from)) * 65536), o + 4);
    data[o + 6] = byte(((Math.log10(Math.max(x.energy, 1e-16)) + 14) / 3) * 255); // 1e-14 … 1e-11 J at the satellite
    data[o + 7] = byte(Math.sqrt(x.area / Math.PI));
  });
  return { count: inside.length, from: new Date(from).toISOString(), to: new Date(to).toISOString(), flashes: data.toString('base64') };
}

const flashes = [], day = [];
/** Spread over the half hour h, else the whole Earth would light up in one beat. */
const spread = (list, h) => list.map((x, k) => ({ ...x, at: h + ((k * 0.618034) % 1) * HALF }));
const dayTo = Math.floor(to / HALF) * HALF, dayFrom = dayTo - DAY * HALF;
for (const [sat, mine] of [[18, lon => lon < MIDDLE || lon > 90], [19, lon => lon >= MIDDLE && lon <= 90]]) {
  const bucket = `https://noaa-goes${sat}.s3.amazonaws.com`, keys = [];
  for (const dir of new Set([folder(from), folder(to)])) {
    const list = (await ask(`${bucket}/?list-type=2&prefix=${dir}`)).toString();
    keys.push(...[...list.matchAll(/<Key>([^<]+\.nc)<\/Key>/g)].map(m => m[1]).filter(k => started(k) >= from - 20e3 && started(k) < to));
  }
  // Half of them missing: a gap would look like calm weather.
  if (keys.length < MINUTES * 3 * 0.8) throw new Error(`GOES-${sat}: only ${keys.length} of ${MINUTES * 3} files`);
  let n = 0, lost = 0;
  // Of every half hour the first file.
  for (let h = dayFrom; h < dayTo; h += HALF) {
    const name = folder(h) + `OR_GLM-L2-LCFA_G${sat}_s${folder(h).replace(/\D/g, '').slice(1)}${String(new Date(h).getUTCMinutes()).padStart(2, '0')}`;
    try {
      const key = (await ask(`${bucket}/?list-type=2&max-keys=1&prefix=${name}`)).toString().match(/<Key>([^<]+\.nc)<\/Key>/)?.[1];
      if (!key) continue;
      const file = path.join(CACHE, `${sat}-day.nc`);
      fs.writeFileSync(file, await ask(`${bucket}/${key}`));
      day.push(...spread(read(file, h).filter(x => mine(x.lon)), h));
    } catch (e) {
      console.warn(String(e));
    }
  }
  const queue = [...keys];
  await Promise.all(Array.from({ length: 4 }, async (_, w) => {
    const file = path.join(CACHE, `${sat}-${w}.nc`);
    for (let key; (key = queue.shift());) {
      try {
        fs.writeFileSync(file, await ask(`${bucket}/${key}`));
        for (const x of read(file, started(key))) if (mine(x.lon)) { flashes.push(x); n++; }
      } catch (e) {
        lost++;
        console.warn(String(e));
      }
    }
  }));
  if (lost > keys.length * 0.2) throw new Error(`GOES-${sat}: ${lost} of ${keys.length} files could not be read`);
  console.log(`GOES-${sat}: ${n} flashes in ${keys.length - lost} files`);
}
if (meteosat) {
  // Kept apart until all is read: half of Africa would be wrong.
  const seen = [], hours = [], file = path.join(CACHE, 'meteosat.nc');
  let lost = 0;
  const load = async p => {
    for (let k = 0; ; k++) {
      try {
        fs.writeFileSync(file, await download(p.url, meteosat.token));
        return readMeteosat(file).filter(x => x.lon > ATLANTIC);
      } catch (e) {
        if (k === 2) throw e;
        await new Promise(f => setTimeout(f, 3000 * (k + 1)));
      }
    }
  };
  try {
    const recent = meteosat.list.filter(p => p.to > from && p.from < to);
    if (recent.length < MINUTES / 10) throw new Error(`only ${recent.length} files`);
    for (const p of recent) for (const x of await load(p)) seen.push(x);
    for (let h = dayFrom; h < dayTo; h += HALF) {
      // As much as a file of GOES: the first 20 seconds of the half hour (the files begin some seconds later).
      const p = meteosat.list.find(x => Math.abs(x.from - h) < 60e3);
      try {
        if (!p) throw new Error(`no file for ${new Date(h).toISOString()}`);
        hours.push(...spread((await load(p)).filter(x => x.at >= p.from && x.at < p.from + 20e3), h));
      } catch (e) {
        if (++lost > DAY * 0.2) throw e;
        console.warn(`Meteosat: ${e.message}`);
      }
    }
    // Now GOES-19 ends where Meteosat begins.
    for (const [list, more] of [[flashes, seen], [day, hours]]) {
      const west = list.filter(x => x.lon <= ATLANTIC || x.lon > 90);
      list.length = 0;
      for (const x of west) list.push(x);
      for (const x of more) list.push(x);
    }
    console.log(`Meteosat: ${seen.length} flashes in ${recent.length} files, ${hours.length} of the day`);
  } catch (e) {
    failed(e);
  }
}
fs.rmSync(CACHE, { recursive: true, force: true });

const now = pack(flashes, from, to), hours = pack(day, dayFrom, dayTo);
if (now.count < 300) throw new Error(`only ${now.count} flashes`);
fs.writeFileSync(OUT, JSON.stringify({ ...now, ...(meteosat && { meteosat: true }), day: hours }));
console.log(`${now.count} flashes ${now.from} – ${now.to}, ${hours.count} since ${hours.from}, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
