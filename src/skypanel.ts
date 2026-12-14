// The panel for the sky from the ground: place (typed in or from the browser), light pollution, and what one can see.
// The place stays in the browser (localStorage); nothing is sent anywhere.
import { eclipticFromEquatorial, equatorialDirection } from './astro/math';
import { altAz, daylight, nLFromMag, NATURAL_REFERENCE_MAG } from './astro/sky';
import type { Pass } from './astro/passes';
import type { Body } from './astro/system';
import { Compass, mayHaveCompass } from './compass';
import { el, say } from './dom';
import { fmt, lang, t } from './i18n';
import { compassPoint, firstLook, passList } from './passlist';
import { bodyName } from './targets';
import type { App, SkyState } from './view/app';
import { MANY } from './view/meteors';

/** Zenith sky brightness (mag/arcsec²) on a clear moonless night, roughly, for kinds of places. */
export const PRESETS: [number, string][] = [
  [22.0, 'natural'], [21.7, 'remote'], [21.3, 'rural'], [20.8, 'ruralGlow'], [20.0, 'village'], [19.2, 'suburb'],
  [18.3, 'city'], [17.5, 'centre'],
];

export function loadSkyState(): SkyState {
  const d: SkyState = { place: { lat: 50.11, lon: 8.68, height: 110 }, sqm: 20.0, natural: false };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem('sky') ?? '{}') };
  } catch {
    return d;
  }
}

export class SkyPanel {
  private box: HTMLElement;
  private stats: HTMLElement;
  private list: HTMLElement;
  private state: SkyState;
  private message = '';
  /** Button at the edge of the sky: the view follows the phone. */
  private hold = el('div', { id: 'hold' });
  private compass: Compass;
  private holdState: 'off' | 'asking' | 'on' | 'denied' | 'none' = 'off';

  /** toNow: sets the time shown to now; jump: to another time. */
  constructor(private app: App, side: HTMLElement, private toNow: () => void, private jump: (days: number) => void) {
    this.state = loadSkyState();
    this.compass = new Compass(() => this.state.place, () => new Date().getFullYear() + new Date().getMonth() / 12);
    document.body.append(this.hold);
    // A click on a name in the sky shows its info panel.
    app.onFocus(f => { if (app.sky && !(f.type === 'body' && f.body.id === 'earth')) document.body.classList.remove('sky-noinfo'); });
    this.box = el('div', { id: 'skypanel' });
    this.stats = el('table', { class: 'facts' });
    this.list = el('div', { class: 'sky-cons' });
    side.prepend(this.box);
    this.render();
  }

  open(state?: SkyState, look?: { az: number; alt: number; fov: number }) {
    if (state) this.state = state;
    document.body.classList.add('sky-mode', 'sky-noinfo');
    document.body.classList.remove('side-open');
    this.app.enterSky(this.state, look);
    this.render();
  }

  close() {
    this.holdEnd();
    document.body.classList.remove('sky-mode', 'sky-noinfo');
    this.app.leaveSky();
    this.render();
  }

  /** Back to the user's own place, after a tour has shown another one. */
  forget() {
    this.state = loadSkyState();
    this.render();
  }

  private save() {
    localStorage.setItem('sky', JSON.stringify(this.state));
    this.box.querySelector('.passes')?.replaceWith(this.passes());
    if (this.app.sky) this.app.updateSky({ ...this.state });
  }

