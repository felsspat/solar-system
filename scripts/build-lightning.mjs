// Lightning over the Americas and the oceans beside them → public/data/lightning.json: every flash of the last 20 minutes, and for the moving
// clouds of the last 24 hours (scripts/build-clouds.mjs) those of 20 seconds out of every half hour. Not in git:
// .github/workflows/pages.yml makes it anew with the clouds.   node scripts/build-lightning.mjs
// Source: NOAA, Geostationary Lightning Mapper (GLM) on GOES-18 and GOES-19, one file per satellite and 20 seconds (240 files, 85 MB
// per run), free to use, https://registry.opendata.aws/noaa-goes. They see from New Zealand to West Africa, up to about 54° latitude.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import h5 from 'h5wasm/node';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CACHE = path.join(ROOT, '.cache', 'lightning');
const OUT = path.join(ROOT, 'public', 'data', 'lightning.json');
const MINUTES = 20, LATE = 3; // how much is taken; the files appear within a minute or so
const HALF = 1800e3, DAY = 60; // half hours: 24 hours, and as much as the clouds are older than now
const MIDDLE = -106; // halfway between the satellites (75.2° and 137.0° W): each counts on its own side, so no flash counts twice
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

const to = Math.floor(Date.now() / 60e3 - LATE) * 60e3, from = to - MINUTES * 60e3;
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
const dayTo = Math.floor(to / HALF) * HALF, dayFrom = dayTo - DAY * HALF;
for (const [sat, mine] of [[18, lon => lon < MIDDLE || lon > 90], [19, lon => lon >= MIDDLE && lon <= 90]]) {
  const bucket = `https://noaa-goes${sat}.s3.amazonaws.com`, keys = [];
  for (const dir of new Set([folder(from), folder(to)])) {
    const list = (await ask(`${bucket}/?list-type=2&prefix=${dir}`)).toString();
    keys.push(...[...list.matchAll(/<Key>([^<]+\.nc)<\/Key>/g)].map(m => m[1]).filter(k => started(k) >= from && started(k) < to));
  }
  // Half of them missing: a gap would look like calm weather.
  if (keys.length < MINUTES * 3 * 0.8) throw new Error(`GOES-${sat}: only ${keys.length} of ${MINUTES * 3} files`);
  let n = 0, lost = 0;
  // Of every half hour the first file. Its flashes are spread over the half hour, else the whole Earth would light up in one beat.
  for (let h = dayFrom; h < dayTo; h += HALF) {
    const name = folder(h) + `OR_GLM-L2-LCFA_G${sat}_s${folder(h).replace(/\D/g, '').slice(1)}${String(new Date(h).getUTCMinutes()).padStart(2, '0')}`;
    try {
      const key = (await ask(`${bucket}/?list-type=2&max-keys=1&prefix=${name}`)).toString().match(/<Key>([^<]+\.nc)<\/Key>/)?.[1];
      if (!key) continue;
      const file = path.join(CACHE, `${sat}-day.nc`);
      fs.writeFileSync(file, await ask(`${bucket}/${key}`));
      read(file, h).filter(x => mine(x.lon)).forEach((x, k) => day.push({ ...x, at: h + ((k * 0.618034) % 1) * HALF }));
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
fs.rmSync(CACHE, { recursive: true, force: true });

const now = pack(flashes, from, to), hours = pack(day, dayFrom, dayTo);
if (now.count < 300) throw new Error(`only ${now.count} flashes`);
fs.writeFileSync(OUT, JSON.stringify({ ...now, day: hours }));
console.log(`${now.count} flashes ${now.from} – ${now.to}, ${hours.count} since ${hours.from}, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
