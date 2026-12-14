// The window 'Events': what happens when, with a filter; a click goes to the day and the place.
import { type EventKind, type SkyEvent, bestView, cometEvents, heightKm, planetEvents, probeEvents, showerEvents } from './astro/events';
import { type LocalView, eclipseEvents, lunarEclipseAt, solarEclipseAt } from './astro/eclipses';
import { AU_KM, DEG, type V3, add, normalize, scale, sub } from './astro/math';
import { bestOfShower, showerOf } from './astro/meteors';
import { SolarSystem } from './astro/system';
import { dateFromDays, daysFromDate } from './astro/time';
import { say } from './dom';
import { fmt, lang, t } from './i18n';
import { saveEntry } from './ics';
import { SITE, calendarButton, compassPoint } from './passlist';
import { type SkyPanel, loadSkyState } from './skypanel';
import { bodyName } from './targets';
import type { App } from './view/app';

const ICON: Record<EventKind, string> = { meteor: '🌠', eclipse: '🌒', sky: '🔭', probe: '🛰️', comet: '☄️' };
const KINDS: EventKind[] = ['eclipse', 'meteor', 'sky', 'probe', 'comet'];
/** Years of the meetings in the sky (JPL's planet elements hold until 2050). */
const SKY_YEARS = [1980, 2050];
/** Meteor showers change within decades: only around today. */
const SHOWER_YEARS = [2020, 2040];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

export class EventList {
  private dialog: HTMLDialogElement;
  private shown = new Set<EventKind>(KINDS);
  private computed: SkyEvent[] | null = null;
  /** Sun, Earth and Moon alone: quick, and the view's own time stays. */
  private small: SolarSystem | null = null;
  /** What each eclipse looks like from the user's place (by event key), for one place. */
  private local = new Map<string, LocalView | null>();
  private localPlace = '';
  private others: SkyEvent[] = [];
  private bodies = -1;

  /** jump: sets the time (and real-time speed). */
  constructor(private app: App, private panel: SkyPanel, private jump: (days: number) => void) {
    this.dialog = el('dialog', { id: 'events', class: 'window' }) as HTMLDialogElement;
    this.dialog.addEventListener('click', e => { if (e.target === this.dialog) this.dialog.close(); });
    document.body.append(this.dialog);
  }

  /** All events in order; computed when first asked for, again when more bodies have been loaded. */
  private all(): SkyEvent[] {
    const { bodies } = this.app.system;
    if (this.bodies !== bodies.length) {
      this.bodies = bodies.length;
      this.others = [...cometEvents(bodies), ...probeEvents(bodies)];
    }
    return [...this.inSky(), ...this.others].sort((a, b) => a.days - b.days);
  }

  /** Meetings of planets and eclipses (the same whatever else is loaded). */
  private inSky(): SkyEvent[] {
    if (!this.computed) {
      const { bodies } = this.app.system, [from, to, first, last] = [...SKY_YEARS, ...SHOWER_YEARS].map(y => daysFromDate(Date.UTC(y, 0, 1)));
      this.computed = [...planetEvents(bodies, from, to), ...eclipseEvents(bodies, from, to), ...showerEvents(bodies, first, last)];
    }
    return this.computed;
  }

  private place() {
    return (this.app.sky ?? loadSkyState()).place;
  }

