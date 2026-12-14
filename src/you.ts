// The window 'You on other worlds': weight, jump (both worlds side by side, in true time and scale) and age (?you=mars).
// What is typed in stays in the memory of this page: not stored, not in links, not sent.
import type { Body, SolarSystem } from './astro/system';
import { JUMP, ageOn, gravity, jump, noGround, yearDays } from './astro/worlds';
import { el, makeWindow } from './dom';
import { fmt, fmtDuration, lang, t } from './i18n';
import { copyLink } from './share';
import { bodyName } from './targets';
import { TEXTURE_BASE } from './view/bodies';

const CHIPS = ['moon', 'mars', 'mercury', 'venus', 'jupiter', 'saturn', 'titan', 'pluto', 'ceres', 'phobos', 'bennu', 'sun'];
/** Colour of the sky over the ground, where there is air. */
const SKY: Record<string, string> = { earth: '#3f78b8', mars: '#a27a58', venus: '#b98a3c', titan: '#a8732c', jupiter: '#6d5a48', saturn: '#8a7a55', uranus: '#4c8f9c', neptune: '#2f58a8', sun: '#c85a10' };
const PERSON = `<svg viewBox="0 0 40 90" aria-hidden="true"><path d="M20 26V54M20 54 11 86M20 54 29 86M20 32 7 14M20 32 33 14" fill="none" stroke="#fff" stroke-width="6"
  stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="12" r="9" fill="#ffd9a0" stroke="#fff" stroke-width="3"/></svg>`;
/** How tall the person drawn is, metres. */
const TALL = 1.5;

const metres = (m: number) => (m < 1 ? `${fmt(m * 100, 2)} cm` : m < 1000 ? `${fmt(m)} m` : `${fmt(m / 1000)} km`);
const kilos = (kg: number) => (kg < 0.1 ? `${fmt(kg * 1000, 2)} g` : `${fmt(kg)} kg`);
const time = (s: number) => (s < 120 ? t('you.seconds', { n: fmt(s, 2) }) : s < 7200 ? t('you.minutes', { n: fmt(s / 60, 2) }) : t('you.hours', { n: fmt(s / 3600, 2) }));

export class You {
  private win: ReturnType<typeof makeWindow>;
  private body: Body;
  private earth: Body;
  private kg = 50;
  private born: number | null = null;
  private stage = el('div', { class: 'jumps' });
  private out = el('div', { 'aria-live': 'polite' });
  private chips = el('div', { class: 'chips' });
  private select = el('select') as HTMLSelectElement;
  private round = 0;

  /** pause: the main picture rests meanwhile. */
  constructor(private system: SolarSystem, private pause: (on: boolean) => void) {
    this.earth = system.get('earth')!;
    this.body = system.get('mars')!;
    this.win = makeWindow('you', () => this.fill(), () => t('about.close'));
    this.win.dialog.addEventListener('close', () => pause(false));
    this.select.addEventListener('change', () => this.choose(this.select.value));
  }

  /** Worlds whose pull is known. */
  fits(b: Body | undefined): b is Body {
    return !!b && gravity(b) != null && !b.lagrange && b.kind !== 'spacecraft';
  }

  open(id?: string) {
    const b = id ? this.system.get(id) : undefined;
    if (this.fits(b) && b !== this.earth) this.body = b;
    this.win.open();
    this.play(); // only now the window is open
    this.pause(true);
  }

  private choose(id: string) {
    this.body = this.system.get(id)!;
    this.show();
  }

  private fill(): { title: string; kids: (Node | string)[] } {
    const kg = el('input', { type: 'number', min: '1', max: '400', step: '1', value: String(this.kg), inputmode: 'decimal' }) as HTMLInputElement;
    kg.addEventListener('input', () => {
      if (!(+kg.value >= 1 && +kg.value <= 400)) return;
      this.kg = +kg.value;
      this.text();
    });
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const born = el('input', { type: 'date', min: '1900-01-01', max: day(Date.now()), value: this.born == null ? '' : day(this.born) }) as HTMLInputElement;
    born.addEventListener('change', () => {
      const ms = Date.parse(`${born.value}T12:00:00Z`);
      this.born = ms > Date.UTC(1900, 0, 1) && ms < Date.now() ? ms : null;
      this.text();
    });
    const worlds = this.system.bodies.filter(b => this.fits(b) && b !== this.earth);
    this.select.replaceChildren(...worlds.map(b => el('option', { value: b.id }, b.kind === 'moon' && b.id !== 'moon' ? `${bodyName(b)} (${bodyName(b.parentBody!)})` : bodyName(b))));
    this.chips.replaceChildren(...CHIPS.map(id => this.system.get(id)).filter(b => this.fits(b)).map(b => {
      const c = el('button', { class: 'chip', 'data-id': b.id }, bodyName(b));
      c.addEventListener('click', () => this.choose(b.id));
      return c;
    }));
    const link = el('button', { class: 'chip' }, '🔗 ' + t('you.share'));
    link.addEventListener('click', () => void copyLink(`${location.origin}${location.pathname}?you=${this.body.id}`));
    this.show();
    return { title: t('you.title'), kids: [
      el('div', { class: 'you-in' }, el('label', {}, t('you.kg'), kg), el('label', {}, t('you.born'), born)),
      el('p', { class: 'dim' }, t('you.private')),
      this.chips, el('label', { class: 'you-more' }, t('you.more'), this.select), this.stage, this.out,
      el('p', { class: 'dim' }, t('you.note', { high: metres(JUMP) })), el('div', { class: 'chips' }, link),
    ] };
  }

