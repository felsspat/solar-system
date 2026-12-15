// First visit: what there is to see, with one click to each; later behind the "?" button, with the controls and keys.
import { el, makeWindow } from './dom';
import { t } from './i18n';

export interface Entry { icon: string; key: string; go: () => void }
const KEYS = ['arrows', 'zoom', 'space', 'speed', 'now', 'search', 'help', 'escape'];

export class Welcome {
  private win: ReturnType<typeof makeWindow>;

  constructor(entries: Entry[]) {
    this.win = makeWindow('welcome', close => {
      const cards = entries.map(e => {
        const b = el('button', { class: 'tour-card' }, el('span', { class: 'icon', 'aria-hidden': 'true' }, e.icon),
          el('span', {}, el('b', {}, t(`welcome.${e.key}`)), el('span', {}, t(`welcome.${e.key}.text`))));
        b.addEventListener('click', () => {
          close();
          e.go();
        });
        return b;
      });
      // The way most take: large, right below the cards.
      const look = el('button', { class: 'look' }, t('welcome.look') + ' →');
      look.addEventListener('click', close);
      const touch = window.matchMedia('(pointer: coarse)').matches;
      const keys = el('details', {}, el('summary', {}, t('keys.title')),
        el('table', {}, ...KEYS.map(k => el('tr', {}, el('th', {}, t(`keys.${k}`)), el('td', {}, t(`keys.${k}.text`))))));
      return { title: t('welcome.title'), kids: [el('p', {}, t('welcome.intro')), el('div', { class: 'cards' }, ...cards), look,
        el('p', { class: 'dim' }, t(touch ? 'welcome.touch' : 'welcome.mouse')), keys] };
    }, () => t('about.close'));
  }

  open() {
    this.win.open();
  }

  /** Only once, and never for someone who followed a link to something. */
  first(plain: boolean) {
    if (!plain || localStorage.getItem('welcomed')) return;
    localStorage.setItem('welcomed', '1');
    this.open();
  }
}
