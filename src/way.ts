// The pointer in the sky: one chooses the Moon, a planet, the ISS, a star or a constellation, and an arrow leads there, also while the
// view follows the phone held up (src/compass.ts). The Sun is not on offer: nobody should be led to look at it.
import { LY_KM, PC_LY, type V3, eclipticFromEquatorial, equatorialDirection, length, scale, sub } from './astro/math';
import type { Pass } from './astro/passes';
import { type Observer, altAz, direction, observer } from './astro/sky';
import { SolarSystem } from './astro/system';
import { dateFromDays } from './astro/time';
import { THERE, nextUp } from './astro/way';
import { mayHaveCompass } from './compass';
import { el, makeWindow, say } from './dom';
import { fmt, lang, t } from './i18n';
import { announce } from './keys';
import { compassPoint, nextPasses } from './passlist';
import type { SkyPanel } from './skypanel';
import { type Target, bodyName } from './targets';
import type { App, WayNow } from './view/app';

const PLANETS = ['moon', 'venus', 'jupiter', 'mars', 'saturn', 'mercury'], IN_IT = ['sun', 'earth', ...PLANETS];
const ISS = 'sat-25544';
/** The ISS is on offer from so many days before it comes up. */
const SOON = 15 / 1440;
const ARROW = '<svg viewBox="0 0 40 52" width="40" height="52" aria-hidden="true"><path d="M20 2 37 27H26V50H14V27H3Z"/></svg>';
const clock = (days: number) => new Date(dateFromDays(days)).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });

interface Goal {
  name: string;
  /** Its direction from the observer (our axes); null: not known now. */
  from: (o: Observer) => V3 | null;
  /** The ISS: only while it passes. */
  pass?: Pass;
}

export class WayFinder {
  private win: ReturnType<typeof makeWindow>;
  private arrow = el('div', { class: 'arrow' });
  private ring = el('div', { class: 'ring' });
  private text = el('div', { class: 'text' });
  private line = el('span');
  private box = el('div', { id: 'way' }, this.ring, this.arrow, this.text);
  private small: SolarSystem | null = null;
  private goal: Goal | null = null;
  private was = '';

  constructor(private app: App, private sky: SkyPanel) {
    this.box.hidden = true;
    document.body.append(this.box);
    this.arrow.innerHTML = ARROW;
    this.win = makeWindow('way-list', close => this.fill(close), () => t('about.close'));
    app.onWay = w => this.show(w);
  }

  open() {
    this.win.open();
  }

  /** Key of what is chosen in the info panel; null when no arrow should lead there. */
  keyOf(f: Target): string | null {
    if (f.type === 'star') return `star=${f.star.name}`;
    if (f.type !== 'body' || ['sun', 'earth'].includes(f.body.id) || f.body.lagrange || f.body.kind === 'hypothetical') return null;
    return f.body.parentBody?.id === 'earth' && f.body.kind === 'spacecraft' && f.body.id !== ISS ? null : f.body.id;
  }

  private find(key: string): Goal | null {
    const { app } = this;
    if (key.startsWith('star=')) {
      const s = app.stars.find(x => x.name === key.slice(5));
      return s ? { name: s.name, from: o => sub(scale(s.pos as V3, LY_KM), o.pos) } : null;
    }
    if (key.startsWith('con=')) {
      const c = app.skyStats?.constellations.find(x => x.c.id === key.slice(4))?.c;
      if (!c) return null;
      const d = eclipticFromEquatorial(equatorialDirection(c.label[0], c.label[1]));
      return { name: c[lang] || c.la, from: () => d };
    }
    const b = app.system.get(key);
    if (!b || ['sun', 'earth'].includes(key)) return null;
    const there = (o: Observer): V3 | null => (app.system.known(b) ? sub(app.system.pos[b.index], o.pos) : null);
    if (key !== ISS) return { name: bodyName(b), from: there };
    const pass = this.pass();
    // Before it appears the arrow leads to where it will.
    return pass && { name: bodyName(b), pass, from: o => (app.days < pass.start.days ? direction(o, pass.start.alt, pass.start.az) : there(o)) };
  }

  /** The pass of the ISS that is on or comes next. */
  private pass(): Pass | null {
    const b = this.app.system.get(ISS);
    return (b && nextPasses(this.app.system, b, this.sky.place).find(p => p.end.days > this.app.days)) || null;
  }

  /** tapped: on phones the view then follows the phone. False when there is nothing to lead to (yet). */
  start(key: string, tapped = true): boolean {
    const { app } = this, goal = app.sky && this.find(key);
    if (!goal || (goal.pass && goal.pass.start.days - app.days > SOON)) return false;
    this.goal = goal;
    this.was = '';
    const stop = el('button', { 'aria-label': t('way.stop'), title: t('way.stop') }, '×');
    stop.addEventListener('click', () => this.stop());
    this.line.textContent = '';
    this.text.replaceChildren(el('b', {}, `🎯 ${goal.name}`), this.line, stop);
    this.box.hidden = false;
    app.guideTo = { key, from: goal.from };
    document.body.classList.remove('side-open', 'info-open');
    document.body.classList.add('sky-noinfo');
    if (tapped && mayHaveCompass() && !app.following) this.sky.holdUp();
    return true;
  }

  stop() {
    this.goal = null;
    this.app.guideTo = null;
    this.box.hidden = true;
  }

