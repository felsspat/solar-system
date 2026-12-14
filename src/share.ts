// A link to exactly what is on the screen: target, distance, direction, time, switches; from the ground place and direction.
import { dateFromDays, daysFromDate } from './astro/time';
import { say } from './dom';
import { t } from './i18n';
import { targetKey, targetName } from './targets';
import { type App, DEFAULT_SETTINGS } from './view/app';

const round = (v: number, digits: number) => String(+v.toFixed(digits));
const DEG = 180 / Math.PI;
const circle = (rad: number) => round((((rad * DEG) % 360) + 360) % 360, 1);

/** tour: the one that is running. */
export function viewLink(app: App, base: string, tour?: { id: string; stop: number } | null): string {
  const q = new URLSearchParams();
  let hash = '';
  // "Now" stays now: whoever opens the link tomorrow sees tomorrow. Any other time is part of the view.
  const time = () => {
    if (!app.paused && Math.abs(app.days - daysFromDate(Date.now())) < 2 / 1440) return;
    q.set('date', new Date(dateFromDays(app.days)).toISOString().slice(0, 19));
    if (app.paused) q.set('paused', '1');
  };
  const { controls } = app;
  if (tour) {
    q.set('tour', tour.id);
    if (tour.stop > 1) q.set('stop', String(tour.stop));
  } else if (app.sky) {
    // The place only to a tenth of a degree (about 10 km): a link should not give away where someone lives.
    const { place, sqm, natural } = app.sky;
    q.set('sky', [round(place.lat, 1), round(place.lon, 1), String(Math.round(place.height / 10) * 10)].join());
    q.set('sqm', round(sqm, 1));
    if (natural) q.set('natural', '1');
    q.set('look', [circle(-controls.yaw), round(controls.pitch * DEG, 1), round(controls.distance, 1)].join());
    if (app.guideTo) q.set('find', app.guideTo.key);
    time();
  } else {
    if (app.cloudsPlaying) q.set('clouds', '1');
    else time();
    q.set('dist', String(+controls.distance.toPrecision(5)));
    q.set('yaw', circle(controls.yaw));
    q.set('pitch', round(controls.pitch * DEG, 1));
    hash = '#' + encodeURIComponent(targetKey(app.focus)).replace(/%3D/g, '=');
  }
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof typeof DEFAULT_SETTINGS)[]) {
    if (app.settings[k] !== DEFAULT_SETTINGS[k]) q.set(k, app.settings[k] ? '1' : '0');
  }
  return `${base}?${q.toString().replace(/%2C/g, ',').replace(/%3A/g, ':')}${hash}`;
}

/** Into the clipboard, or shown for copying by hand. */
export function copyLink(url: string, note = '') {
  return navigator.clipboard.writeText(url).then(() => say(t('share.copied') + note), () => { window.prompt(t('share.here'), url); });
}

export async function share(url: string, app: App) {
  // Phones: the system's own list (messengers, mail …).
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try {
      return await navigator.share({ title: `${targetName(app.focus)} – ${t('title')}`, url });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await copyLink(url, app.sky ? ' ' + t('share.place') : '');
}
