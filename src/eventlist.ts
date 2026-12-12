// The window 'Events': what happens when, with a filter; a click goes to the day and the place.
import { type EventKind, type SkyEvent, bestView, cometEvents, heightKm, planetEvents, probeEvents } from './astro/events';
import { AU_KM } from './astro/math';
import { dateFromDays, daysFromDate } from './astro/time';
import { fmt, lang, t } from './i18n';
import { type SkyPanel, loadSkyState } from './skypanel';
import { bodyName } from './targets';
import type { App } from './view/app';

const ICON: Record<EventKind, string> = { comet: '☄️', probe: '🛰️', sky: '🔭' };
const KINDS: EventKind[] = ['sky', 'probe', 'comet'];
/** Years of the meetings in the sky (JPL's planet elements hold until 2050). */
const SKY_YEARS = [1980, 2050];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

export class EventList {
  private dialog: HTMLDialogElement;
  private shown = new Set<EventKind>(KINDS);
  private sky: SkyEvent[] | null = null;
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
    this.sky ??= planetEvents(bodies, daysFromDate(Date.UTC(SKY_YEARS[0], 0, 1)), daysFromDate(Date.UTC(SKY_YEARS[1], 0, 1)));
    if (this.bodies !== bodies.length) {
      this.bodies = bodies.length;
      this.others = [...cometEvents(bodies), ...probeEvents(bodies)];
    }
    return [...this.sky, ...this.others].sort((a, b) => a.days - b.days);
  }

  /** Events of one body (for its info panel), without the meetings in the sky. */
  of(id: string): SkyEvent[] {
    const b = this.app.system.get(id);
    if (!b) return [];
    return b.comet ? cometEvents([b]) : b.craft ? probeEvents([b]) : [];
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
    if (e.type === 'perihelion') return t('event.perihelion', { name: a, au: fmt(e.km! / AU_KM) });
    if (e.type === 'arrival') return t('event.arrival', { name: a, at: b });
    if (e.type === 'flyby') {
      const planet = e.bodies[1] && this.app.system.get(e.bodies[1]);
      return planet ? t('event.flyby', { name: a, at: t(['earth', 'venus'].includes(planet.id) ? `event.at.${planet.id}` : 'event.at.other', { at: b }), km: fmt(heightKm(planet, e.km!)) }) : t('event.flybyAsteroid', { name: a, at: e.name!, km: fmt(e.km!) });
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
    const b = el('button', { class: 'event', 'data-days': String(e.days) }, el('span', { class: 'when' }, date), el('span', {}, short ? this.text(e).replace(/^.*?: /, '') : `${ICON[e.kind]} ${this.text(e)}`));
    b.addEventListener('click', () => this.go(e));
    return b;
  }

  /** Opens an event by its address (?event=…); false when there is none. */
  goTo(key: string): boolean {
    const e = this.all().find(x => x.key === key);
    if (e) this.go(e);
    return !!e;
  }

  private go(e: SkyEvent) {
    const { app } = this;
    if (e.kind === 'sky') {
      const state = app.sky ?? loadSkyState();
      const now = app.days;
      const view = bestView(app.system, state.place, e.days, e.bodies);
      app.system.update(now);
      if (!view) {
        // Nothing to see from there: say so instead of showing an empty sky.
        if (!this.dialog.open) this.open();
        this.message(t('event.notVisible', { what: this.text(e), lat: fmt(state.place.lat), lon: fmt(state.place.lon) }));
        return;
      }
      this.leave();
      this.jump(view.days);
      this.panel.open(state, { az: view.az, alt: Math.max(view.alt, 8), fov: e.type === 'conjunction' ? Math.min(20, Math.max(2.5, e.degrees! * 12)) : 60 });
      return;
    }
    this.leave();
    if (app.sky) this.panel.close();
    this.jump(e.days);
    app.setFocus({ type: 'body', body: app.system.get(e.bodies[0])! });
  }

  private leave() {
    if (this.dialog.open) this.dialog.close();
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
    const head = el('div', { class: 'head' }, close, el('h2', {}, t('event.title')), filter, el('div', { class: 'message' }));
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
