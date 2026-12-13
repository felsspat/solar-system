// Guided tours: stops with a time, a place and a short text (src/data/tours.json), one after the other.
import data from './data/tours.json';
import { type V3, scale, sub } from './astro/math';
import { altAz, observer } from './astro/sky';
import type { DemoId } from './astro/flight';
import type { TripId } from './astro/trips';
import { daysFromDate } from './astro/time';
import { FlightPanel } from './flightpanel';
import { lang, t } from './i18n';
import { QUIZ, QuizRun, best, keepBest, quizCard, stars } from './quiz';
import type { SkyPanel } from './skypanel';
import type { Target } from './targets';
import { tourVideoBox } from './videos';
import type { App } from './view/app';

type Text = { de: string; en: string };
export interface Stop {
  title: Text;
  text: Text;
  /** UTC; without: now. */
  date?: string;
  /** The time-lapse runs to then and stops; rate: index into the speeds of the time bar. */
  until?: string;
  rate?: number;
  /** As in the address: body=…, star=… */
  target?: string;
  dist?: number;
  /** Where to look from: the Sun's side, the far side from the Sun, high above the planets' plane, the Earth. */
  from?: 'sun' | 'back' | 'above' | 'earth' | 'moon' | 'antiearth';
  /** Or straight above a place on the body (latitude, east longitude). */
  over?: [number, number];
  /** Of the moons only these (and those chosen). */
  moons?: string[];
  /** Names at places on the ground. */
  marks?: { body: string; lat: number; lon: number; name: Text }[];
  /** Or at these angles (degrees), yaw counted from the direction to the Sun. */
  yaw?: number;
  pitch?: number;
  sky?: { lat: number; lon: number; height: number; sqm: number; at: string; fov: number };
  /** A made-up ship shows it (src/astro/flight.ts); fly: one starts at the controls. */
  demo?: DemoId | 'dock' | TripId;
  fly?: boolean;
  /** Technical terms, explained below the text. */
  terms?: { name: Text; text: Text }[];
  /** Offers the list of events. */
  events?: boolean;
}
export interface Tour {
  id: string;
  icon: string;
  title: Text;
  intro: Text;
  stops: Stop[];
}
export const TOURS = data.tours as unknown as Tour[];

const tx = (v: Text) => v[lang];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

export interface TourHost {
  /** Finds a target by its address; null while its data are not loaded. */
  find: (key: string) => Target | null;
  setTime: (days: number, rateIndex: number) => void;
  openEvents: () => void;
}

export class Tours {
  private dialog: HTMLDialogElement;
  private panel: HTMLElement;
  private tour: Tour | null = null;
  private index = 0;
  private end = Infinity;
  /** The questions after the last stop. */
  private quiz: QuizRun | null = null;
  private flight: FlightPanel;
  /** Stays as one left it; open at first where there is room. */
  private termsOpen = window.matchMedia('(min-width: 801px) and (min-height: 700px)').matches;
  /** A stop whose body has not been loaded yet. */
  private waiting = false;
  /** The time shown before the tour, and when that was. */
  private before: { days: number; at: number } | null = null;

  constructor(private app: App, private sky: SkyPanel, private host: TourHost) {
    this.flight = new FlightPanel(app, () => this.render());
    this.dialog = el('dialog', { id: 'tours', class: 'window' }) as HTMLDialogElement;
    this.dialog.addEventListener('click', e => { if (e.target === this.dialog) this.dialog.close(); });
    this.panel = el('section', { id: 'tour', 'aria-live': 'polite' });
    document.body.append(this.dialog, this.panel);
    window.addEventListener('keydown', e => {
      if (!this.tour || document.querySelector('dialog[open]') || (e.target as HTMLElement).closest?.('input, select')) return;
      const { quiz } = this;
      if (quiz && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) this.answer(+e.key - 1);
      else if (e.key === 'ArrowRight') {
        if (quiz) this.nextQuestion();
        else if (this.index === this.tour.stops.length - 1) this.ask();
        else this.go(this.index + 1);
      } else if (e.key === 'ArrowLeft') this.go(quiz ? this.index : this.index - 1);
      else if (e.key === 'Escape') this.close();
    });
  }

  /** The time bar's slower and faster while a ship is flown; false: there is none. */
  pace(d: number): boolean {
    if (!this.app.demo) return false;
    this.flight.step(d);
    return true;
  }

  /** The tour and stop (from 1) shown now. */
  get running(): { id: string; stop: number } | null {
    return this.tour && { id: this.tour.id, stop: this.index + 1 };
  }

