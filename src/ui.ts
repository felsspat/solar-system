// HTML around the 3D view: list of bodies, search, info panel with Wikipedia, time controls, switches.
import { RINGS } from './view/rings';
import { About } from './about';
import { Compare } from './compare';
import { el, say } from './dom';
import { announce, nameControls, setupKeys } from './keys';
import { passList } from './passlist';
import { share, viewLink } from './share';
import { filmWindow, videoBox } from './videos';
import { WayFinder } from './way';
import { type Entry, Welcome } from './welcome';
import { You } from './you';
import { EventList } from './eventlist';
import { SkyPanel } from './skypanel';
import { Tonight } from './tonight';
import { TOURS, Tours } from './tours';
import { periodDays, planetRadius, semiMajorAxisAu, starPosKm, EARTH_RADIUS_KM } from './astro/exo';
import { AU_KM, PC_LY, length, scale, sub } from './astro/math';
import { AT_LAGRANGE, MU_STABLE, isMainPair, massShare } from './astro/lagrange';
import type { Body } from './astro/system';
import { sunlight } from './astro/attitude';
import { CRAFT_MODELS } from './view/models';
import type { Flare } from './astro/sun';
import { dateFromDays, daysFromDate } from './astro/time';
import type { ExoplanetData, WikiLink } from './data/types';
import { fmt, fmtDeg, fmtSci, fmtDistance, fmtDuration, fmtLightTime, lang, setLang, t } from './i18n';
import { bodyName, flybyNow, type Target, targetKey, targetName } from './targets';
import type { App, Settings } from './view/app';

const G = 6.6743e-20; // km³/(kg s²)
const EARTH_MASS = 5.9722e24;
const RATES = [1 / 86400, 60 / 86400, 600 / 86400, 1 / 24, 1, 7, 30.4375, 365.25, 3652.5];
const RATE_KEYS = ['', 'unit.minute', 'unit.tenMinutes', 'unit.hour', 'unit.day', 'unit.week', 'unit.month', 'unit.year', 'unit.decade'];

/** Stations bright enough to look out for. */
const ISS = 'sat-25544', PASSES = [ISS, 'sat-48274'];
const $ = (id: string) => document.getElementById(id)!;

/** A button that is loading something shows a turning ring. */
function busy(b: HTMLElement, on: boolean) {
  b.classList.toggle('busy', on);
  if (on) b.setAttribute('aria-busy', 'true');
  else b.removeAttribute('aria-busy');
}

export class Ui {
  private rateIndex = 0;
  private reverse = false;
  private summaries = new Map<string, Promise<{ extract?: string; thumbnail?: { source: string } } | null>>();

  readonly about: About;
  readonly sky: SkyPanel;
  readonly events: EventList;
  readonly tours: Tours;
  readonly tonight: Tonight;
  readonly compare: Compare;
  readonly you: You;
  readonly way: WayFinder;
  readonly welcome: Welcome;

  constructor(private app: App) {
    this.about = new About(app.system);
    this.sky = new SkyPanel(app, $('side'), () => this.setTime(daysFromDate(Date.now())), days => this.setTime(days));
    this.events = new EventList(app, this.sky, days => this.setTime(days));
    this.tonight = new Tonight(app, this.sky, { jump: days => this.setTime(days), events: (a, b) => this.events.soon(a, b) });
    $('tonight-open').addEventListener('click', () => {
      document.body.classList.remove('side-open');
      this.tonight.open();
    });
    filmWindow.changed = on => { app.resting = on; };
    this.compare = new Compare(app.system, on => { app.resting = on; });
    $('compare-open').addEventListener('click', () => {
      document.body.classList.remove('side-open');
      const b = app.focus.type === 'body' && app.focus.body.radius && app.focus.body.id !== 'earth' ? app.focus.body.id : 'jupiter';
      this.compare.open('earth', b);
    });
    this.you = new You(app.system, on => { app.resting = on; });
    $('you-open').addEventListener('click', () => {
      document.body.classList.remove('side-open');
      this.you.open(app.focus.type === 'body' ? app.focus.body.id : undefined);
    });
    this.way = new WayFinder(app, this.sky);
    this.sky.openWay = () => this.way.open();
    this.welcome = new Welcome(this.entries());
    $('guide').addEventListener('click', () => this.welcome.open());
    $('share').addEventListener('click', () => void share(viewLink(app, location.origin + location.pathname, this.tours.running), app));
    setupKeys(app, {
      play: () => $('t-play').click(), faster: () => this.step(1), slower: () => this.step(-1), now: () => this.setTime(daysFromDate(Date.now())),
      help: () => this.welcome.open(), touring: () => !!this.tours.running,
      back: () => {
        const open = document.body.classList;
        if (open.contains('side-open') || open.contains('info-open')) open.remove('side-open', 'info-open');
        else if (app.sky) this.sky.close();
      },
    });
    this.tours = new Tours(app, this.sky, {
      find: key => {
        const target = parseKey(app, key), m = target?.type === 'body' ? target.body.craft?.mission : undefined;
        if (!m || m.ready) return target;
        if (!m.failed) void m.load();
        return null;
      },
      setTime: (days, rate) => this.setTime(days, rate), openEvents: () => this.events.open(),
    });
    $('tours-open').addEventListener('click', () => {
      document.body.classList.remove('side-open');
      this.tours.choose();
    });
    $('events-open').addEventListener('click', () => {
      document.body.classList.remove('side-open');
      this.events.open();
    });
    app.onJump = (days, f) => {
      this.setTime(days);
      say(t('craft.jumped', { name: targetName(f), date: new Date(dateFromDays(days)).toLocaleDateString(lang, { timeZone: 'UTC', dateStyle: 'medium' }) }), 8);
    };
    app.onFocus(f => {
      this.showInfo();
      announce(t('a11y.chosen', { name: targetName(f), kind: this.kindLine(f) }));
    });
    $('lang').addEventListener('click', () => {
      setLang(lang === 'de' ? 'en' : 'de', true);
      // The language of the link that led here no longer counts, also after loading anew.
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      history.replaceState(history.state, '', url);
      this.renderAll();
    });
    $('menu').addEventListener('click', () => document.body.classList.toggle('side-open'));
    // On a phone the info panel is a strip with the name; a tap on it opens and closes the rest.
    $('info').addEventListener('click', e => {
      if ((e.target as HTMLElement).closest('h2, .kind')) document.body.classList.toggle('info-open');
    });
    app.onFocus(() => document.body.classList.remove('info-open'));
    // What the panels at the bottom cover, so the picture's middle stays in sight.
    const phone = window.matchMedia('(max-width: 800px) and (orientation: portrait)');
    const flat = window.matchMedia('(max-height: 500px) and (orientation: landscape)');
    const measure = () => {
      if (flat.matches) {
        app.setCovered(0, document.body.classList.contains('touring') ? $('tour').offsetWidth : 0);
        return;
      }
      const panel = document.body.classList.contains('touring') ? $('tour') : $('info');
      const top = [panel, $('bar')].map(p => p.getBoundingClientRect()).filter(r => r.height).map(r => r.top);
      if (app.demo && !phone.matches) {
        app.setCovered(window.innerHeight - $('bar').getBoundingClientRect().top, 0);
        return;
      }
      app.setCovered(phone.matches && !document.body.classList.contains('info-open') ? Math.max(0, window.innerHeight - Math.min(window.innerHeight, ...top)) : 0, 0);
    };
    const watch = new ResizeObserver(measure);
    for (const id of ['info', 'tour', 'bar']) watch.observe($(id));
    window.addEventListener('resize', measure);
    this.setupSearch();
    this.setupTime();
    this.renderAll();
    setInterval(() => this.tick(), 250);
  }

