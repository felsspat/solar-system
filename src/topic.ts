// Live values on the pages about the ISS and Voyager 1 (scripts/build-topics.mjs), without the 3D view.
import { AU_KM, DEG, dot, length, scale, sub } from './astro/math';
import type { Pass } from './astro/passes';
import type { Place } from './astro/sky';
import { type SpacecraftFile, spacecraftBodies } from './astro/spacecraft';
import { type Body, SolarSystem } from './astro/system';
import { dateFromDays, daysFromDate } from './astro/time';
import bodies from './data/bodies.json';
import { unpackCraft } from './data/pack';
import type { BodiesFile } from './data/types';
import { el } from './dom';
import { type Lang, fmt, lang, setLang, t } from './i18n';
import { firstLook, passList } from './passlist';
import { videoBox } from './videos';

const { topic } = document.body.dataset, id = topic === 'iss' ? 'sat-25544' : 'sc-31';
const speaks = document.documentElement.lang as Lang;
if (lang !== speaks) setLang(speaks);
const whole = (v: number) => new Intl.NumberFormat(speaks, { maximumFractionDigits: 0 }).format(v);
const put = (key: string, text: string) => {
  const cell = document.querySelector(`[data-live=${key}]`);
  if (cell && cell.textContent !== text) cell.textContent = text;
};

async function main() {
  const file = unpackCraft(await (await fetch(new URL('../../data/spacecraft.json', location.href))).json()) as unknown as SpacecraftFile;
  const system = new SolarSystem((bodies as BodiesFile).bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
  system.add(spacecraftBodies({ ...file, earth: file.earth.filter(s => s.norad === 25544), deep: file.deep.filter(s => s.id === 'sc-31') }));
  const craft = system.get(id)!, earth = system.get('earth')!;
  const show = topic === 'iss' ? () => iss(system, craft, earth) : () => voyager(system, craft, earth);
  show();
  setInterval(show, 1000);
  if (topic === 'iss') passes(system, craft);
  document.getElementById('films')!.replaceChildren(...videoBox(id));
}

function iss(system: SolarSystem, craft: Body, earth: Body) {
  const now = daysFromDate(Date.now()), at = (d: number) => {
    system.update(d);
    return sub(system.pos[craft.index], system.pos[earth.index]);
  };
  const before = at(now - 1 / 86400), r = at(now), f = system.frame(earth);
  if (!Number.isFinite(r[0])) return;
  const x = dot(r, f.x), y = dot(r, f.y), z = dot(r, f.z), flat = 1 / 298.257;
  const lat = Math.atan2(z, Math.hypot(x, y) * (1 - flat) ** 2) / DEG, lon = Math.atan2(y, x) / DEG;
  const side = (v: number, plus: string, minus: string) => `${new Intl.NumberFormat(speaks, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(v))}° ${v < 0 ? minus : plus}`;
  put('place', speaks === 'de' ? `${side(lat, 'Nord', 'Süd')}, ${side(lon, 'Ost', 'West')}` : `${side(lat, 'N', 'S')}, ${side(lon, 'E', 'W')}`);
  put('height', `${whole(length(r) - 6378.137 * (1 - flat * Math.sin(lat * DEG) ** 2))} km`);
  put('speed', `${whole(Math.round(length(sub(r, before)) * 360) * 10)} km/h`);
  const centre = system.pos[earth.index], sun = scale(centre, -1 / length(centre)), along = dot(r, sun);
  put('light', t(along > 0 || length(sub(r, scale(sun, along))) > 6371 ? 'light.sun' : 'light.shadow'));
  put('age', new Date(craft.craft!.epoch!).toLocaleDateString(speaks, { day: 'numeric', month: 'long', year: 'numeric' }));
}

function voyager(system: SolarSystem, craft: Body, earth: Body) {
  const now = daysFromDate(Date.now());
  system.update(now - 1 / 24);
  const before = system.pos[craft.index].slice() as typeof system.pos[number];
  system.update(now);
  const p = system.pos[craft.index], far = length(sub(p, system.pos[earth.index]));
  if (!Number.isFinite(p[0])) return;
  const au = new Intl.NumberFormat(speaks, { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  put('earth', `${whole(far)} km (${au.format(far / AU_KM)} ${t('au')})`);
  put('sun', `${whole(length(p))} km (${au.format(length(p) / AU_KM)} ${t('au')})`);
  const s = far / 299792.458, h = Math.floor(s / 3600);
  put('signal', speaks === 'de' ? `${h} Stunden ${Math.floor((s % 3600) / 60)} Minuten` : `${h} hours ${Math.floor((s % 3600) / 60)} minutes`);
  const v = length(sub(p, before)) / 3600;
  put('speed', `${fmt(v)} km/s (${whole(Math.round(v * 36) * 100)} km/h)`);
  const days = (Date.now() - Date.UTC(1977, 8, 5, 12, 56)) / 864e5, years = Math.floor(days / 365.25);
  put('since', speaks === 'de' ? `${years} Jahren und ${Math.floor(days - years * 365.25)} Tagen` : `${years} years and ${Math.floor(days - years * 365.25)} days`);
}

/** Passes at a place; the same place as in the app's sky (kept in this browser only). */
function passes(system: SolarSystem, craft: Body) {
  const box = document.getElementById('passes')!;
  let stored: { place?: Place } = {};
  try {
    stored = JSON.parse(localStorage.getItem('sky') ?? '{}');
  } catch { /* start with the usual place */ }
  let place: Place = stored.place ?? { lat: 50.11, lon: 8.68, height: 110 };
  const link = (p: Pass) => {
    const look = firstLook(p), q = `sky=${place.lat},${place.lon},${place.height}&look=${look.az.toFixed(0)},${look.alt.toFixed(0)},${look.fov}`;
    location.href = `../../?lang=${speaks}&${q}&date=${new Date(dateFromDays(p.start.days - 0.5 / 1440)).toISOString().slice(0, 19)}`;
  };
  const take = (p: Place) => {
    place = p;
    localStorage.setItem('sky', JSON.stringify({ ...stored, place }));
    render();
  };
  const render = (message = '') => {
    const num = (key: string, v: number, most: number) => {
      const i = el('input', { type: 'number', step: '0.01', min: String(-most), max: String(most), value: String(v) }) as HTMLInputElement;
      i.addEventListener('change', () => {
        const x = Math.max(-most, Math.min(most, +i.value));
        if (Number.isFinite(x)) take({ ...place, [key]: x });
      });
      return i;
    };
    const here = el('button', { class: 'go' }, '📍 ' + t('pass.locate'));
    here.addEventListener('click', () => navigator.geolocation?.getCurrentPosition(
      p => take({ lat: +p.coords.latitude.toFixed(2), lon: +p.coords.longitude.toFixed(2), height: Math.round(p.coords.altitude ?? 100) }),
      () => render(t('sky.locateFailed'))));
    box.replaceChildren(el('p', {}, here, message ? ' ' + message : ''),
      el('p', { class: 'fields' }, el('label', {}, t('sky.lat') + ' ', num('lat', place.lat, 90)), ' ', el('label', {}, t('sky.lon') + ' ', num('lon', place.lon, 180))),
      ...passList(system, craft, place, link, 10));
  };
  render();
}

main().catch(() => {
  for (const c of document.querySelectorAll('[data-live]')) c.textContent = '–';
});