  /** The list of tours. */
  choose() {
    const close = el('button', { class: 'close', 'aria-label': t('about.close') }, '×');
    close.addEventListener('click', () => this.dialog.close());
    this.dialog.replaceChildren(close, el('h2', {}, t('tour.title')), ...TOURS.map(tour => {
      const b = el('button', { class: 'tour-card' }, el('span', { class: 'icon' }, tour.icon),
        el('span', {}, el('b', {}, tx(tour.title)), el('span', {}, tx(tour.intro)), el('span', { class: 'extra' }, t('tour.stops', { n: tour.stops.length }),
          ...(best(tour.id) == null ? [] : [' · ' + t('quiz.title') + ' ', stars(best(tour.id)!, QUIZ[tour.id].length)]))));
      b.addEventListener('click', () => {
        this.dialog.close();
        this.start(tour.id);
      });
      return b;
    }));
    this.dialog.showModal();
  }

  /** Starts a tour, optionally at a stop (from 1); instant: without a flight to the first one. */
  start(id: string, stop = 1, instant = false) {
    const tour = TOURS.find(x => x.id === id);
    if (!tour) return;
    this.tour = tour;
    this.app.stopPlay(true);
    this.app.pathOf = this.app.system.bodies.find(b => b.craft?.mission?.tour === id) ?? null;
    this.before ??= { days: this.app.days, at: Date.now() };
    document.body.classList.remove('side-open');
    document.body.classList.add('touring');
    this.go(Math.min(tour.stops.length, Math.max(1, stop || 1)) - 1, instant);
  }

  close() {
    if (!this.tour) return;
    this.tour = null;
    this.quiz = null;
    this.app.pathOf = null;
    this.end = Infinity;
    this.waiting = false;
    this.app.marks = [];
    this.app.onlyMoons = null;
    document.body.classList.remove('touring');
    if (this.app.sky) this.sky.close();
    this.sky.forget();
    this.flight.stop();
    // Back to the time one came from, as if it had gone on.
    this.host.setTime(this.before!.days + (Date.now() - this.before!.at) / 86400000, 0);
    this.before = null;
  }

  /** Called by the clock of the page: ends a time-lapse, and goes on to a stop whose data have come. */
  tick() {
    if (!this.tour) return;
    if (this.app.days >= this.end) {
      this.app.paused = true;
      this.app.days = this.end;
      this.end = Infinity;
    }
    if (this.waiting) this.show(true);
  }

  /** Writes the panel (new stop, or another language). */
  render() {
    if (!this.tour) return;
    const { tour, index } = this, stop = tour.stops[index], last = index === tour.stops.length - 1;
    const close = el('button', { class: 'close', 'aria-label': t('tour.end'), title: t('tour.end') }, '×');
    close.addEventListener('click', () => this.close());
    if (this.quiz) {
      const { title, body, steps } = quizCard(this.quiz, {
        answer: k => this.answer(k), next: () => this.nextQuestion(), again: () => this.ask(), back: () => this.go(this.index),
        stop: n => this.go(n - 1), end: () => this.close(),
      });
      const at = this.quiz.done ? '' : ` · ${this.quiz.index + 1}/${this.quiz.questions.length}`;
      this.panel.replaceChildren(close, el('div', { class: 'kind' }, `${tour.icon} ${tx(tour.title)} · ${t('quiz.title')}${at}`), el('h2', {}, title), body, steps);
      return;
    }
    const back = el('button', { class: 'step' }, '← ' + t('tour.back')) as HTMLButtonElement;
    back.disabled = index === 0;
    back.addEventListener('click', () => this.go(index - 1));
    const next = el('button', { class: 'step next' }, (last ? t('quiz.title') : t('tour.next')) + ' →');
    next.addEventListener('click', () => (last ? this.ask() : this.go(index + 1)));
    const dots = el('div', { class: 'dots' }, ...tour.stops.map((s, k) => {
      const d = el('button', { class: k === index ? 'dot on' : 'dot', title: tx(s.title), 'aria-label': tx(s.title) });
      d.addEventListener('click', () => this.go(k));
      return d;
    }));
    const body = el('div', { class: 'body' }, el('p', {}, tx(stop.text)));
    if (stop.until) {
      const again = el('button', { class: 'link-button' }, '↻ ' + t('tour.again'));
      again.addEventListener('click', () => this.show(false));
      body.append(again);
    }
    if (stop.events) {
      const open = el('button', { class: 'sky-open' }, '📅 ' + t('event.open'));
      open.addEventListener('click', () => {
        this.close();
        this.host.openEvents();
      });
      body.append(open);
    }
    if (stop.terms) {
      const box = el('details', { class: 'terms' }, el('summary', {}, `📖 ${t('tour.terms')} (${stop.terms.length})`),
        el('dl', {}, ...stop.terms.flatMap(x => [el('dt', {}, tx(x.name)), el('dd', {}, tx(x.text))])));
      box.open = this.termsOpen;
      box.addEventListener('toggle', () => { this.termsOpen = box.open; });
      body.append(box);
    }
    body.append(...tourVideoBox(tour.id));
    this.panel.replaceChildren(close, el('div', { class: 'kind' }, `${tour.icon} ${tx(tour.title)} · ${index + 1}/${tour.stops.length}`),
      el('h2', {}, tx(stop.title)), body, ...(stop.demo ? [this.flight.box()] : []), dots, el('div', { class: 'steps' }, back, next));
  }

