// The polar lights expected for the next hour → public/data/aurora.json. Not in git: .github/workflows/pages.yml makes it anew with the
// clouds.   node scripts/build-aurora.mjs
// Source: NOAA Space Weather Prediction Center, OVATION model and planetary K index (public domain).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'public', 'data', 'aurora.json');
const ask = async name => {
  const r = await fetch(`https://services.swpc.noaa.gov/${name}`, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'solar-system-viewer-data-build/0.1' } });
  if (!r.ok) throw new Error(`${r.status} for ${name}`);
  return r.json();
};
const model = await ask('json/ovation_aurora_latest.json');
const kp = await ask('products/noaa-planetary-k-index.json').then(l => Number(l.at(-1).Kp ?? l.at(-1)[1]), () => NaN);
const grid = new Uint8Array(181 * 360);
let n = 0;
for (const [lon, lat, chance] of model.coordinates) {
  // Near the equator the model has stray values where no polar light ever is.
  if (Math.abs(lat) < 35) continue;
  grid[(90 - lat) * 360 + (lon % 360)] = Math.max(0, Math.min(100, Math.round(chance)));
  n++;
}
if (n < 30000) throw new Error(`only ${n} places`);
fs.writeFileSync(OUT, JSON.stringify({ time: model['Forecast Time'], kp: Number.isFinite(kp) ? kp : null, grid: Buffer.from(grid).toString('base64') }));
console.log(`aurora for ${model['Forecast Time']}, Kp ${kp}, up to ${Math.max(...grid)} %, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
