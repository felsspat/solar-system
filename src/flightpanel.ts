// The controls of the flight in the tour about orbits: what is happening, the numbers, and buttons to fly oneself.
import type { Dir } from './astro/flight';
import { DEMOS, type DemoId, PACES, TANK } from './astro/flight';
import { MOON_TANK, type TripId, type Value, isTrip } from './astro/trips';
import { el } from './dom';
import { fmt, t } from './i18n';
import { announce } from './keys';
import type { App } from './view/app';

const KEYS: Record<string, Dir> = { w: 'forward', s: 'back', a: 'left', d: 'right', r: 'up', f: 'down' };
const LETTER = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v, k.toUpperCase()])) as Record<Dir, string>;
const SIGN: Record<Dir, string> = { forward: '▲', back: '▼', left: '◀', right: '▶', up: '⤒', down: '⤓' };
/** A show begins again this long after its end, seconds. */
const REST = 3;

export class FlightPanel {
  private id: DemoId | 'dock' | TripId | null = null;
  private manual = false;
  private line: HTMLElement | null = null;
  private values = new Map<string, HTMLElement>();
  private pads = new Map<Dir, HTMLButtonElement>();
  private clock: { rate: HTMLElement; slower: HTMLButtonElement; faster: HTMLButtonElement } | null = null;
  private over = 0;
  /** The numbers of a trip change with the place. */
  private grid: HTMLElement | null = null;
  private looks = new Map<string, HTMLElement>();

  constructor(private app: App, private changed: () => void) {
    setInterval(() => this.tick(), 100);
    const key = (e: KeyboardEvent, down: boolean) => {
      const dir = KEYS[e.key.toLowerCase()];
      if (!dir || !this.manual || !this.pad.includes(dir) || (e.target as HTMLElement).closest?.('input, select, textarea, dialog')) return;
      if (down && (e.ctrlKey || e.altKey || e.metaKey)) return;
      if (down) this.press(dir);
      else this.release(dir);
    };
    window.addEventListener('keydown', e => key(e, true));
    window.addEventListener('keyup', e => key(e, false));
    window.addEventListener('blur', () => this.release());
  }

  private get pad(): readonly Dir[] {
    if (this.id && isTrip(this.id)) return this.app.demo?.trip?.pad ?? [];
    return this.id === 'dock' ? ['forward', 'back', 'up', 'down', 'left', 'right'] : this.id ? DEMOS[this.id].pad : [];
  }

  start(id: DemoId | 'dock' | TripId, manual: boolean, instant: boolean) {
    this.id = id;
    this.manual = manual;
    this.app.startDemo(id, manual, instant);
    this.over = 0;
  }
  stop() {
    this.id = null;
    this.app.endDemo();
  }

  private again() {
    this.release();
    const { pace } = this.app.demo!.model;
    this.app.restartDemo();
    this.app.demo!.model.pace = pace;
    this.over = 0;
  }
  /** Time slower (-1) or faster (1). */
  step(d: number) {
    const m = this.app.demo?.model;
    if (!m) return;
    m.pace = PACES[Math.max(0, Math.min(PACES.length - 1, PACES.indexOf(m.pace) + d))];
    this.app.paused = false;
    this.tick();
  }
  private press(dir: Dir) {
    const m = this.app.demo?.model;
    if (!m || this.app.paused) return;
    m.press = dir;
    this.mark();
  }
  private release(dir?: Dir) {
    const m = this.app.demo?.model;
    if (m && (!dir || m.press === dir)) m.press = null;
    this.mark();
  }
  private mark() {
    const now = this.app.demo?.model.press;
    for (const [d, b] of this.pads) b.classList.toggle('on', d === now);
  }

  private rows(keys: string[]) {
    this.values.clear();
    this.grid!.replaceChildren(...keys.map(k => {
      const v = el('b');
      this.values.set(k, v);
      return el('span', {}, t(`flight.value.${k}`), v);
    }));
  }