  private go(index: number, instant = false) {
    if (!this.tour || index < 0 || index >= this.tour.stops.length) return;
    // Back from the quiz to the stop still shown: the picture stays as it is.
    const same = !!this.quiz && index === this.index;
    this.quiz = null;
    this.index = index;
    if (!same) this.show(instant);
    this.render();
  }

  /** Starts the quiz, with the picture of the last stop behind it. */
  ask() {
    if (!this.tour) return;
    this.quiz = new QuizRun(this.tour.id);
    this.render();
  }
  private answer(place: number) {
    if (!this.quiz?.answer(place)) return;
    this.render();
    // What is explained may lie below the edge of a small card; Enter goes on.
    this.panel.querySelector('.why')?.scrollIntoView({ block: 'nearest' });
    this.panel.querySelector<HTMLElement>('.step.next')?.focus({ preventScroll: true });
  }
  private nextQuestion() {
    if (!this.quiz?.next()) return;
    if (this.quiz.done) keepBest(this.quiz.tour, this.quiz.right);
    this.render();
  }

  /** Time and view of the current stop. */
  private show(instant: boolean) {
    const { app } = this, stop = this.tour!.stops[this.index];
    const target = stop.target ? this.host.find(stop.target) : null;
    app.onlyMoons = stop.moons ? new Set(stop.moons) : null;
    app.marks = (stop.marks ?? []).map(m => ({ body: app.system.get(m.body)!, lat: m.lat, lon: m.lon, text: () => tx(m.name) }));
    this.waiting = !!stop.target && !target;
    if (stop.demo) {
      this.end = Infinity;
      this.flight.start(stop.demo, !!stop.fly, instant);
      return;
    }
    this.flight.stop();
    if (this.waiting) return;
    const days = daysFromDate(stop.date ? Date.parse(stop.date) : Date.now());
    this.end = stop.until ? daysFromDate(Date.parse(stop.until)) : Infinity;
    this.host.setTime(days, stop.rate ?? 0);
    app.system.update(days);
    const { pos } = app.system;
    if (stop.sky) {
      const { lat, lon, height, sqm, fov } = stop.sky;
      const place = { lat, lon, height }, o = observer(app.system, place);
      this.sky.open({ place, sqm, natural: false }, { ...altAz(o, sub(pos[app.system.get(stop.sky.at)!.index], o.pos)), fov });
      return;
    }
    if (app.sky) this.sky.close();
    if (!target) return;
    let from: V3 | undefined;
    if (target.type === 'body') {
      const p = pos[target.body.index], toSun = Math.atan2(-p[1], -p[0]);
      const at = (yaw: number, pitch: number): V3 => [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch)];
      if (stop.from === 'sun') from = scale(p, -1);
      else if (stop.from === 'back') from = p;
      else if (stop.from === 'earth' || stop.from === 'moon') from = sub(pos[app.system.get(stop.from)!.index], p);
      else if (stop.from === 'antiearth') from = sub(p, pos[app.system.get('earth')!.index]);
      else if (stop.over) from = app.system.ground(target.body, ...stop.over);
      else if (stop.from === 'above') from = at(toSun, 1.2);
      else if (stop.yaw != null) from = at(toSun + (stop.yaw * Math.PI) / 180, ((stop.pitch ?? 0) * Math.PI) / 180);
    }
    app.setFocus(target, instant, { dist: stop.dist, from });
  }
}