  private show() {
    this.select.value = this.body.id;
    for (const c of this.chips.children) c.classList.toggle('on', (c as HTMLElement).dataset.id === this.body.id);
    this.text();
    this.play();
  }

  private text() {
    const b = this.body, g = gravity(b)! / gravity(this.earth)!, j = jump(b, this.earth), year = yearDays(b), ours = b.parentBody === this.earth;
    const rows: [string, string][] = [[t('you.scale'), t('you.scaleText', { kg: kilos(this.kg * g), here: kilos(this.kg) })],
      [t('you.jump'), j ? t('you.jumpText', { high: metres(j.height), time: time(j.seconds) }) : t('you.jumpAway')]];
    if (year && this.born != null && !ours) {
      const a = ageOn(year, this.born, Date.now());
      rows.push([t('you.age'), t('you.ageText', { n: fmt(a.years), day: new Date(a.next).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }) })]);
    }
    if (year) rows.push([t('you.year'), ours ? t('you.yearMoon') : fmtDuration(year) + (this.born == null ? ` – ${t('you.yearAsk')}` : '')]);
    this.out.replaceChildren(el('h3', {}, bodyName(b)), el('table', { class: 'facts' }, ...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v)))),
      ...(noGround(b) ? [el('p', { class: 'note' }, t(b.kind === 'star' ? 'you.sun' : 'you.gas'))] : []));
  }

  /** Both jump at the same moment, again and again. */
  private play() {
    const round = ++this.round, push = Math.sqrt(2 * gravity(this.earth)! * JUMP);
    const worlds = [this.earth, this.body].map(body => ({ body, g: gravity(body)!, jump: jump(body, this.earth) }));
    // Metres the picture shows; who jumps higher leaves it at the top.
    const room = Math.min(11, Math.max(3, TALL + 0.3 + 1.15 * Math.max(...worlds.map(w => w.jump?.height ?? Infinity))));
    const people = worlds.map(({ body, g, jump: j }) => {
      const person = el('div', { class: 'person' }), ground = el('div', { class: 'ground' });
      person.innerHTML = PERSON;
      person.style.height = `${(TALL / room) * 100}%`;
      if (body.texture) ground.style.backgroundImage = `url(${TEXTURE_BASE}${body.texture}-small.jpg)`;
      const lines = Array.from({ length: Math.floor(room - 0.2) }, (_, m) => el('i', { style: `bottom:${((m + 1) / room) * 100}%` }, `${m + 1} m`));
      const air = el('div', { class: 'air' }, ...lines, person);
      air.style.background = `linear-gradient(#05070c, ${SKY[body.id] ?? '#11151f'})`;
      return { person, g, seconds: j?.seconds ?? Infinity, box: el('div', { class: 'world' }, air, ground, el('b', {}, bodyName(body)), el('span', {}, j ? metres(j.height) : '∞')) };
    });
    this.stage.replaceChildren(...people.map(p => p.box));
    const put = (p: (typeof people)[number], s: number) => {
      const y = s <= 0 || s >= p.seconds ? 0 : Math.max(0, push * s - (p.g * s * s) / 2);
      p.person.style.bottom = `${Math.min(150, (y / room) * 100)}%`;
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const p of people) put(p, push / p.g); // at the top
      return;
    }
    // Nobody waits for someone who has flown out of the picture.
    const rest = 0.5, long = Math.min(7, Math.max(...people.map(p => p.seconds))) + 2 * rest, start = performance.now();
    const step = () => {
      if (round !== this.round || !this.win.dialog.open) return;
      const s = (((performance.now() - start) / 1000) % long) - rest;
      for (const p of people) put(p, s);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}