  /** Every frame in the sky. */
  private show(w: WayNow | null) {
    const { goal, app } = this;
    if (!goal) return;
    if (!app.guideTo) return this.stop(); // the sky was left, or shows something else now
    if (goal.pass && app.days > goal.pass.end.days) {
      this.stop();
      say(t('way.over', { name: goal.name }), 8);
      return;
    }
    this.arrow.hidden = this.ring.hidden = !w;
    if (!w) return;
    const { middle, spot } = w, down = w.alt < 0, near = !down && w.off < Math.min(THERE, app.controls.distance * 0.3);
    const inside = !!spot && spot.x > 0 && spot.y > 0 && spot.x < window.innerWidth && spot.y < window.innerHeight;
    this.ring.hidden = !inside;
    if (inside) this.ring.style.transform = `translate(${spot.x}px, ${spot.y}px)`;
    this.arrow.hidden = near || (inside && Math.hypot(spot.x - middle.x, spot.y - middle.y) < 130);
    this.arrow.style.transform = `translate(${middle.x}px, ${middle.y}px) rotate(${w.turn}deg) translateY(-70px)`;
    this.box.classList.toggle('near', near);
    const waits = goal.pass && app.days < goal.pass.start.days;
    const text = (down ? [t('way.down')] : [
      near ? t(app.following ? 'way.thereCompass' : 'way.there') : t('way.far', { deg: String(Math.max(5, Math.round(w.off / 5) * 5)) }),
      waits ? t('way.waits', { time: clock(goal.pass!.start.days) }) : near ? '' : t('way.where', { dir: compassPoint(w.az), alt: fmt(Math.round(w.alt)) }),
      this.hint(w),
    ]).filter(Boolean).join(' ');
    if (this.line.textContent !== text) this.line.textContent = text;
    const state = down ? 'down' : near ? 'near' : 'far';
    if (state === this.was) return;
    // Felt and read out, once each time.
    if (near && this.was && app.following) navigator.vibrate?.(60);
    this.was = state;
    announce(`${goal.name}: ${text}`);
  }

  /** Why one may not see it although the arrow leads there. */
  private hint(w: WayNow): string {
    const sun = this.app.skyStats?.now.sun;
    if (!sun) return '';
    if (sun.alt > -1 && w.sun < 20) return t('way.sun');
    if (this.app.guideTo!.key !== 'moon' && sun.alt > -4) return t('way.bright');
    return w.mag != null && w.mag > w.limit ? t('way.faint') : '';
  }

  private fill(close: () => void): { title: string; kids: (Node | string)[] } {
    const { app } = this, { place } = this.sky, o = observer(app.system, place);
    const go = (key: string) => () => {
      close();
      this.start(key);
    };
    const row = (icon: string, name: string, text: string, key?: string) => {
      const b = el(key ? 'button' : 'div', { class: 'tonight-row' }, el('span', { class: 'icon', 'aria-hidden': 'true' }, icon), el('span', {}, el('b', {}, name), el('span', {}, text)));
      if (key) b.addEventListener('click', go(key));
      return b;
    };
    const at = (d: V3) => altAz(o, d);
    const small = (this.small ??= new SolarSystem(app.system.bodies.filter(b => IN_IT.includes(b.id))));
    const up: HTMLElement[] = [], down: HTMLElement[] = [];
    for (const id of PLANETS) {
      const b = app.system.get(id)!, p = at(sub(app.system.pos[b.index], o.pos)), icon = id === 'moon' ? '🌙' : '🪐';
      if (p.alt > 0) {
        up.push(row(icon, bodyName(b), t('way.where', { dir: compassPoint(p.az), alt: fmt(Math.max(1, Math.round(p.alt))) }), id));
        continue;
      }
      const { index } = small.get(id)!, rise = nextUp(d => {
        small.update(d);
        const here = observer(small, place);
        return altAz(here, sub(small.pos[index], here.pos)).alt;
      }, app.days);
      down.push(row(icon, bodyName(b), rise == null ? t('way.never') : t('way.rises', { time: clock(rise) })));
    }
    const iss = app.system.get(ISS), pass = this.pass();
    if (iss) {
      const dir = pass ? compassPoint(pass.start.az) : '';
      const when = pass && new Date(dateFromDays(pass.start.days)).toLocaleString(lang, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
      if (pass && pass.start.days - app.days < SOON) up.unshift(row('🛰️', bodyName(iss), app.days < pass.start.days ? t('way.soon', { time: clock(pass.start.days), dir }) : t('way.now'), ISS));
      else down.unshift(row('🛰️', bodyName(iss), when ? t('way.issNext', { when, dir }) : t('way.issNone')));
    }
    const chips = (list: { name: string; key: string }[]) => el('div', { class: 'chips' }, ...list.sort((a, b) => a.name.localeCompare(b.name)).map(({ name, key }) => {
      const b = el('button', { class: 'chip' }, name);
      b.addEventListener('click', go(key));
      return b;
    }));
    const stars = app.stars.filter(s => s.proper && s.absmag != null && s.absmag + 5 * Math.log10(length(s.pos as V3) / PC_LY) - 5 < 1.7 && at(sub(scale(s.pos as V3, LY_KM), o.pos)).alt > 5)
      .map(s => ({ name: s.name, key: `star=${s.name}` }));
    const cons = (app.skyStats?.constellations ?? []).filter(x => x.up > 0.5).map(x => ({ name: x.c[lang] || x.c.la, key: `con=${x.c.id}` }));
    return { title: t('way.title'), kids: [
      el('p', { class: 'dim' }, t(mayHaveCompass() ? 'way.introPhone' : 'way.intro')), ...up, ...down,
      ...(stars.length ? [el('h3', {}, t('way.stars')), chips(stars)] : []),
      ...(cons.length ? [el('h3', {}, t('way.constellations')), chips(cons)] : []),
    ] };
  }
}
