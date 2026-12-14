// The window 'Tonight in the sky': what can be seen from the user's place in the night that is coming; a click shows the sky at that moment.
// Always from the real time, whatever the clock of the view shows.
import { type CoverFile, coverAt } from './astro/cover';
import type { Pass } from './astro/passes';
import { SolarSystem } from './astro/system';
import { type Night, type Seen, nightAt } from './astro/tonight';
import { dateFromDays, daysFromDate } from './astro/time';
import { el, makeWindow } from './dom';
import { fmt, lang, t } from './i18n';
import { compassPoint, nextPasses, passButton } from './passlist';
import type { SkyPanel } from './skypanel';
import { bodyName } from './targets';
import type { App } from './view/app';

const PHASES = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
const IN_IT = ['sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const clock = (days: number) => new Date(dateFromDays(days)).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
const day = (days: number, weekday: 'short' | 'long' = 'short') => new Date(dateFromDays(days)).toLocaleDateString(lang, { weekday, day: 'numeric', month: 'long' });

interface Hooks {
  jump: (days: number) => void;
  /** Eclipses and meetings of planets between two moments, as buttons. */
  events: (from: number, to: number) => HTMLElement[];
}

export class Tonight {
  private win: ReturnType<typeof makeWindow>;
  private small: SolarSystem | null = null;
  /** Another "now" (from the address, to look at other nights). */
  private at: number | null = null;

  constructor(private app: App, private sky: SkyPanel, private hooks: Hooks) {
    this.win = makeWindow('tonight', close => this.fill(close), () => t('about.close'));
  }

  open(at: number | null = null) {
    this.at = at;
    this.win.open();
  }

  /** Comets or satellites have been loaded while the window is open. */
  refresh() {
    if (!this.win.dialog.open) return;
    const { scrollTop } = this.win.dialog;
    this.win.open();
    this.win.dialog.scrollTop = scrollTop;
  }

  private fill(close: () => void): { title: string; kids: (Node | string)[] } {
    const { system } = this.app, now = this.at ?? daysFromDate(Date.now()), { place, sqm } = this.sky.here;
    this.small ??= new SolarSystem(system.bodies.filter(b => IN_IT.includes(b.id)));
    const comets = system.bodies.filter(b => b.comet).map(b => [b.id, b.comet!] as [string, NonNullable<typeof b.comet>]);
    const night = nightAt(this.small, place, now, sqm, comets);
    const locate = el('button', { class: 'item' }, '📍 ' + t('sky.locate'));
    locate.addEventListener('click', () => this.sky.locate(() => this.refresh()));
    const head = [el('p', { class: 'dim' }, t(this.sky.known ? 'tonight.place' : 'tonight.example', { lat: fmt(place.lat), lon: fmt(place.lon) })), locate];
    if (!night) return { title: t('tonight.title'), kids: [...head, el('p', {}, t('tonight.noNight'))] };

    const go = (days: number, az: number, alt: number, fov: number) => () => {
      close();
      document.body.classList.remove('side-open');
      this.hooks.jump(days);
      this.sky.open(undefined, { az, alt: Math.max(alt, 8), fov });
    };
    const row = (icon: string, name: string, text: string, click?: () => void) => {
      const b = el(click ? 'button' : 'div', { class: 'tonight-row' }, el('span', { class: 'icon', 'aria-hidden': 'true' }, icon), el('span', {}, el('b', {}, name), el('span', {}, text)));
      if (click) b.addEventListener('click', click);
      return b;
    };
    const name = (id: string) => {
      const b = system.get(id);
      return b ? bodyName(b) : id;
    };
    const seen = (icon: string, s: Seen, how: string) => row(icon, name(s.id), `${this.when(s)} ${t('tonight.best', { time: clock(s.best.days), dir: compassPoint(s.best.az), alt: fmt(Math.round(s.best.alt)) })} ${how}`,
      go(s.best.days, s.best.az, s.best.alt, 60));

    const iss = el('div');
    const station = system.get('sat-25544');
    if (station && this.at == null) {
      iss.append(row('🛰️', name(station.id), t('tonight.computing')));
      // A second of computing: after the window is there.
      setTimeout(() => iss.replaceChildren(...this.passes(nextPasses(system, station, place), night).map(({ text, pass }) => {
        const r = row('🛰️', name(station.id), text, pass && (() => {
          close();
          this.sky.showPass(station, pass);
        }));
        return pass ? el('div', { class: 'event-row' }, r, passButton(station, pass)) : r;
      })), 30);
    }
    const clouds = el('div');
    // Only with the user's own place: what the weather is like in Frankfurt helps nobody else.
    if (this.sky.known && this.at == null) {
      void this.cover().then(f => {
        const c = f && coverAt(f, place.lat, place.lon, now);
        if (c) clouds.append(row({ clear: '✅', some: '⛅', cloudy: '☁️' }[c.cover], t(`tonight.clouds.${c.cover}`), t(`tonight.clouds.${c.cover}Text`, { time: clock(c.time) })));
      });
    }
    const soon = this.hooks.events(night.start, night.start + 21);
    const m = night.moon;
    return { title: t('tonight.title'), kids: [
      ...head,
      clouds,
      el('h3', {}, t('tonight.night', { day: day(night.start, 'long') })),
      row('🌇', this.light(night), night.dark ? t('tonight.dark', { from: clock(night.dark[0]), to: clock(night.dark[1]) }) : t('tonight.neverDark')),
      row(PHASES[place.lat < 0 ? (8 - m.phase) % 8 : m.phase], `${t('tonight.moon')}: ${t(`tonight.phase.${m.phase}`)}`, this.moon(night),
        m.best ? go(m.best.days, m.best.az, m.best.alt, 40) : undefined),
      ...night.meetings.map(x => row('✨', t('tonight.meeting', { a: name(x.ids[0]), b: name(x.ids[1]) }),
        t('tonight.apart', { deg: fmt(x.degrees, 2), time: clock(x.when.days), dir: compassPoint(x.when.az) }), go(x.when.days, x.when.az, x.when.alt, 25))),
      ...night.showers.map(x => row('🌠', x.shower[lang], `${t('tonight.shower', { n: fmt(Math.round(x.rate)), time: clock(x.best.days) })} ${t('tonight.peak', { day: day(x.peak) })}`,
        go(x.best.days, x.best.az, Math.max(28, Math.min(50, x.best.alt - 15)), 95))),
      el('h3', {}, t('tonight.planets')),
      ...(night.planets.length ? night.planets.map(p => seen('🪐', p, t(`tonight.bright.${p.mag < -1.5 ? 'most' : p.mag < 0.5 ? 'very' : p.mag < 2.5 ? 'star' : 'faint'}`))) : [el('p', {}, t('tonight.noPlanets'))]),
      ...night.glass.map(p => seen('🔭', p, t('tonight.glass'))),
      ...(night.comets.length ? [el('h3', {}, t('tonight.comets')), ...night.comets.map(c => seen('☄️', c, t('tonight.comet', { mag: fmt(c.mag, 2) })))] : []),
      ...(iss.children.length ? [el('h3', {}, t('tonight.station')), iss] : []),
      ...(soon.length ? [el('h3', {}, t('tonight.soon')), ...soon] : []),
      el('p', { class: 'dim' }, t('tonight.note')),
    ] };
  }

  /** The cloud cover made with the newest cloud picture; null without it (e.g. while developing). */
  private cover(): Promise<CoverFile | null> {
    return fetch(`${import.meta.env.BASE_URL}data/clouds.cover.json`, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null);
  }

  private light(n: Night): string {
    if (n.sunset == null && n.sunrise == null) return t('tonight.noDay');
    return [n.sunset != null ? t('tonight.sunset', { time: clock(n.sunset) }) : '', n.sunrise != null ? t('tonight.sunrise', { time: clock(n.sunrise) }) : ''].filter(Boolean).join(', ');
  }

  private when(s: Seen): string {
    const v = { from: clock(s.from), to: clock(s.to) };
    return t(s.evening && s.morning ? 'tonight.all' : s.evening ? 'tonight.until' : s.morning ? 'tonight.from' : 'tonight.between', v);
  }

  private moon({ moon: m }: Night): string {
    const way = !m.best ? t('tonight.moon.no') : m.rise == null && m.set == null ? t('tonight.moon.all')
      : (m.rise != null && m.set != null && m.rise > m.set ? ['set', 'rise'] as const : ['rise', 'set'] as const)
        .filter(k => m[k] != null).map(k => t(`tonight.moon.${k}`, { time: clock(m[k]!) })).join(' ');
    return `${t('sky.lit', { x: fmt(Math.round(m.illuminated * 100)) })}. ${way} ${t('tonight.moon.full', { day: day(m.nextFull) })}`;
  }

  private passes(all: Pass[], n: Night): { text: string; pass?: Pass }[] {
    const text = (p: Pass) => t('tonight.pass', { from: clock(p.start.days), to: clock(p.end.days), dir: compassPoint(p.start.az), alt: fmt(Math.round(p.top.alt)) });
    const here = all.filter(p => p.start.days >= n.start - 0.02 && p.start.days < (n.sunrise ?? n.start + 1));
    if (here.length) return here.map(p => ({ text: text(p), pass: p }));
    return all.length ? [{ text: t('tonight.passLater', { day: day(all[0].start.days) }) + ' ' + text(all[0]), pass: all[0] }] : [{ text: t('tonight.noPass') }];
  }
}
