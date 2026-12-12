// The spots and flares of the Sun in the last 30 days → public/data/sun.json. Not in git: .github/workflows/pages.yml makes it
// anew every few hours, together with the clouds.
//   node scripts/build-sun.mjs
// Source: NOAA Space Weather Prediction Center (public domain), two files per run, https://services.swpc.noaa.gov/json/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'public', 'data', 'sun.json');
const ask = async name => {
  const r = await fetch(`https://services.swpc.noaa.gov/json/${name}`, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'solar-system-viewer-data-build/0.1' } });
  if (!r.ok) throw new Error(`${r.status} for ${name}`);
  return r.json();
};
const [reports, events] = await Promise.all([ask('solar_regions.json'), ask('edited_events.json')]);

// Groups of spots, one line a day. The places are those at the end of the day named (checked: the longitude of the Sun's middle
// that follows from them is the one the IAU's formula gives for 24:00).
const regions = new Map();
for (const r of [...reports].sort((a, b) => a.observed_date.localeCompare(b.observed_date))) {
  if (!r.region || r.latitude == null || r.carrington_longitude == null) continue;
  const end = new Date(Date.parse(`${r.observed_date}T00:00Z`) + 86400e3).toISOString().slice(0, 10);
  const g = regions.get(r.region) ?? { id: r.region, days: [] };
  // [day (its 0:00), latitude, Carrington longitude, area in millionths of the hemisphere, spots, length in degrees, degrees from the middle]
  g.days.push([end, r.latitude, r.carrington_longitude, r.area ?? 0, r.number_spots ?? 0, r.extent ?? 0, r.longitude ?? 0]);
  regions.set(r.region, g);
}

// Flares from class C1 whose group is known. Two satellites report most of them: one is enough.
const flares = [];
for (const e of events.filter(e => e.type === 'XRA' && /^[CMX]\d/.test(e.particulars1 ?? '') && regions.has(e.region) && e.begin_datetime && e.max_datetime && e.end_datetime)
  .sort((a, b) => a.max_datetime.localeCompare(b.max_datetime))) {
  const last = flares.at(-1);
  if (last && last[4] === e.region && Date.parse(`${e.max_datetime}Z`) - Date.parse(`${last[1]}Z`) < 4 * 60e3) continue;
  flares.push([e.begin_datetime.slice(0, 16), e.max_datetime.slice(0, 16), e.end_datetime.slice(0, 16), e.particulars1, e.region]);
}
if (!regions.size) throw new Error('no regions');
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ time: new Date().toISOString().slice(0, 16) + 'Z', regions: [...regions.values()], flares }));
console.log(`${regions.size} groups of spots, ${flares.length} flares, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