  /** The box in the tour's card. */
  box(): HTMLElement {
    this.pads.clear();
    const dock = this.id === 'dock', trip = this.app.demo?.trip, demo = this.id && this.id !== 'dock' && !isTrip(this.id) ? DEMOS[this.id] as { ahead?: number } : null;
    // Read out only when the line changes, not with every number.
    const box = el('div', { class: this.manual ? 'flight flying' : 'flight', 'aria-live': 'off' }, this.line = el('div', { class: 'say' }));
    const rows = trip ? [] : dock ? ['gap', 'closing', 'beside'] : ['height', 'speed', 'high', 'low', ...(demo?.ahead ? ['gap'] : ['period']), this.manual ? 'fuel' : 'used'];
    box.append(this.grid = el('div', { class: 'values' }));
    this.rows(rows);
    this.looks.clear();
    if (this.manual && trip?.views.length) {
      box.append(el('div', { class: 'modes looks' }, ...trip.views.map(name => {
        const b = el('button', { class: 'mode' }, t(`flight.view.${name}`));
        b.addEventListener('click', () => this.app.demo?.trip?.look(name));
        this.looks.set(name, b);
        return b;
      })));
    }
    if (this.manual) {
      const keys = el('div', { class: 'pad' });
      for (const d of this.pad) {
        const name = t(`flight.${dock ? 'dock' : 'pad'}.${d}`);
        const b = el('button', { class: 'thrust', 'data-dir': d, title: `${name} (${LETTER[d]})` }, el('span', { 'aria-hidden': 'true' }, SIGN[d]), name, ...(dock ? [] : [el('small', {}, t(`flight.term.${d}`))])) as HTMLButtonElement;
        b.addEventListener('pointerdown', e => {
          e.preventDefault();
          b.setPointerCapture(e.pointerId);
          this.press(d);
        });
        for (const x of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(x, () => this.release(d));
        b.addEventListener('contextmenu', e => e.preventDefault());
        b.addEventListener('keydown', e => {
          if (e.key !== ' ' && e.key !== 'Enter') return;
          e.preventDefault();
          this.press(d);
        });
        b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') this.release(d); });
        this.pads.set(d, b);
        keys.append(b);
      }
      box.append(keys);
    }
    const swap = el('button', { class: 'mode' }, this.manual ? '▶ ' + t('flight.show') : '🕹 ' + t('flight.fly'));
    swap.addEventListener('click', () => {
      this.start(this.id!, !this.manual, false);
      this.changed();
    });
    const again = el('button', { class: 'mode' }, '↻ ' + t('flight.again'));
    again.addEventListener('click', () => this.again());
    // Nothing to steer at the launch and at Jupiter.
    const modes = el('div', { class: 'modes' }, ...(trip && !trip.pad.length ? [] : [swap]), again);
    this.clock = null;
    if (this.manual) {
      const rate = el('span', { class: 'rate' });
      const button = (sign: string, key: string, d: number) => {
        const b = el('button', { class: 'mode', 'aria-label': t(key), title: t(key) }, sign) as HTMLButtonElement;
        b.addEventListener('click', () => this.step(d));
        return b;
      };
      this.clock = { rate, slower: button('−', 'time.slower', -1), faster: button('+', 'time.faster', 1) };
      box.append(el('div', { class: 'clock' }, el('span', {}, t('flight.time')), this.clock.slower, rate, this.clock.faster));
    }
    box.append(modes);
    this.tick();
    return box;
  }

  private number(v: Value): string {
    const n = v.unit === 'm/s' ? 0 : v.unit === 'km/s' ? 2 : 1;
    return (Math.abs(v.v) < 0.005 ? 0 : v.v).toLocaleString(document.documentElement.lang, { minimumFractionDigits: n, maximumFractionDigits: n });
  }

  private tick() {
    const view = this.app.demo;
    if (!view || !this.id || !this.line) return;
    const m = view.model, stars = 'stars' in m ? m.stars : 0;
    const say = (stars ? `${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} ` : '') + t(`flight.say.${m.say}`) + (stars && stars < 3 ? ' ' + t('flight.less') : '');
    if (this.line.textContent !== say) {
      this.line.textContent = say;
      announce(say);
    }
    const bad = ['air', 'hard', 'beside', 'lost', 'crashMoon'].includes(m.say) && this.manual, good = m.say === 'won' || m.say === 'wonMoon' || m.say === 'docked';
    this.line.classList.toggle('bad', bad);
    this.line.classList.toggle('good', good);
    if (m.ended && !this.manual && !this.app.paused && (this.over += 0.1) > REST) this.again();
    const set = (k: string, v: string) => {
      const e = this.values.get(k);
      if (e && e.textContent !== v) e.textContent = v;
    };
    const f = view.flight, d = view.docking;
    if (this.clock) {
      const text = t('flight.rate', { n: fmt(m.rate, 2) });
      if (this.clock.rate.textContent !== text) this.clock.rate.textContent = text;
      this.clock.slower.disabled = m.pace === PACES[0];
      this.clock.faster.disabled = m.pace === PACES[PACES.length - 1];
    }
    const km = (v: number) => (v < 10 ? `${fmt(v, 2)} km` : `${fmt(v < 100 ? Math.round(v) : Math.round(v / 10) * 10, 5)} km`);
    if (view.trip) {
      const list = view.trip.values();
      if (list.length !== this.values.size || list.some(v => !this.values.has(v.key))) this.rows(list.map(v => v.key));
      for (const v of list) set(v.key, v.key === 'low' && v.v < 0 ? t('flight.inGround') : v.unit === 'km' ? km(v.v) : this.number(v) + (v.key === 'fuel' ? ` / ${fmt(MOON_TANK * 1000, 4)}` : '') + ` ${v.unit === 'days' ? t('flight.days') : v.unit}`);
      for (const [name, b] of this.looks) b.classList.toggle('on', name === view.trip.view.name);
    }
    if (f) {
      const circle = f.orbit.high - f.orbit.low < 5;
      set('height', km(f.height));
      set('speed', `${f.speed.toLocaleString(document.documentElement.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} km/s`);
      set('high', circle ? km(f.height) : km(f.orbit.high));
      set('low', circle ? km(f.height) : f.orbit.low < 0 ? t('flight.ground') : km(f.orbit.low));
      set('period', `${fmt(f.orbit.period / 60, 3)} min`);
      set('gap', km(f.gap));
      set('used', `${fmt(Math.round(f.used * 1000), 4)} m/s`);
      set('fuel', `${fmt(Math.round(f.fuel * 1000), 4)} / ${fmt(TANK * 1000, 4)} m/s`);
    }
    if (d) {
      const small = (v: number, n: number) => v.toLocaleString(document.documentElement.lang, { minimumFractionDigits: n, maximumFractionDigits: n });
      set('gap', `${small(d.gap, 1)} m`);
      set('closing', `${small(Math.abs(d.closing) < 0.005 ? 0 : d.closing, 2)} m/s`);
      set('beside', `${small(d.beside, 1)} m`);
    }
  }
}
