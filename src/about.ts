// The 'Sources and tests' window: every source with its licence, how the numbers are checked, and what is known to be
// inexact. The measured errors come from src/data/verification.json, which tests/verify.test.ts writes.
import sources from './data/sources.json';
import verification from './data/verification.json';
import { fmt, lang, t } from './i18n';
import type { SolarSystem } from './astro/system';
import { bodyName } from './targets';

type Text = { de: string; en: string };
const tx = (v: Text) => (lang === 'de' ? v.de : v.en);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const link = (url: string, text: string) => el('a', { href: url, target: '_blank', rel: 'noopener' }, text);

export class About {
  private dialog: HTMLDialogElement;

  constructor(private system: SolarSystem) {
    this.dialog = el('dialog', { id: 'about', class: 'window' }) as HTMLDialogElement;
    // Click on the backdrop closes it.
    this.dialog.addEventListener('click', e => { if (e.target === this.dialog) this.dialog.close(); });
    document.body.append(this.dialog);
  }

  /** Opens the window, optionally at a section ('tests', 'limits'). */
  open(section?: string) {
    this.render();
    this.dialog.showModal();
    this.dialog.scrollTop = 0;
    if (section) this.dialog.querySelector(`#about-${section}`)?.scrollIntoView();
  }

  private render() {
    const close = el('button', { class: 'close', 'aria-label': t('about.close') }, '×');
    close.addEventListener('click', () => this.dialog.close());
    const parts: Node[] = [close, el('h2', {}, t('about.title')), el('p', {}, t('about.intro')),
      el('h3', { id: 'about-privacy' }, t('about.privacy')), el('p', {}, el('strong', {}, t('about.noCookies'))), el('p', {}, t('about.privacyText'))];

    parts.push(el('h3', { id: 'about-code' }, t('about.code')), el('p', {}, t('about.codeText') + ' ', link('https://github.com/felsspat/solar-system', t('about.codeLink') + ' ↗'),
      ' · ', link(lang === 'de' ? './de/lizenz/' : './en/license/', t('about.licensePage') + ' ↗')));
    parts.push(el('h3', {}, t('about.sources')));
    for (const g of sources.groups) {
      parts.push(el('h4', {}, tx(g.title)));
      const rows = g.items.map(i => {
        const note = 'note' in i && i.note ? [el('div', { class: 'dim' }, tx(i.note as Text))] : [];
        return el('tr', {},
          el('td', {}, el('div', {}, tx(i.what)), el('div', { class: 'dim' }, link(i.url, i.by + ' ↗')), ...note),
          el('td', { class: 'lic' }, this.license(i.license)));
      });
      parts.push(el('table', { class: 'sources' }, ...rows));
    }

    parts.push(el('h3', { id: 'about-tests' }, t('about.tests')));
    parts.push(el('ul', {}, ...sources.checks.map(c => el('li', {}, tx(c)))));
    parts.push(this.table());
    parts.push(el('h3', { id: 'about-limits' }, t('about.limits')));
    parts.push(el('ul', {}, ...sources.limits.map(c => el('li', {}, tx(c)))));
    parts.push(el('h3', { id: 'about-planned' }, t('about.planned')));
    parts.push(el('ul', {}, ...sources.planned.map(c => el('li', {}, tx(c)))));
    parts.push(el('p', { class: 'dim' }, t('about.repo')));
    this.dialog.replaceChildren(...parts);
  }

  private license(key: string): string {
    const k = `license.${key}`;
    const v = t(k);
    return v === k ? key : v;
  }

  private table(): HTMLElement {
    const v = verification;
    const name = (id: string) => {
      const b = this.system.get(id);
      return b ? bodyName(b) : id;
    };
    const unit = (u: string) => (u === '%' ? ' %' : u);
    const rows = v.results.map(r => el('tr', {},
      el('td', {}, name(r.body)),
      el('td', {}, t(`verify.${r.check}`)),
      el('td', { class: 'num' }, (r.worst === 0 ? `< ${fmt(r.unit === '°' ? 0.005 : 0.05)}` : fmt(r.worst)) + unit(r.unit)),
      el('td', { class: 'num dim' }, fmt(r.limit) + unit(r.unit)),
      el('td', {}, r.worst <= r.limit ? '✓' : '✗')));
    const head = el('tr', {}, ...['about.body', 'about.check', 'about.worst', 'about.limit', ''].map(k => el('th', {}, k ? t(k) : '')));
    return el('div', {},
      el('p', { class: 'dim' }, t('about.tableNote', { ref: v.reference, n: String(v.dates), from: v.from.slice(0, 4), to: v.to })),
      el('table', { class: 'verify' }, head, ...rows),
      el('p', { class: 'dim' }, t('about.units')));
  }
}