  /** What the first window offers. */
  private entries(): Entry[] {
    const { app } = this, body = (id: string) => ({ type: 'body', body: app.system.get(id)! }) as const;
    const space = () => { if (app.sky) this.sky.close(); };
    return [
      { icon: '🌍', key: 'earth', go: () => {
        space();
        app.setFocus(body('earth'));
        document.querySelector<HTMLButtonElement>('#info .item.clouds:not(.second)')?.click();
      } },
      { icon: '☀️', key: 'sun', go: () => {
        space();
        if (app.sun?.best) app.playFlare(app.sun.best);
        else app.setFocus(body('sun'), false, { dist: 3e6 });
      } },
      { icon: '🚀', key: 'tour', go: () => this.tours.start('voyager') },
      { icon: '🌙', key: 'tonight', go: () => this.tonight.open() },
      { icon: '🔭', key: 'sky', go: () => this.sky.open() },
      { icon: '🛰️', key: 'iss', go: () => {
        space();
        if (app.system.get(ISS)) app.setFocus(body(ISS));
        document.body.classList.add('info-open');
      } },
      { icon: '⚖️', key: 'compare', go: () => this.compare.open() },
      { icon: '🧑‍🚀', key: 'you', go: () => this.you.open() },
    ];
  }

  /** Switches the wind on the Earth on and off (the same as the switch in the menu). */
  private windButton() {
    const app = this.app, b = el('button', { class: 'item clouds second', 'aria-pressed': String(app.settings.wind) });
    const loading = () => app.settings.wind && !app.wind && !this.windFailed;
    const name = () => {
      b.textContent = t(loading() ? 'wind.loadingButton' : app.settings.wind ? 'wind.hide' : 'wind.show');
      busy(b, loading());
    };
    name();
    // Loaded in a frame of the picture, shown by main.ts redrawing the panel; until then the ring turns.
    const tick = this.cloudTick;
    let was = loading();
    this.cloudTick = () => {
      tick?.();
      if (was !== loading()) name();
      was = loading();
    };
    b.addEventListener('click', () => {
      this.app.settings.wind = !this.app.settings.wind;
      this.app.saveSettings();
      this.renderSwitches();
      this.showInfo();
    });
    return b;
  }
  /** wind.json could not be loaded. */
  noWind() {
    this.windFailed = true;
    if (this.app.focus.type === 'body' && this.app.focus.body.id === 'earth') this.showInfo();
  }
  private windFailed = false;

  private auroraButton() {
    const b = el('button', { class: 'item clouds second' }, t('aurora.show'));
    b.addEventListener('click', () => this.app.showAurora());
    return b;
  }

  /** When a station can be seen from the user's place. */
  private passBox(b: Body): HTMLElement[] {
    const where = el('button', { class: 'item' }, '📍 ' + t('pass.locate')), other = el('button', { class: 'item' }, '✏️ ' + t('pass.other'));
    where.addEventListener('click', () => this.sky.locate(() => this.showInfo()));
    other.addEventListener('click', () => this.sky.open());
    return [el('h3', {}, t('pass.title')), ...passList(this.app.system, b, this.sky.place, p => this.sky.showPass(b, p)), where, other];
  }

  /** Jumps to a time; from there forwards at one of the speeds (0: real time). */
  private setTime(days: number, rateIndex = 0) {
    this.app.days = days;
    this.rateIndex = rateIndex;
    this.reverse = false;
    this.app.paused = false;
    this.applyRate();
  }

  renderAll() {
    document.title = t('title');
    $('lang').textContent = t('language');
    ($('search') as HTMLInputElement).placeholder = t('search');
    $('help').textContent = t('help');
    $('scale-note').textContent = t('scaleNote');
    const more = el('button', { class: 'link-button' }, t('about.open'));
    more.addEventListener('click', () => this.about.open());
    $('credits').replaceChildren(t('credits') + ' ', more, ' · ', el('a', { href: `./${lang}/` }, t('page.about')));
    // Phones have no room for the line at the bottom: the same in the menu.
    const again = el('button', { class: 'link-button' }, t('about.open'));
    again.addEventListener('click', () => this.about.open());
    $('side-more').replaceChildren(again, el('p', {}, el('a', { href: `./${lang}/` }, t('page.about'))), el('p', {}, t('credits')));
    $('menu').setAttribute('aria-label', t('menu'));
    $('tonight-open').textContent = '🌙 ' + t('tonight.title');
    $('events-open').textContent = '📅 ' + t('event.open');
    $('tours-open').textContent = '🧭 ' + t('tour.title');
    $('compare-open').textContent = '⚖️ ' + t('compare.title');
    $('you-open').textContent = '🧑‍🚀 ' + t('you.title');
    for (const [id, icon, key] of [['share', '🔗', 'share.button'], ['guide', '?', 'welcome.button']]) {
      $(id).textContent = icon;
      $(id).title = t(key);
      $(id).setAttribute('aria-label', t(key));
    }
    nameControls();
    this.tours.render();
    this.renderSwitches();
    this.sky.render();
    this.renderTree();
    this.showInfo();
    this.tick();
  }