  /** An eclipse from the user's place; null: not to be seen there. */
  private fromHere(e: SkyEvent): LocalView | null {
    const place = this.place(), key = `${place.lat},${place.lon}`;
    if (key !== this.localPlace) {
      this.localPlace = key;
      this.local.clear();
    }
    if (!this.local.has(e.key)) {
      this.small ??= new SolarSystem(this.app.system.bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
      this.local.set(e.key, (e.type === 'solar' ? solarEclipseAt : lunarEclipseAt)(this.small, place, e.days));
    }
    return this.local.get(e.key)!;
  }

  /** Events of one body (for its info panel), without the meetings in the sky. */
  of(id: string): SkyEvent[] {
    const b = this.app.system.get(id);
    if (!b) return [];
    if (id === 'moon') return this.inSky().filter(e => e.kind === 'eclipse').sort((x, y) => x.days - y.days);
    return b.comet ? cometEvents([b]) : b.craft ? probeEvents([b]) : [];
  }

  /** Eclipses and meetings of planets between two moments, as buttons. */
  soon(from: number, to: number): HTMLElement[] {
    return this.inSky().filter(e => e.days >= from && e.days <= to).sort((a, b) => a.days - b.days).map(e => this.button(e));
  }

  open() {
    this.render();
    this.dialog.showModal();
    this.scrollToNow();
  }

  text(e: SkyEvent): string {
    const name = (id: string) => {
      const b = this.app.system.get(id);
      return b ? bodyName(b) : id;
    };
    const [a, b] = e.bodies.map(name);
    if (e.kind === 'eclipse') {
      const here = this.fromHere(e);
      const seen = !here ? t('event.hidden') : e.type === 'lunar' ? t('event.visible')
        : here.cover!.kind === 'total' ? t('event.here.total') : here.cover!.kind === 'annular' ? t('event.here.annular') : t('event.here.part', { x: fmt(Math.max(1, here.cover!.area * 100), 2) });
      return `${t(`event.${e.type}.${e.eclipse}`, { x: fmt(e.magnitude! * 100, 2) })} – ${seen}`;
    }
    if (e.shower) return t('event.shower', { name: showerOf(e.shower)![lang], n: fmt(showerOf(e.shower)!.zhr) });
    if (e.type === 'perihelion') return t('event.perihelion', { name: a, au: fmt(e.km! / AU_KM) });
    if (e.type === 'arrival') return t('event.arrival', { name: a, at: b });
    if (e.type === 'flyby') {
      const planet = e.bodies[1] && this.app.system.get(e.bodies[1]);
      return planet ? t('event.flyby', { name: a, at: t(['earth', 'venus', 'moon'].includes(planet.id) ? `event.at.${planet.id}` : 'event.at.other', { at: b }), km: fmt(heightKm(planet, e.km!)) }) : t('event.flybyAsteroid', { name: a, at: e.name!, km: fmt(e.km!) });
    }
    if (e.type === 'conjunction') return t('event.conjunction', { a, b, deg: fmt(e.degrees!, 2) });
    if (e.type === 'elongation') return t(e.evening ? 'event.evening' : 'event.morning', { name: a, deg: fmt(e.degrees!, 2) });
    return t('event.opposition', { name: a });
  }

  /** Bodies have been loaded while the window is open. */
  refresh() {
    if (!this.dialog.open) return;
    this.render();
    this.scrollToNow();
  }

  /** One line: date and what happens; short: in the panel of the body itself, without its name. */
  button(e: SkyEvent, short = false): HTMLElement {
    const date = new Date(dateFromDays(e.days)).toLocaleDateString(lang, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
    const b = el('button', { class: 'event', 'data-days': String(e.days) }, el('span', { class: 'when' }, date), el('span', {}, short && e.kind !== 'eclipse' ? this.text(e).replace(/^.*?: /, '') : `${ICON[e.kind]} ${this.text(e)}`));
    b.addEventListener('click', () => this.go(e));
    const row = el('div', { class: 'event-row' }, b);
    // For the calendar: what is still to come and can be seen from here.
    const save = ['eclipse', 'meteor', 'sky'].includes(e.kind) && e.days > daysFromDate(Date.now()) && (e.kind !== 'eclipse' || this.fromHere(e));
    if (save) row.append(calendarButton(() => this.save(e)));
    if (e.kind !== 'eclipse' && e.kind !== 'meteor') return save ? row : b;
    const out = el('button', { class: 'outside', title: t('event.outside'), 'aria-label': t('event.outside') }, '🌍');
    out.addEventListener('click', () => this.go(e, true));
    row.append(out);
    return row;
  }

  /** When it is seen best from the user's place, and where; null: not at all. */
  private best(e: SkyEvent): { days: number; alt: number; az: number; rate?: number } | null {
    const { app } = this, state = app.sky ?? loadSkyState();
    if (e.kind === 'eclipse') return this.fromHere(e);
    if (e.shower) {
      this.small ??= new SolarSystem(app.system.bodies.filter(b => ['sun', 'earth', 'moon'].includes(b.id)));
      const b = bestOfShower(this.small, state.place, e.days, state.sqm, e.shower);
      return b && b.rate >= 0.5 ? b : null;
    }
    const view = bestView(app.system, state.place, e.days, e.bodies);
    app.system.update(app.days);
    return view;
  }

  /** Into the calendar, at the time that is best at the user's place (which is not written into it). */
  private save(e: SkyEvent) {
    const best = this.best(e);
    if (!best) return this.notVisible(e);
    const time = new Date(dateFromDays(best.days)).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
    const half = (e.kind === 'eclipse' ? 60 : e.shower ? 90 : 30) / 1440;
    saveEntry({ uid: e.key, from: best.days - half, to: best.days + half, remind: 60, title: `${ICON[e.kind]} ${this.text(e)}`, url: `${SITE}?lang=${lang}&event=${encodeURIComponent(e.key)}`,
      text: t(e.shower ? 'ics.shower' : 'ics.best', { time, dir: compassPoint(best.az), alt: fmt(Math.round(best.alt)) }) + (e.type === 'solar' ? `\n${t('ics.eyes')}` : '') });
  }

  /** Nothing to see from there: says so instead of showing an empty sky. */
  private notVisible(e: SkyEvent) {
    const { place } = this.app.sky ?? loadSkyState();
    if (!this.dialog.open) this.open();
    this.message(t('event.notVisible', { what: this.text(e), lat: fmt(place.lat), lon: fmt(place.lon) }));
  }

  /** Opens an event by its address (?event=…); false when there is none. */
  goTo(key: string, outside = false): boolean {
    const e = this.all().find(x => x.key === key);
    if (e) this.go(e, outside, true); // from an address: no flight there
    return !!e;
  }

  /** outside: an eclipse from space, also when it can be seen from the user's place. */
  private go(e: SkyEvent, outside = false, instant = false) {
    const { app } = this;
    if (e.kind === 'eclipse') {
      const here = outside ? null : this.fromHere(e);
      this.leave();
      if (here) {
        const state = app.sky ?? loadSkyState();
        this.jump(here.days);
        app.system.update(here.days);
        this.panel.open(state, { az: here.az, alt: here.alt, fov: e.type === 'solar' ? 3 : 4 });
      } else {
        if (app.sky) this.panel.close();
        this.jump(e.days);
        this.fromSpace(e, instant);
      }
      return;
    }
    if (e.shower) {
      const s = showerOf(e.shower)!, from = s.from[lang];
      if (outside) {
        this.leave();
        if (app.sky) this.panel.close();
        this.jump(e.days);
        app.showStream(s.code, instant);
        say(t('shower.stream', { name: s[lang], from }), 14);
        return;
      }
      const state = app.sky ?? loadSkyState();
      const best = this.best(e);
      if (!best) return this.notVisible(e);
      this.leave();
      this.jump(best.days);
      // Not at the radiant itself: beside it the streaks are longest.
      this.panel.open(state, { az: best.az, alt: Math.max(28, Math.min(50, best.alt - 15)), fov: 95 });
      say(t('shower.sky', { name: s[lang], n: fmt(Math.max(1, Math.round(best.rate!))), from }), 14);
      return;
    }
    if (e.kind === 'sky') {
      const state = app.sky ?? loadSkyState();
      const view = this.best(e);
      if (!view) return this.notVisible(e);
      this.leave();
      this.jump(view.days);
      this.panel.open(state, { az: view.az, alt: Math.max(view.alt, 8), fov: e.type === 'conjunction' ? Math.min(20, Math.max(2.5, e.degrees! * 12)) : 60 });
      return;
    }
    this.leave();
    if (app.sky) this.panel.close();
    this.jump(e.days);
    app.setFocus({ type: 'body', body: app.system.get(e.bodies[0])! }, instant);
  }

  /** The Moon's shadow on the Earth, or the Moon in the Earth's shadow, seen from the side of the light. */
  private fromSpace(e: SkyEvent, instant: boolean) {
    const { system } = this.app;
    system.update(e.days);
    const earth = system.get('earth')!, moon = system.get('moon')!;
    if (e.type === 'lunar') {
      this.app.setFocus({ type: 'body', body: moon }, instant, { from: sub(system.pos[earth.index], system.pos[moon.index]) });
      return;
    }
    const f = system.frame(earth), c = Math.cos(e.lat! * DEG);
    const spot: V3 = add(add(scale(f.x, c * Math.cos(e.lon! * DEG)), scale(f.y, c * Math.sin(e.lon! * DEG))), scale(f.z, Math.sin(e.lat! * DEG)));
    this.app.setFocus({ type: 'body', body: earth }, instant, { from: add(spot, scale(normalize(system.pos[earth.index]), -0.5)) });
  }

  private leave() {
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d => d.close());
    document.body.classList.remove('side-open');
  }

  private message(text: string) {
    const box = this.dialog.querySelector('.message')!;
    box.textContent = text;
    box.scrollIntoView({ block: 'nearest' });
  }

  private render() {
    const close = el('button', { class: 'close', 'aria-label': t('about.close') }, '×');
    close.addEventListener('click', () => this.dialog.close());
    const filter = el('div', { class: 'filter' });
    for (const k of KINDS) {
      const input = el('input', { type: 'checkbox' }) as HTMLInputElement;
      input.checked = this.shown.has(k);
      input.addEventListener('change', () => {
        if (input.checked) this.shown.add(k);
        else this.shown.delete(k);
        this.render();
        this.scrollToNow();
      });
      filter.append(el('label', {}, input, `${ICON[k]} ${t(`event.kind.${k}`)}`));
    }
    const head = el('div', { class: 'head' }, close, el('h2', {}, t('event.title')), filter, el('div', { class: 'dim' }, t('event.place', { lat: fmt(this.place().lat), lon: fmt(this.place().lon) })), el('div', { class: 'message' }));
    const list = el('div', { class: 'list' });
    let year = NaN;
    for (const e of this.all()) {
      if (!this.shown.has(e.kind)) continue;
      const y = new Date(dateFromDays(e.days)).getUTCFullYear();
      if (y !== year) list.append(el('h4', {}, String((year = y))));
      list.append(this.button(e));
    }
    this.dialog.replaceChildren(head, el('p', { class: 'dim' }, t('event.note')), list);
  }

  /** The next event after the time shown at the top, marked. */
  private scrollToNow() {
    const next = [...this.dialog.querySelectorAll<HTMLElement>('.event')].find(b => +b.dataset.days! >= this.app.days - 0.5);
    if (!next) return;
    next.classList.add('next');
    this.dialog.scrollTop += next.getBoundingClientRect().top - this.dialog.getBoundingClientRect().top - 160;
  }
}