  render() {
    const s = this.state;
    this.renderHold();
    if (!this.app.sky) {
      const open = el('button', { class: 'sky-open' }, '🔭 ' + t('sky.open'));
      open.addEventListener('click', () => this.open());
      this.box.replaceChildren(open);
      return;
    }
    const num = (value: number, step: string, onChange: (v: number) => void) => {
      const i = el('input', { type: 'number', step, value: String(value) }) as HTMLInputElement;
      i.addEventListener('change', () => { if (Number.isFinite(+i.value)) onChange(+i.value); });
      return i;
    };
    const lat = num(s.place.lat, '0.01', v => { s.place.lat = Math.max(-90, Math.min(90, v)); this.save(); });
    const lon = num(s.place.lon, '0.01', v => { s.place.lon = ((v + 540) % 360) - 180; this.save(); });
    const height = num(s.place.height, '10', v => { s.place.height = Math.max(-400, Math.min(8800, v)); this.save(); });
    const locate = el('button', {}, '📍 ' + t('sky.locate'));
    locate.addEventListener('click', () => this.locate());

    const select = el('select') as HTMLSelectElement;
    for (const [v, key] of PRESETS) select.append(el('option', { value: String(v) }, `${t(`sky.preset.${key}`)} (${fmt(v)})`));
    select.append(el('option', { value: 'own' }, t('sky.preset.own')));
    const preset = PRESETS.find(p => p[0] === s.sqm);
    select.value = preset ? String(preset[0]) : 'own';
    const sqm = num(s.sqm, '0.1', v => { s.sqm = Math.max(14, Math.min(22.5, v)); this.save(); this.render(); });
    select.addEventListener('change', () => {
      if (select.value !== 'own') { s.sqm = +select.value; this.save(); this.render(); }
    });
    const natural = el('input', { type: 'checkbox' }) as HTMLInputElement;
    natural.checked = s.natural;
    natural.addEventListener('change', () => { s.natural = natural.checked; this.save(); });
    const many = el('input', { type: 'checkbox' }) as HTMLInputElement;
    many.checked = this.app.manyMeteors;
    many.addEventListener('change', () => { this.app.manyMeteors = many.checked; });
    const back = el('button', { class: 'sky-back' }, '← ' + t('sky.back'));
    back.addEventListener('click', () => this.close());
    const ratio = nLFromMag(s.sqm) / nLFromMag(NATURAL_REFERENCE_MAG) - 1;

    this.box.replaceChildren(
      el('h3', {}, t('sky.title')),
      el('div', { class: 'sky-grid' },
        el('label', {}, t('sky.lat'), lat), el('label', {}, t('sky.lon'), lon), el('label', {}, t('sky.height'), height)),
      el('div', {}, locate, this.message ? el('span', { class: 'extra' }, ' ' + this.message) : ''),
      el('label', { class: 'sky-row' }, t('sky.pollution'), select),
      el('label', { class: 'sky-row' }, t('sky.sqm'), sqm,
        el('span', { class: 'extra' }, ratio > 0.01 ? t('sky.ratio', { x: fmt(ratio * 100, 2) }) : t('sky.noArtificial'))),
      el('label', { class: 'sky-check' }, natural, t('sky.natural')),
      this.stats, el('label', { class: 'sky-check' }, many, t('sky.manyMeteors', { n: String(MANY) })), this.passes(), this.list,
      el('p', { class: 'note' }, t('sky.note')),
      back,
    );
    this.update();
  }

  private passesOpen = false;
  /** When the ISS can be seen: worked out only when someone opens it. */
  private passes(): HTMLElement | string {
    const iss = this.app.system.get('sat-25544');
    if (!iss) return '';
    const d = el('details', { class: 'passes' }, el('summary', {}, '🛰️ ' + t('pass.iss'))) as HTMLDetailsElement;
    const fill = () => {
      if (d.open && d.children.length < 2) d.append(...passList(this.app.system, iss, this.state.place, p => {
        document.body.classList.remove('side-open');
        this.showPass(iss, p);
      }));
    };
    d.addEventListener('toggle', () => {
      this.passesOpen = d.open;
      fill();
    });
    d.open = this.passesOpen;
    return d;
  }

  /** Refreshes the numbers (called by the UI tick). */
  update() {
    if (this.holdState === 'on' && this.hold.dataset.north !== String(!!this.compass.look)) this.renderHold();
    const st = this.app.skyStats;
    if (!this.app.sky || !st) return;
    const n = st.now;
    const light = daylight(n.sun.alt);
    const rows: [string, string][] = [
      [t('sky.sun'), `${fmt(n.sun.alt, 2)}° · ${t(`sky.light.${light}`)}`],
      [t('sky.moon'), `${fmt(n.moon.alt, 2)}° · ${t('sky.lit', { x: fmt(Math.round(n.moon.illuminated * 1000) / 10, 2) })}`],
      [t('sky.zenith'), `${fmt(st.zenithMag, 3)} mag/″²`],
      [t('sky.limit'), `${fmt(st.zenithLimit, 2)} mag`],
      [t('sky.stars'), t('sky.starsOf', { seen: fmt(st.starsSeen), up: fmt(st.starsUp) })],
      [t('sky.milkyWay'), t(st.milkyWay > 0.7 ? 'sky.mw.clear' : st.milkyWay > 0.15 ? 'sky.mw.faint' : 'sky.mw.no')],
    ];

    const covered = n.sun.alt > -1 ? n.sun.cover.area : 0;
    if (covered > 0) rows.splice(1, 0, [t('sky.solarEclipse'), t(`sky.covered.${n.sun.cover.kind}`, { x: fmt(covered * 100, 2) })]);
    if (n.moon.umbra > 0 && n.moon.alt > -1) rows.splice(2, 0, [t('sky.lunarEclipse'), n.moon.umbra >= 1 ? t('sky.umbra.total') : t('sky.umbra.part', { x: fmt(n.moon.umbra * 100, 2) })]);
    const showers = this.app.showers.filter(x => x.rate >= 1).sort((a, b) => b.rate - a.rate);
    if (showers.length) rows.push([t('sky.meteors'), showers.map(x => t('sky.meteorRate', { name: x.shower[lang], n: fmt(Math.round(x.rate)) })).join('; ')]);
    this.stats.replaceChildren(...rows.map(([k, v]) => el('tr', {}, el('th', {}, k), el('td', {}, v))));

    const name = (c: (typeof st.constellations)[number]['c']) => (lang === 'de' ? c.de : c.en) || c.la;
    const up = st.constellations.filter(x => x.up >= 0.5);
    const full = up.filter(x => x.seen >= 0.8).sort((a, b) => name(a.c).localeCompare(name(b.c)));
    const part = up.filter(x => x.seen >= 0.25 && x.seen < 0.8).sort((a, b) => name(a.c).localeCompare(name(b.c)));
    const button = (x: (typeof up)[number]) => {
      const b = el('button', { class: 'chip' }, name(x.c));
      b.addEventListener('click', () => this.lookAtConstellation(x.c.label));
      return b;
    };
    const key = `${full.map(x => x.c.id).join()}|${part.map(x => x.c.id).join()}|${lang}`;
    if (this.list.dataset.key === key) return;
    this.list.dataset.key = key;
    this.list.replaceChildren(
      el('h4', {}, t('sky.consFull', { n: String(full.length), up: String(up.length) })), el('div', {}, ...full.map(button)),
      el('h4', {}, t('sky.consPart', { n: String(part.length) })), el('div', {}, ...part.map(button)),
    );
  }

