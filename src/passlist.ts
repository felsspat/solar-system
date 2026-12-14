// When the space stations can be seen from the user's place: a list in their info panel, in the sky's panel and on the page about the ISS.
import { USUAL_SATELLITE } from './astro/magnitude';
import { type Pass, visiblePasses } from './astro/passes';
import type { Place } from './astro/sky';
import { type Body, SolarSystem } from './astro/system';
import { dateFromDays, daysFromDate } from './astro/time';
import { el } from './dom';
import { fmt, lang, t } from './i18n';
import { saveEntry } from './ics';

const DAYS = 7;
let small: SolarSystem | null = null;
const known = new Map<string, Pass[]>();

/** Passes of the next week from now (kept for an hour). */
export function nextPasses(system: SolarSystem, sat: Body, place: Place): Pass[] {
  const now = daysFromDate(Date.now()), key = [sat.id, place.lat, place.lon, Math.floor(now * 24)].join();
  if (!known.has(key)) {
    small ??= new SolarSystem(system.bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
    known.set(key, visiblePasses(small, sat, sat.craft!.stdMag ?? USUAL_SATELLITE, place, now, DAYS));
  }
  return known.get(key)!;
}

/** Eight points of the compass, in words of the page's language. */
export const compassPoint = (az: number) => t(`compass8.${Math.round((((az % 360) + 360) % 360) / 45) % 8}`);
const clock = (days: number) => new Date(dateFromDays(days)).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });

/** Where to look first: between the place where it appears and its highest point. */
export function firstLook(p: Pass) {
  const turn = ((p.top.az - p.start.az + 540) % 360) - 180;
  return { az: (p.start.az + turn / 2 + 360) % 360, alt: Math.max(20, p.top.alt * 0.5), fov: 95 };
}

/** Where the links in calendar entries lead. */
export const SITE = 'https://felsspat.github.io/solar-system/';
/** A small button that puts something into the user's calendar. */
export function calendarButton(save: () => void) {
  const b = el('button', { class: 'outside', title: t('ics.add'), 'aria-label': t('ics.add') }, '📅');
  b.addEventListener('click', save);
  return b;
}
/** A pass for the calendar. The user's place is not in it: calendars are shared. */
export const passButton = (sat: Body, p: Pass) => calendarButton(() => saveEntry({
  uid: `${sat.id}-${Math.round(p.start.days * 144)}`, from: p.start.days, to: p.end.days, remind: 15, url: `${SITE}?lang=${lang}&tonight=1`,
  title: t('ics.pass', { name: lang === 'de' && sat.nameDe ? sat.nameDe : sat.name }),
  text: t('ics.passText', { start: clock(p.start.days), from: compassPoint(p.start.az), top: clock(p.top.days), dir: compassPoint(p.top.az), alt: fmt(Math.round(p.top.alt)),
    end: clock(p.end.days), to: compassPoint(p.end.az) }),
}));

/** go: shows the pass in the sky. */
export function passList(system: SolarSystem, sat: Body, place: Place, go: (p: Pass) => void, most = 6): HTMLElement[] {
  const list = nextPasses(system, sat, place);
  const out: HTMLElement[] = [el('p', { class: 'note' }, t('pass.place', { lat: fmt(place.lat), lon: fmt(place.lon) }))];
  if (!list.length) return [...out, el('p', {}, t('pass.none'))];
  for (const p of list.slice(0, most)) {
    const from = compassPoint(p.start.az), to = compassPoint(p.end.az), alt = fmt(Math.round(p.top.alt));
    const day = new Date(dateFromDays(p.start.days)).toLocaleDateString(lang, { weekday: 'short', day: 'numeric', month: 'short' });
    const b = el('button', { class: 'event pass' }, el('span', { class: 'when' }, day),
      el('span', {}, el('b', {}, `${clock(p.start.days)}–${clock(p.end.days)}`), ' ',
        from === to ? t('pass.in', { from, alt }) : t('pass.way', { from, to, alt }), ', ',
        el('span', { class: 'extra' }, t(p.mag < -2.5 ? 'pass.veryBright' : p.mag < 0 ? 'pass.bright' : 'pass.faint'))));
    b.addEventListener('click', () => go(p));
    out.push(el('div', { class: 'event-row' }, b, passButton(sat, p)));
  }
  out.push(el('p', { class: 'note' }, t('pass.note')));
  return out;
}