  // ---------- list ----------
  renderTree() {
    const app = this.app;
    const tree = $('tree');
    tree.replaceChildren();
    const item = (target: Target, label: string, extra = '') => {
      const a = el('button', { class: 'item', 'data-key': targetKey(target) }, label);
      if (extra) a.append(el('span', { class: 'extra' }, extra));
      a.addEventListener('click', () => {
        app.setFocus(target);
        document.body.classList.remove('side-open');
      });
      return a;
    };
    const numbered = new Set(['asteroid', 'trojan', 'centaur']);
    const body = (b: Body) => item({ type: 'body', body: b }, bodyName(b), numbered.has(b.kind) && b.number ? `(${b.number})` : '');
    const bySize = (a: Body, b: Body) => (b.radius ?? 0) - (a.radius ?? 0);
    const withMoons = (b: Body) => {
      const moons = b.children.filter(c => c.kind === 'moon').sort(bySize);
      if (!moons.length) return body(b);
      const d = el('details', { class: 'moons' }, el('summary', {}, body(b), el('span', { class: 'extra' }, moons.length === 1 ? t('tree.moon') : t('tree.moons', { count: moons.length }))));
      d.append(...moons.map(body));
      return d;
    };
    const section = (title: string, kids: Node[], open = false) => {
      const d = el('details', open ? { open: '' } : {}, el('summary', { class: 'section' }, title));
      d.append(...kids);
      return d;
    };
    const sun = app.system.get('sun')!;
    const top = sun.children;
    tree.append(body(sun));
    tree.append(section(t('tree.planets'), top.filter(b => b.kind === 'planet').map(withMoons), true));
    tree.append(section(t('tree.dwarfs'), top.filter(b => b.kind === 'dwarf').map(withMoons)));
    tree.append(section(t('tree.asteroids'), top.filter(b => ['asteroid', 'trojan', 'centaur'].includes(b.kind))
      .sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9)).map(withMoons)));
    tree.append(section(t('tree.tnos'), top.filter(b => b.kind === 'tno').map(withMoons)));
    const comets = app.system.bodies.filter(b => b.comet);
    if (comets.length) {
      tree.append(section(t('tree.comets'), [
        el('div', { class: 'subhead' }, t('tree.interstellar')), ...comets.filter(b => b.comet!.interstellar).map(body),
        el('div', { class: 'subhead' }, t('tree.ownComets')), ...comets.filter(b => !b.comet!.interstellar).map(body)]));
    }
    tree.append(section(t('tree.hypothetical'), top.filter(b => b.kind === 'hypothetical').map(body)));
    const pairs = app.system.bodies.filter(isMainPair);
    tree.append(section(t('tree.lagrange'), pairs.map(of => {
      const d = el('details', { class: 'moons' }, el('summary', {}, `${bodyName(of.parentBody!)}–${bodyName(of)}`));
      d.append(...this.lagrangeOf(of).map(body));
      return d;
    })));
    this.craftButtons = [];
    const craft = app.system.bodies.filter(b => b.kind === 'spacecraft');
    if (craft.length) {
      const kinds = ['station', 'telescope', 'probe', 'crewed', 'moon', 'mars', 'earth', 'weather'];
      const kids: Node[] = [];
      for (const k of kinds) {
        const list = craft.filter(b => (b.craft?.rover ? 'mars' : b.craft?.apollo ? 'moon' : b.craft?.kind) === k);
        if (!list.length) continue;
        kids.push(el('div', { class: 'subhead' }, t(`craft.group.${k}`)), ...list.map(b => {
          const btn = body(b) as HTMLButtonElement;
          this.craftButtons.push({ body: b, btn });
          return btn;
        }));
      }
      tree.append(section(t('tree.spacecraft'), kids));
    }
    if (app.stars.length) {
      const hosts = app.stars.filter(s => s.planets).slice(0, 80);
      tree.append(section(t('tree.stars'), hosts.map(s => item({ type: 'star', star: s }, s.name,
        `${fmt(length(s.pos), 2)} ${t('ly')}`))));
    }
    this.markFocus();
  }

  /** Spacecraft in the list: grey while their place is unknown (not launched yet, outside the data). Checked again and again: just
   *  loaded they have no place before the next frame, and the time can jump. */
  private craftButtons: { body: Body; btn: HTMLButtonElement }[] = [];
  private updateCraftButtons() {
    for (const { body, btn } of this.craftButtons) {
      const off = !body.craft?.mission && !this.app.system.known(body);
      if (btn.disabled === off) continue;
      btn.disabled = off;
      btn.title = off ? t('craft.unknownNow') : '';
    }
  }

  private markFocus() {
    const key = targetKey(this.app.focus);
    for (const b of document.querySelectorAll<HTMLElement>('#tree .item')) b.classList.toggle('active', b.dataset.key === key);
  }

  private renderSwitches() {
    const box = $('switches');
    box.replaceChildren();
    for (const key of ['orbits', 'labels', 'moons', 'small', 'stars', 'milkyWay', 'hypothetical', 'constellations', 'spacecraft', 'comets', 'belt', 'lagrange', 'wind'] as (keyof Settings)[]) {
      const input = el('input', { type: 'checkbox' }) as HTMLInputElement;
      input.checked = this.app.settings[key];
      input.addEventListener('change', () => {
        this.app.settings[key] = input.checked;
        this.app.saveSettings();
        if (key === 'wind') this.showInfo();
      });
      box.append(el('label', {}, input, t(`show.${key}`)));
    }
  }

  /** The five Lagrange points a body has with what it orbits (none when a mass is unknown). */
  private lagrangeOf(b: Body): Body[] {
    return [1, 2, 3, 4, 5].map(p => this.app.system.get(`${b.id}-l${p}`)).filter((p): p is Body => !!p?.lagrange);
  }

  // ---------- search ----------
  private setupSearch() {
    const input = $('search') as HTMLInputElement;
    const out = $('results');
    const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    input.addEventListener('input', () => {
      const q = norm(input.value.trim());
      out.replaceChildren();
      if (q.length < 1) return;
      const hits: { target: Target; label: string; extra: string; score: number }[] = [];
      const consider = (target: Target, names: (string | undefined)[], label: string, extra: string, weight: number) => {
        let best = -1;
        for (const n of names) {
          if (!n) continue;
          const v = norm(n);
          const s = v === q ? 3 : v.startsWith(q) ? 2 : v.includes(q) ? 1 : -1;
          best = Math.max(best, s);
        }
        if (best >= 0) hits.push({ target, label, extra, score: best * 10 + weight });
      };
      for (const b of this.app.system.bodies) {
        consider({ type: 'body', body: b }, [b.name, b.nameDe, b.designation, b.number ? `${b.number}` : undefined], bodyName(b),
          t(`kind.${b.kind}`), b.kind === 'planet' ? 5 : b.kind === 'moon' ? 2 : b.lagrange ? -12 : 3); // the many Lagrange points last
      }
      for (const s of this.app.stars) {
        consider({ type: 'star', star: s }, [s.name, s.proper], s.name, t(s.planets ? 'kind.host' : 'kind.star'), s.planets ? 2 : 1);
        for (const p of s.planets ?? []) consider({ type: 'exo', star: s, planet: p }, [p.name], p.name, t('kind.exoplanet'), 1);
      }
      hits.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
      announce(t('a11y.hits', { n: String(Math.min(14, hits.length)) }));
      if (!hits.length) out.append(el('div', { class: 'none' }, t('noResults')));
      for (const h of hits.slice(0, 14)) {
        const b = el('button', { class: 'item' }, h.label, el('span', { class: 'extra' }, h.extra));
        b.addEventListener('click', () => {
          this.app.setFocus(h.target);
          input.value = '';
          out.replaceChildren();
          document.body.classList.remove('side-open');
        });
        out.append(b);
      }
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') (out.querySelector('button') as HTMLButtonElement | null)?.click();
      if (e.key === 'Escape') { input.value = ''; out.replaceChildren(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); out.querySelector('button')?.focus(); }
    });
    // Arrows go through the hits.
    out.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...out.querySelectorAll('button')], to = all.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1);
      (to < 0 ? input : all[Math.min(all.length - 1, to)]).focus();
    });
  }

  // ---------- time ----------
  private setupTime() {
    $('t-now').addEventListener('click', () => this.setTime(daysFromDate(Date.now())));
    $('t-play').addEventListener('click', () => { this.app.paused = !this.app.paused; this.tick(); });
    $('t-faster').addEventListener('click', () => this.step(1));
    $('t-slower').addEventListener('click', () => this.step(-1));
    $('t-reverse').addEventListener('click', () => { this.reverse = !this.reverse; this.applyRate(); });
    const date = $('t-date') as HTMLInputElement;
    date.addEventListener('change', () => {
      const ms = Date.parse(date.value + 'Z');
      if (Number.isFinite(ms)) this.app.days = daysFromDate(ms);
    });
  }

  private step(d: number) {
    if (this.tours.pace(d)) return;
    this.rateIndex = Math.max(0, Math.min(RATES.length - 1, this.rateIndex + d));
    this.app.paused = false;
    this.applyRate();
  }

  private applyRate() {
    this.app.rate = RATES[this.rateIndex] * (this.reverse ? -1 : 1);
    this.tick();
  }

  private tick() {
    this.updateCraftButtons();
    this.sky.update();
    this.tours.tick();
    const app = this.app;
    const date = new Date(dateFromDays(app.days));
    const valid = Number.isFinite(date.getTime());
    $('t-text').textContent = valid ? date.toLocaleString(lang, { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC' : '–';
    const dateInput = $('t-date') as HTMLInputElement;
    if (document.activeElement !== dateInput && valid && date.getUTCFullYear() > 0 && date.getUTCFullYear() < 10000) {
      dateInput.value = date.toISOString().slice(0, 16);
    }
    const rateText = app.demo ? t('flight.rate', { n: fmt(app.demo.model.rate, 3) }) : app.cloudsPlaying ? t('clouds.rate') : app.flarePlaying ? t('sun.rate') : this.rateIndex === 0 ? t('time.rate.realtime') : t('time.rate.perSecond', { amount: t(RATE_KEYS[this.rateIndex]) });
    $('t-rate').textContent = rateText + (this.reverse ? ` (${t('time.reversed')})` : '');
    $('t-play').textContent = app.paused ? '▶' : '⏸';
    $('t-play').title = app.paused ? t('time.play') : t('time.pause');
    $('t-now').textContent = t('time.now');
    $('t-faster').title = t('time.faster');
    $('t-slower').title = t('time.slower');
    $('t-reverse').title = t('time.reverse');
    $('t-reverse').classList.toggle('on', this.reverse);
    $('distance').textContent = app.sky ? t('sky.fov', { value: fmt(app.controls.distance, 2) })
      : t('distance', { value: fmtDistance(app.controls.distance) });
    this.updateFacts();
  }

  // ---------- info panel ----------
  private factsBox: HTMLElement | null = null;

  showInfo() {
    const f = this.app.focus;
    const box = $('info');
    box.replaceChildren();
    // On phones the name opens the rest: also with the keyboard.
    const name = el('h2', window.matchMedia('(max-width: 800px), (max-height: 500px)').matches ? { tabindex: '0', role: 'button' } : {}, targetName(f));
    name.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      name.click();
    });
    box.append(name, el('div', { class: 'kind' }, this.kindLine(f)));
    this.cloudTick = null;
    // What one can do here comes first, not below the figures.
    if (f.type === 'body' && f.body.id === 'earth' && this.app.cloudHours.length > 1) box.append(this.cloudButton());
    if (f.type === 'body' && f.body.id === 'earth' && this.app.aurora) box.append(this.auroraButton());
    if (f.type === 'body' && f.body.id === 'earth') box.append(this.windButton());
    if (f.type === 'body' && CRAFT_MODELS[f.body.id]) box.append(this.modelButton(f.body));
    if (f.type === 'body' && f.body.comet?.nucleus) {
      const b = f.body, near = el('button', { class: 'item clouds' }, t('comet.showNucleus', { mb: fmt(b.comet!.nucleus!.mb) }));
      let close = false;
      near.addEventListener('click', () => (close ? this.app.setFocus({ type: 'body', body: b }) : this.app.showNucleus(b)));
      this.cloudTick = () => {
        const now = this.app.controls.distance < 1000;
        if (now !== close) near.textContent = now ? t('comet.showTail') : t('comet.showNucleus', { mb: fmt(b.comet!.nucleus!.mb) });
        close = now;
      };
      box.append(near);
    }
    const tour = f.type === 'body' && TOURS.find(x => x.id === f.body.craft?.mission?.tour);
    if (tour) {
      const go = el('button', { class: 'item clouds' }, `▶ ${t('craft.tour', { n: String(tour.stops.length) })}`);
      go.addEventListener('click', () => this.tours.start(tour.id));
      box.append(go);
    }
    if (f.type === 'body' && f.body.id === 'sun' && this.app.sun?.best) box.append(this.flareButton(this.app.sun.best));
    const key = this.app.sky && this.way.keyOf(f);
    if (key) {
      const lead = el('button', { class: 'item clouds' }, '🎯 ' + t('way.lead'));
      lead.addEventListener('click', () => { if (!this.way.start(key)) this.way.open(); });
      box.append(lead);
    }
    this.factsBox = el('table', { class: 'facts' });
    box.append(this.factsBox);
    this.updateFacts();
    if (f.type === 'body' && PASSES.includes(f.body.id)) box.append(...this.passBox(f.body));
    if (!this.app.sky && f.type === 'body' && f.body.id !== 'earth' && this.you.fits(f.body)) {
      const you = el('button', { class: 'item' }, '🧑‍🚀 ' + t('you.here'));
      you.addEventListener('click', () => this.you.open(f.body.id));
      box.append(you);
    }
    for (const n of this.notes(f)) box.append(el('p', { class: 'note' }, n));
    if (f.type === 'star' && f.star.planets?.length) {
      const list = el('div', { class: 'planets' }, el('h3', {}, `${t('fact.planets')} (${f.star.planets.length})`));
      for (const p of f.star.planets) {
        const b = el('button', { class: 'item' }, p.name, el('span', { class: 'extra' }, p.a ? `${fmt(p.a)} ${t('au')}` : ''));
        b.addEventListener('click', () => this.app.setFocus({ type: 'exo', star: f.star, planet: p }));
        list.append(b);
      }
      box.append(list);
    }
    if (f.type === 'exo') {
      const b = el('button', { class: 'item' }, '↑ ' + f.star.name);
      b.addEventListener('click', () => this.app.setFocus({ type: 'star', star: f.star }));
      box.append(b);
    }
    if (f.type === 'body' && CRAFT_MODELS[f.body.id]) box.append(el('p', { class: 'note' }, t(`model.${CRAFT_MODELS[f.body.id].file}`)));
    if (f.type === 'body' && f.body.papers) box.append(this.paperBox(f.body));
    // Who is at a Lagrange point, and from a spacecraft there: why.
    if (f.type === 'body') {
      const go = (id: string, text: string) => {
        const target = this.app.system.get(id);
        if (!target) return;
        const btn = el('button', { class: 'item' }, text);
        btn.addEventListener('click', () => this.app.setFocus({ type: 'body', body: target }));
        box.append(btn);
      };
      const points = this.lagrangeOf(f.body);
      if (points.length) {
        const row = el('div', { class: 'lpoints' });
        for (const p of points) {
          const btn = el('button', { title: bodyName(p) }, `L${p.lagrange!.point}`);
          btn.addEventListener('click', () => this.app.setFocus({ type: 'body', body: p }));
          row.append(btn);
        }
        box.append(el('h3', {}, `${t('tree.lagrange')} ${bodyName(f.body.parentBody!)}–${bodyName(f.body)}`), row);
      }
      const here = Object.entries(AT_LAGRANGE).filter(([, l]) => l === f.body.id).map(([id]) => id);
      if (here.length) {
        box.append(el('h3', {}, t('lagrange.here')));
        for (const id of here) go(id, '→ ' + bodyName(this.app.system.get(id) ?? f.body));
      }
      const home = AT_LAGRANGE[f.body.id];
      if (home) {
        box.append(el('p', { class: 'note' }, t(f.body.craft ? 'lagrange.craftNote' : 'lagrange.trojanNote', { point: bodyName(this.app.system.get(home)!) })));
        go(home, '→ ' + bodyName(this.app.system.get(home)!));
      }
    }
    box.append(...videoBox(f.type === 'body' ? f.body.id : f.type === 'exo' || f.star.planets?.length ? 'exoplanets' : ''));
    if (f.type === 'body' && f.body.id === 'sun') box.append(...this.flareList());
    const events = f.type === 'body' ? this.events.of(f.body.id) : [];
    if (events.length) {
      // Short-period comets come round dozens of times: those around the time shown.
      const next = events.findIndex(e => e.days > this.app.days - 0.5);
      const from = Math.max(0, Math.min(events.length - 12, (next < 0 ? events.length : next) - (events[0].kind === 'eclipse' ? 1 : 6)));
      box.append(el('h3', {}, t(`event.of.${events[0].kind}`)), ...events.slice(from, from + 12).map(e => this.events.button(e, true)));
    }
    box.append(this.wikiBox(this.wikiOf(f), f.type === 'body' && f.body.wikiOverview));
    if (f.type === 'body' && f.body.craft?.rover) box.append(this.picturesBox(f.body.wiki?.en, f.body.craft.rover.commons));
    const host = f.type === 'body' ? null : f.star.host;
    if (host) {
      box.append(el('p', { class: 'link' }, el('a', { href: `https://exoplanetarchive.ipac.caltech.edu/overview/${encodeURIComponent(host)}`,
        target: '_blank', rel: 'noopener' }, t('wiki.archive') + ' ↗')));
    }
    this.markFocus();
  }

  private kindLine(f: Target): string {
    if (f.type === 'exo') return t('kind.exoplanet');
    if (f.type === 'star') return t(f.star.planets ? 'kind.host' : 'kind.star');
    const b = f.body;
    if (b.kind === 'moon' && b.parentBody) return t('moonOf', { name: bodyName(b.parentBody) });
    if (b.craft) return t(`craft.kind.${b.craft.kind}`);
    if (b.lagrange) return t('kind.lagrange');
    if (b.comet?.interstellar) return t('kind.interstellar');
    return t(`kind.${b.kind}`);
  }

  private wikiOf(f: Target): WikiLink | undefined {
    if (f.type === 'body') return f.body.wiki;
    if (f.type === 'star') return f.star.wiki;
    return f.planet.wiki;
  }

  private notes(f: Target): string[] {
    if (f.type === 'exo') return [t('exo.note'), t('exo.noTexture')];
    if (f.type === 'star') return f.star.planets ? [t('exo.note')] : [];
    const b = f.body;
    const out: string[] = [];
    if (b.lagrange) {
      const { of, point } = b.lagrange;
      const small = this.app.system.get(of)!;
      const own = ['earth', 'jupiter', 'moon'].includes(of); // texts of their own
      const key = own ? `${of}.l${point}` : point >= 4 && massShare(small) > MU_STABLE ? 'unstable' : `l${point}`;
      const names = { primary: bodyName(small.parentBody!), body: bodyName(small) };
      return [t('lagrange.note.general', names), t(`lagrange.note.${key}`, names), t('lagrange.noteLines', names)];
    }
    if (b.kind === 'hypothetical') return [t('hypo.note'), ...(b.assumed ?? []).map(a => t(`hypo.assumed.${a}`))];
    if (b.craft?.apollo) {
      const s = b.craft.apollo;
      return [t(`apollo.see.${s.mission}`), t('apollo.notePictures'), t('apollo.noteLight')];
    }
    if (b.craft?.rover) {
      const r = b.craft.rover;
      return [t(r.source === 'mer' ? 'rover.noteMer' : r.source === 'nasa' ? (r.ended ? 'rover.noteNasaEnded' : 'rover.noteNasa') : 'rover.noteWikidata', { date: r.date ? dateText(daysFromDate(Date.parse(r.date))) : '' }),
        t(r.ended ? 'rover.noteGround' : 'rover.noteGroundNear')];
    }
    if (b.craft?.epoch) return [t('craft.noteSgp4')];
    if (b.craft?.mission) {
      const m = b.craft.mission;
      return [t(m.ended ? 'craft.noteEnded' : 'craft.noteRunning', { from: dateText(b.craft.from!), to: dateText(b.craft.to!) }), t(b.id === 'sc-226' ? 'craft.noteComet' : b.id === 'sc-64' ? 'craft.noteBennu' : b.id === 'sc-399110' ? 'craft.noteApollo' : b.craft.path ? 'craft.noteMission' : 'craft.noteMoonTrip')];
    }
    if (b.craft) {
      const source = t('craft.noteHorizons', { from: dateText(b.craft.from!), to: dateText(b.craft.to!) });
      const line = t(b.craft.centre === 'earth' ? (AT_LAGRANGE[b.id] === 'earth-l1' ? 'craft.notePathL1' : 'craft.notePathL2') : 'craft.notePath');
      return b.id === 'sc-91' ? [t('craft.noteHera'), source, t('craft.noteNear', { name: bodyName(b.parentBody!), from: dateText(b.craft.near!.from) })] : [line, source];
    }
    if (b.radius == null) out.push(t('note.noSize'));
    else if (!b.texture && b.kind !== 'star' && !b.comet?.nucleus) out.push(t('note.noTexture'));
    if (b.kind === 'moon') out.push(t(b.id === 'moon' ? 'note.moonTheory' : 'note.meanElements'));
    if (b.id === 'bennu') out.push(t('note.bennu'), t('note.bennuOrbit'));
    if (b.id === 'earth') out.push(t('note.clouds'));
    if (b.id === 'earth' && this.app.aurora) out.push(t('note.aurora'));
    if (b.id === 'earth' && this.app.settings.wind) out.push(t('note.wind'));
    if (b.id === 'earth' && this.app.lightning) out.push(t(this.app.lightning.meteosat ? 'note.lightning' : 'note.lightning.americas'));
    if (b.id === 'sun') out.push(t('note.sun'), t('note.sunFlares'));
    if (RINGS[b.id]) out.push(t('note.rings'));
    if (b.comet) {
      if (b.comet.nucleus) out.push(t('comet.noteNucleus'), t(b.comet.nucleus.measured(this.app.days) ? 'comet.noteTurn' : 'comet.noteTurnAssumed'));
      if (b.comet.interstellar) out.push(t('comet.noteInterstellar'));
      out.push(t('comet.noteOrbit'));
      if (b.comet.m1 != null) out.push(t('comet.noteTail'));
    }
    return out;
  }

  /** Plays the clouds and the lightning of the last 24 hours; the pictures (8 MB) are loaded only now. */
  private cloudButton() {
    const app = this.app, b = el('button', { class: 'item clouds' });
    const all = String(app.cloudHours.length);
    const withWind = () => app.settings.wind && !!app.wind?.day;
    const name = () => {
      b.textContent = this.cloudsLoading != null ? t('clouds.loading', { n: String(this.cloudsLoading), all })
        : t(app.cloudsPlaying ? 'clouds.stop' : withWind() ? (app.lightning?.day ? 'clouds.playAll' : 'clouds.playWind') : app.lightning?.day ? 'clouds.playBoth' : 'clouds.play');
      busy(b, this.cloudsLoading != null);
    };
    name();
    b.addEventListener('click', async () => {
      if (this.cloudsLoading != null) return;
      if (app.cloudsPlaying) {
        app.stopPlay(true);
        return name();
      }
      const say = (n: number) => { this.cloudsLoading = n; name(); };
      say(0);
      const ok = await app.playClouds(say);
      this.cloudsLoading = null;
      if (ok) name();
      else b.textContent = t('clouds.failed');
    });
    // It can also end by itself (another time, another body).
    const state = () => `${app.cloudsPlaying} ${this.cloudsLoading}`;
    let was = state();
    this.cloudTick = () => {
      if (was !== state()) name();
      was = state();
    };
    return b;
  }
  /** How many pictures are there while they are being loaded; kept here because the panel may be drawn anew meanwhile. */
  private cloudsLoading: number | null = null;
  private cloudTick: (() => void) | null = null;

  private flareText(f: Flare) {
    const at = new Date(dateFromDays(f.max)).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
    return { name: f.name.replace('.', lang === 'de' ? ',' : '.'), at };
  }
  /** Shows the strongest flare of the last days, or ends the one that is playing. */
  private flareButton(f: Flare) {
    const app = this.app, b = el('button', { class: 'item clouds' });
    const name = () => { b.textContent = app.flarePlaying ? t('clouds.stop') : t('sun.play', this.flareText(f)); };
    let was = !!app.flarePlaying;
    name();
    b.addEventListener('click', () => {
      if (app.flarePlaying) app.stopPlay(true);
      else app.playFlare(f);
      name();
    });
    this.cloudTick = () => {
      if (was !== !!app.flarePlaying) name();
      was = !!app.flarePlaying;
    };
    return b;
  }
  /** The strongest flares of the last 30 days, newest first. */
  private flareList(): HTMLElement[] {
    const all = this.app.sun?.flares ?? [];
    const top = [...all].sort((a, b) => b.strength - a.strength).slice(0, 8).sort((a, b) => b.max - a.max);
    return top.length ? [el('h3', {}, t('sun.list')), ...top.map(f => {
      const { name, at } = this.flareText(f), b = el('button', { class: 'item' }, `▶ ${name}`, el('span', { class: 'extra' }, `${at} UTC`));
      b.addEventListener('click', () => this.app.playFlare(f));
      return b;
    })] : [];
  }

  /** To the 3D model and back to the whole orbit. */
  private modelButton(b: Body) {
    const app = this.app, btn = el('button', { class: 'item clouds' }), { mb } = CRAFT_MODELS[b.id];
    let loading = false, was = false;
    const name = () => { btn.textContent = t(app.modelShown ? 'model.back' : 'model.show', { mb: fmt(mb) }); };
    name();
    btn.addEventListener('click', async () => {
      if (loading) return;
      if (app.modelShown) return app.setFocus({ type: 'body', body: b });
      loading = true;
      busy(btn, true);
      const ok = await app.showModel(b, share => { btn.textContent = t('model.loading', { percent: String(Math.round(share * 100)) }); });
      loading = false;
      busy(btn, false);
      if (ok) name();
      else btn.textContent = t('model.failed');
    });
    this.cloudTick = () => {
      if (was !== app.modelShown && !loading) name();
      was = app.modelShown;
    };
    return btn;
  }

  private updateFacts() {
    this.cloudTick?.();
    const box = this.factsBox;
    if (!box) return;
    const rows = this.facts(this.app.focus);
    box.replaceChildren(...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v))));
  }

  private facts(f: Target): [string, string][] {
    const app = this.app;
    const earth = app.system.pos[app.system.get('earth')!.index];
    const rows: [string, string][] = [];
    const distRows = (p: [number, number, number]) => {
      const dSun = length(p), dEarth = length(sub(p, earth));
      if (dSun > 0) rows.push([t('fact.distSun'), fmtDistance(dSun)]);
      if (dEarth > 1) rows.push([t('fact.distEarth'), fmtDistance(dEarth)], [t('fact.light'), fmtLightTime(dEarth)]);
    };
    if (f.type === 'body') {
      const b = f.body;
      if (b.lagrange) {
        const p = app.system.pos[b.index];
        const planet = app.system.get(b.lagrange.of)!;
        // The distance from the Earth comes below anyway.
        if (planet.id !== 'earth') rows.push([planet.id === 'moon' ? t('lagrange.dist.moon') : t('craft.distNear', { name: bodyName(planet) }), fmtDistance(length(sub(p, app.system.pos[planet.index])))]);
        rows.push([t('lagrange.stable'), t(b.lagrange.point >= 4 && massShare(planet) < MU_STABLE ? 'lagrange.yes' : 'lagrange.no')]);
        distRows(p);
        return rows;
      }
      if (b.craft) {
        const earthPos = app.system.pos[app.system.get('earth')!.index];
        const p = app.system.pos[b.index];
        const r = b.craft.rover, s = b.craft.apollo;
        if (s) {
          const time = (iso: string) => new Date(iso).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }) + ' UTC';
          const hours = (Date.parse(s.left) - Date.parse(s.landed)) / 3600e3;
          rows.push([t('apollo.where'), s.where[lang]]);
          rows.push([t('apollo.landed'), time(s.landed)]);
          rows.push([t('apollo.left'), `${time(s.left)} (${t('apollo.after', { h: fmt(Math.round(hours)) })})`]);
          rows.push([t('apollo.ground'), s.crew.slice(0, 2).join(', ')]);
          rows.push([t('apollo.orbit'), s.crew[2]]);
          rows.push([t('apollo.walks'), t(s.walks === 1 ? 'apollo.walk1' : 'apollo.walkN', { n: s.walks, h: Math.floor(s.minutes / 60), min: s.minutes % 60 })]);
          if (s.km) rows.push([t('apollo.car'), `${fmt(s.km, 3)} km`]);
          rows.push([t('apollo.samples'), `${fmt(s.kg, 3)} kg`]);
          rows.push([t('rover.place'), `${fmtDeg(Math.abs(s.lat))}° ${s.lat >= 0 ? 'N' : 'S'}, ${fmtDeg(Math.abs(s.lon))}° ${s.lon >= 0 ? t('rover.east') : t('rover.west')}`]);
          return rows;
        }
        if (r) {
          const day = (s: string) => dateText(daysFromDate(Date.parse(s + 'T12:00:00Z')));
          rows.push([t('rover.status'), r.ended ? t(r.kind === 'helicopter' ? 'rover.lastFlight' : 'rover.ended', { date: day(r.ended) }) : t('rover.active')]);
          rows.push([t('rover.landed'), day(r.landed)]);
          rows.push([t('rover.place'), `${fmtDeg(Math.abs(r.lat))}° ${r.lat >= 0 ? 'N' : 'S'}, ${fmtDeg(Math.abs(r.lon))}° ${r.lon >= 0 ? t('rover.east') : t('rover.west')}`]);
          if (r.sol != null) rows.push([t('rover.sol'), `${fmt(r.sol)} (${day(r.date!)})`]);
          if (r.flights != null) rows.push([t('rover.flights'), String(r.flights)]);
          if (r.distKm != null) rows.push([t(r.kind === 'helicopter' ? 'rover.flown' : 'rover.driven'), `${fmt(r.distKm)} km`]);
          return rows;
        }
        if (!app.system.known(b)) rows.push([t('craft.position'), t('craft.unknownNow')]);
        else if (b.craft.epoch) {
          rows.push([t('craft.height'), `${fmt(length(sub(p, earthPos)) - 6371)} km`]);
          rows.push([t('fact.period'), fmtDuration(b.craft.periodMin! / 1440)]);
          const age = dateFromDays(app.days) - Date.parse(b.craft.epoch);
          rows.push([t('craft.elements'), `${new Date(b.craft.epoch).toLocaleDateString(lang)} (${t('craft.age', { days: fmt(Math.abs(age) / 86400000, 2) })})`]);
          const lit = sunlight(sub(p, earthPos), scale(earthPos, -1));
          rows.push([t('fact.light'), t(lit > 0.99 ? 'light.sun' : lit < 0.01 ? 'light.shadow' : 'light.edge')]);
          rows.push(['NORAD', String(b.craft.norad)]);
        } else {
          if (b.craft.near?.at(app.days)) rows.push([t('craft.distNear', { name: bodyName(b.parentBody!) }), fmtDistance(length(app.system.rel[b.index]))]);
          const fly = b.craft.mission && flybyNow(b, app.days);
          if (fly) {
            const planet = app.system.get(fly.body!)!, { path } = fly, d = Math.min(path!.to - 1e-4, Math.max(path!.from + 1e-4, app.days));
            const off = length(sub(p, app.system.pos[planet.index]));
            rows.push(planet.comet || planet.shape ? [t('craft.distCentre', { name: bodyName(planet) }), fmtDistance(off)] : [t('craft.over', { name: bodyName(planet) }), fmtDistance(off - (planet.radiusEq ?? planet.radius ?? 0))]);
            const speed = length(sub(path!.at(d + 1e-4)!, path!.at(d - 1e-4)!)) / 17.28;
            rows.push([t('craft.speed', { name: bodyName(planet) }), speed < 0.1 ? `${fmt(speed * 1000, 2)} m/s` : `${fmt(speed, 3)} km/s`]);
          }
          distRows(p);
        }
        return rows;
      }
      if (b.id === 'earth') {
        const seen = app.cloudsShown;
        rows.push([t('fact.clouds'), seen == null ? t('clouds.general') : t('clouds.real', { time: new Date(dateFromDays(seen)).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) })]);
      }
      if (b.id === 'earth' && app.aurora) {
        const { aurora } = app;
        rows.push([t('fact.aurora'), !aurora.covers(app.days) ? t('aurora.unknown') : aurora.kp == null ? t('aurora.now') : t('aurora.kp', { kp: fmt(aurora.kp) })]);
      }
      if (b.id === 'earth' && app.lightning) {
        const { lightning } = app;
        rows.push([t('fact.lightning'), app.cloudsPlaying ? t('lightning.day', { where: t(lightning.meteosat ? 'lightning.where' : 'lightning.where.americas') }) : !lightning.covers(app.days) ? t('aurora.unknown') : t('lightning.seen', { where: t(lightning.meteosat ? 'lightning.where' : 'lightning.where.americas'), n: fmt(Math.round(lightning.perMinute / 10) * 10),
          time: lightning.date.toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) })]);
      }
      if (b.id === 'earth' && app.settings.wind) {
        const { wind } = app;
        rows.push([t('fact.wind'), app.cloudsPlaying && app.windDay ? t('wind.day') : wind ? (wind.covers(app.days) ? t('wind.seen', { time: wind.date.toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) }) : t('aurora.unknown'))
          : t(this.windFailed ? 'wind.failed' : 'wind.loading')]);
      }
      if (b.id === 'sun' && app.sun) {
        const groups = app.sun.groups(app.days), on = app.sun.flaresAt(app.days).map(f => f.name.replace('.', lang === 'de' ? ',' : '.'));
        rows.push([t('fact.spots'), app.sun.covers(app.days) ? t(groups.length === 1 ? 'sun.group' : 'sun.groups', { n: String(groups.length) }) : t('sun.unknown')]);
        if (on.length) rows.push([t('fact.flare'), on.join(' · ')]);
      }
      if (b.number) rows.push([t('fact.number'), String(b.number)]);
      if (b.designation && b.designation !== b.name) rows.push([t(b.comet ? 'comet.designation' : 'fact.designation'), b.designation]);
      if (b.radiusEq && b.radiusPolar && Math.abs(b.radiusEq - b.radiusPolar) > Math.min(1, 0.05 * b.radiusEq)) {
        rows.push([t('fact.radiusEqPol'), `${fmt(b.radiusEq)} / ${fmt(b.radiusPolar)} km`]);
      } else {
        rows.push([t('fact.radius'), b.radius != null ? `${fmt(b.radius)} km${b.radiusEstimated ? ` (${t('hypo.radius')})` : ''}` : t('unknown')]);
      }
      if (b.massEarth) rows.push([t('fact.mass'), `${fmt(b.massEarth)} ${t('earthMasses')}`]);
      if (b.gm) {
        const kg = b.gm / G;
        const earths = kg / EARTH_MASS;
        rows.push([t('fact.mass'), `${fmtSci(kg)} kg${earths > 1e-6 ? ` (${fmt(earths)} ${t('earthMasses')})` : ''}`]);
      }
      if (b.comet) {
        const c = b.comet.conicAt(app.days);
        rows.push([t('comet.q'), `${fmt(c.q / AU_KM)} ${t('au')}`], [t('fact.e'), fmt(c.e, 4)]);
        const inc = Math.acos(c.P[0] * c.Q[1] - c.P[1] * c.Q[0]) * 180 / Math.PI;
        rows.push([t('fact.i'), `${fmtDeg(inc)}°${inc > 90 ? ' (' + t('fact.retrograde') + ')' : ''}`]);
        if (c.e < 0.998) rows.push([t('fact.period'), fmtDuration(365.25 * (c.q / AU_KM / (1 - c.e)) ** 1.5)]);
        // The orbit then, not today's: until then the planets still shift it a little.
        rows.push([t('comet.tp'), dateText(b.comet.conicAt(c.tp).tp)]);
        const v = length(sub(b.comet.position(app.days + 0.02), b.comet.position(app.days - 0.02))) / (0.04 * 86400);
        rows.push([t('comet.speed'), `${fmt(v)} km/s`]);
      }
      const o = b.orbit;
      if (o && b.parentBody) {
        rows.push([t('fact.parent'), bodyName(b.parentBody)]);
        rows.push([t('fact.a'), o.a > 1e7 ? `${fmt(o.a / AU_KM)} ${t('au')}` : `${fmt(o.a)} km`]);
        rows.push([t('fact.e'), fmt(o.e)]);
        rows.push([t('fact.i'), `${fmtDeg(o.i)}°${o.i > 90 ? ' (' + t('fact.retrograde') + ')' : ''}`]);
        // Once around the stars: the mean anomaly counts from the periapsis, which moves itself.
        rows.push([t('fact.period'), fmtDuration(360 / (o.n + (o.dperi ?? 0) + (o.dnode ?? 0)))]);
      }
      if (b.pole) rows.push([t('fact.rotation'), fmtDuration(360 / Math.abs(b.pole.wd)) + (b.pole.wd < 0 ? ` (${t('fact.retrograde')})` : '')]);
      else if (b.locked) rows.push([t('fact.rotation'), t('fact.locked')]);
      else if (b.comet?.nucleus) rows.push([t('fact.rotation'), `${fmt(b.comet.nucleus.period(app.days), 4)} h`]);
      else if (b.rotationHours) rows.push([t('fact.rotation'), fmtDuration(b.rotationHours / 24)]);
      // Where a proposed planet is now is unknown: no distances.
      if (b.kind !== 'star' && b.kind !== 'hypothetical') distRows(app.system.pos[b.index]);
      else if (b.kind === 'star') rows.push([t('fact.distEarth'), fmtDistance(length(earth))], [t('fact.light'), fmtLightTime(length(earth))]);
    } else {
      const s = f.star;
      const dLy = length(s.pos);
      if (f.type === 'star') {
        rows.push([t('fact.distance'), `${fmt(dLy)} ${t('ly')}`]);
        if (s.spect) rows.push([t('fact.spectral'), s.spect]);
        if (s.teff) rows.push([t('fact.temperature'), `${fmt(s.teff)} K`]);
        if (s.radius) rows.push([t('fact.radius'), `${fmt(s.radius)} ${t('solarRadii')}`]);
        if (s.mass) rows.push([t('fact.mass'), `${fmt(s.mass)} ${t('solarMasses')}`]);
        if (s.absmag != null) {
          rows.push([t('fact.absmag'), fmt(s.absmag)]);
          rows.push([t('fact.appmag'), fmt(s.absmag + 5 * Math.log10(dLy / PC_LY) - 5)]);
        }
      } else {
        const p: ExoplanetData = f.planet;
        const r = planetRadius(p);
        const a = semiMajorAxisAu(p, s);
        const per = periodDays(p, s);
        rows.push([t('fact.parent'), s.name]);
        rows.push([t('fact.radius'), r ? `${fmt(r.km)} km (${fmt(r.km / EARTH_RADIUS_KM)} ${t('earthRadii')})${r.estimated ? ', ' + t('estimated') : ''}` : t('unknown')]);
        if (p.mass) rows.push([t('fact.mass'), `${fmt(p.mass)} ${t('earthMasses')}`]);
        rows.push([t('fact.a'), a ? `${fmt(a)} ${t('au')}${p.a ? '' : ', ' + t('estimated')}` : t('unknown')]);
        if (per) rows.push([t('fact.period'), fmtDuration(per)]);
        if (p.e != null) rows.push([t('fact.e'), fmt(p.e)]);
        if (p.teq) rows.push([t('fact.teq'), `${fmt(p.teq)} K`]);
        if (p.year) rows.push([t('fact.discovered'), `${p.year}${p.method ? ', ' + p.method : ''}`]);
        rows.push([t('fact.distance'), `${fmt(dLy)} ${t('ly')}`]);
      }
      rows.push([t('fact.light'), fmtLightTime(length(sub(starPosKm(s), earth)))]);
    }
    return rows;
  }

  /** Published values with their uncertainty, and links to the papers (DOI; arXiv for a free copy). */
  private paperBox(b: Body): HTMLElement {
    const box = el('div', { class: 'papers' });
    if (b.ranges?.length) {
      box.append(el('h3', {}, t('hypo.published')));
      const unit = (u: string) => (u === 'deg' ? '°' : u === 'au' ? ` ${t('au')}` : ` ${t('earthMasses')}`);
      const rows = b.ranges.map(r => {
        const v = r.min != null && r.max != null ? `${fmt(r.min)}–${fmt(r.max)}`
          : r.plus != null && r.plus === r.minus ? `${fmt(r.value!)} ± ${fmt(r.plus)}`
          : r.plus != null ? `${fmt(r.value!)} (+${fmt(r.plus)} / −${fmt(r.minus!)})`
          : `${r.approx ? '≈ ' : ''}${fmt(r.value!)}`;
        return el('tr', {}, el('th', {}, t(r.key)), el('td', {}, v + unit(r.unit)));
      });
      box.append(el('table', { class: 'facts' }, ...rows));
    }
    box.append(el('h3', {}, t('hypo.papers')));
    for (const p of b.papers ?? []) {
      const links = el('span', { class: 'extra' }, el('a', { href: `https://doi.org/${p.doi}`, target: '_blank', rel: 'noopener' }, 'DOI ↗'));
      if (p.arxiv) links.append(' · ', el('a', { href: `https://arxiv.org/abs/${p.arxiv}`, target: '_blank', rel: 'noopener' }, t('hypo.free') + ' ↗'));
      box.append(el('p', { class: 'paper' }, el('span', {}, `${p.authors} (${p.year}): `), el('em', {}, p.title), `. ${p.journal}. `, links));
    }
    return box;
  }

  /**
   * Pictures the English Wikipedia article itself uses (photos only), loaded only when the rover is chosen, each linked
   * to its file page (author and licence are there); below a link to all pictures on Wikimedia Commons.
   */
  private picturesBox(article: string | undefined, category: string): HTMLElement {
    const page = `https://commons.wikimedia.org/wiki/Category:${encodeURIComponent(category.replace(/ /g, '_'))}`;
    const grid = el('div', { class: 'gallery' });
    const box = el('div', { class: 'commons' }, el('h3', {}, t('rover.pictures')), grid,
      el('p', { class: 'link' }, el('a', { href: page, target: '_blank', rel: 'noopener' }, t('rover.allPictures') + ' ↗')));
    if (!article) return box;
    const name = article.split('#')[0].replace(/ /g, '_');
    fetch(`https://en.wikipedia.org/api/rest_v1/page/media-list/${encodeURIComponent(name)}`)
      .then(r => (r.ok ? r.json() : null)).catch(() => null).then(j => {
        const items = ((j?.items ?? []) as { title: string; type: string; srcset?: { src: string }[] }[])
          .filter(i => i.type === 'image' && /\.jpe?g$/i.test(i.title) && i.srcset?.length).slice(0, 6);
        if (!items.length) grid.append(el('p', { class: 'note' }, t(j ? 'rover.noPictures' : 'rover.picturesFailed')));
        for (const i of items) {
          grid.append(el('a', { href: `https://en.wikipedia.org/wiki/${encodeURIComponent(i.title.replace(/ /g, '_'))}`, target: '_blank',
            rel: 'noopener', title: i.title.replace(/^File:/, '') },
            el('img', { crossorigin: 'anonymous', src: 'https:' + i.srcset![0].src, alt: i.title.replace(/^File:|\.[a-z]+$/gi, ''), loading: 'lazy' })));
        }
      });
    return box;
  }

  private wikiBox(w: WikiLink | undefined, overview = false): HTMLElement {
    const box = el('div', { class: 'wiki' });
    if (!w) {
      box.append(el('p', { class: 'note' }, t('wiki.none')));
      return box;
    }
    const useDe = lang === 'de' && !!w.de;
    const site = useDe ? 'de' : 'en';
    const title = useDe ? w.de! : w.en;
    const isList = title.includes('#');
    const url = `https://${site}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%23/, '#')}`;
    const label = isList ? t('wiki.list') : overview ? t('wiki.overview') : lang === 'de' && !useDe ? t('wiki.openEn') : t('wiki.open');
    box.append(el('p', { class: 'link' }, el('a', { href: url, target: '_blank', rel: 'noopener' }, label + ' ↗')));
    // An overview article is about more than this body: link it, but do not show its summary as if it were.
    if (isList || overview) return box;
    // Short summary through Wikipedia's page-summary API, loaded only for the article shown.
    const text = el('div', { class: 'summary' }, t('wiki.loading'));
    box.prepend(text);
    const key = site + ':' + title;
    if (!this.summaries.has(key)) {
      this.summaries.set(key, fetch(`https://${site}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`)
        .then(r => (r.ok ? r.json() : r.status === 404 ? {} : null)).catch(() => null)); // null: not reachable
    }
    this.summaries.get(key)!.then(s => {
      text.replaceChildren();
      if (s === null) text.append(el('p', { class: 'note' }, t('wiki.failed')));
      if (!s?.extract) return;
      // anonymous: Wikimedia sends a cookie with its pictures, this way the browser does not keep it (the page promises so).
      if (s.thumbnail?.source) text.append(el('img', { crossorigin: 'anonymous', src: s.thumbnail.source, alt: '' }));
      text.append(el('p', {}, s.extract));
    });
    return box;
  }
}

export const parseHash = (app: App) => parseKey(app, decodeURIComponent(location.hash.slice(1)));

/** A target by its address: body=…, star=… or planet=… */
function parseKey(app: App, h: string): Target | null {
  const [kind, ...rest] = h.split('=');
  const value = rest.join('=');
  if (kind === 'body') {
    const b = app.system.get(value);
    return b ? { type: 'body', body: b } : null;
  }
  if (kind === 'star') {
    const s = app.stars.find(x => x.name === value);
    return s ? { type: 'star', star: s } : null;
  }
  if (kind === 'planet') {
    for (const s of app.stars) {
      const p = s.planets?.find(x => x.name === value);
      if (p) return { type: 'exo', star: s, planet: p };
    }
  }
  return null;
}

/** A date from days since J2000, short. */
function dateText(days: number): string {
  return new Date(dateFromDays(days)).toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
}