  get place() {
    return this.state.place;
  }

  /** The user's own place and sky, also while a tour shows another one. */
  get here(): SkyState {
    return loadSkyState();
  }

  /** Has the user ever given a place? */
  get known() {
    return localStorage.getItem('sky') != null;
  }

  /** A satellite's pass: the sky where it comes up, half a minute before. */
  showPass(b: Body, p: Pass) {
    this.jump(p.start.days - 0.5 / 1440);
    this.open(undefined, firstLook(p));
    say(t('pass.watch', { name: bodyName(b), from: compassPoint(p.start.az) }), 8);
  }

  locate(then?: () => void) {
    if (!navigator.geolocation) return;
    const s = this.state;
    this.message = t('sky.locating');
    this.render();
    navigator.geolocation.getCurrentPosition(p => {
      s.place = { lat: +p.coords.latitude.toFixed(3), lon: +p.coords.longitude.toFixed(3), height: Math.round(p.coords.altitude ?? s.place.height) };
      this.message = '';
      this.save();
      this.render();
      then?.();
    }, () => {
      this.message = t('sky.locateFailed');
      this.render();
      if (then) say(this.message);
    });
  }

  // ---------- the phone held up to the sky ----------

  private async holdStart() {
    this.holdState = 'asking';
    this.renderHold();
    const answer = await this.compass.start();
    if (!this.app.sky) return this.compass.stop();
    this.holdState = answer === 'ok' ? 'on' : answer;
    if (answer === 'ok') {
      document.body.classList.remove('side-open');
      this.app.follow(this.compass);
      // What stands behind the phone: here and now.
      this.toNow();
      this.locate();
    }
    this.renderHold();
  }

  private holdEnd() {
    if (this.app.following) this.app.follow(null);
    this.compass.stop();
    this.holdState = 'off';
    this.renderHold();
  }

  /** The window of the pointer (src/way.ts). */
  openWay = () => {};
  /** From a tap: follow the phone if it can. */
  holdUp() {
    if (this.holdState !== 'asking') void this.holdStart();
  }

  private renderHold() {
    const on = this.holdState === 'on';
    this.hold.hidden = !this.app.sky;
    const b = el('button', on ? { class: 'on' } : {}, '🧭 ' + t(on ? 'hold.stop' : 'hold.start')) as HTMLButtonElement;
    b.hidden = !mayHaveCompass();
    b.disabled = this.holdState === 'asking';
    b.addEventListener('click', () => (on ? this.holdEnd() : void this.holdStart()));
    const text = on ? (this.message ? this.message + ' ' : '') + t(this.compass.look ? 'hold.hint' : 'hold.flat')
      : this.holdState === 'denied' ? t('hold.denied') : this.holdState === 'none' ? t('hold.none') : '';
    const way = el('button', {}, '🎯 ' + t('way.open'));
    way.addEventListener('click', () => this.openWay());
    this.hold.replaceChildren(...(text ? [el('p', {}, text)] : []), b, ' ', way);
    this.hold.dataset.north = String(!!this.compass.look);
  }

  private lookAtConstellation(label: [number, number]) {
    const st = this.app.skyStats;
    if (!st) return;
    if (this.app.following) this.holdEnd();
    document.body.classList.remove('side-open');
    const { alt, az } = altAz(st.now.observer, eclipticFromEquatorial(equatorialDirection(label[0], label[1])));
    this.app.lookAt(alt, az);
  }
}
