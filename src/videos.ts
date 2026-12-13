// Films by ARTE, ZDF and ARD (German) and PBS, BBC and NASA (English) about what is chosen. They play here in a window, but
// first a warning: nothing at all is loaded from YouTube (not even a preview picture) before someone agrees, for each film anew.
import videos from './data/videos.json';
import { el, makeWindow } from './dom';
import { lang, t } from './i18n';

interface Video { id: string; by: string; title: string; minutes: number; until?: string; for: string[] }

/** Those about a body or spacecraft ('exoplanets': stars with planets and these; 'tour:<id>': a guided tour) that can still be watched on that day. */
export function videosFor(id: string, l: 'de' | 'en', day = new Date().toISOString().slice(0, 10)): Video[] {
  return (videos[l] as Video[]).filter(v => v.for.includes(id) && (!v.until || v.until >= day));
}

/** Told when the window with a film opens and closes (the app rests meanwhile). */
export const filmWindow = { changed: (_open: boolean) => {} };

let shown: Video, win: ReturnType<typeof makeWindow> | null = null;
function openFilm(v: Video) {
  shown = v;
  if (!win) {
    win = makeWindow('film', close => {
      const onYouTube = () => el('a', { href: `https://www.youtube.com/watch?v=${shown.id}`, target: '_blank', rel: 'noopener noreferrer' }, t('video.onYouTube') + ' ↗');
      const stage = el('div', { class: 'film-stage' });
      const yes = el('button', { class: 'plain film-yes' }, '▶ ' + t('video.agree')), no = el('button', { class: 'plain' }, t('video.cancel'));
      no.addEventListener('click', close);
      yes.addEventListener('click', () => {
        // YouTube wants to know which site embeds its player, else it refuses (error 153).
        stage.replaceChildren(el('iframe', { src: `https://www.youtube-nocookie.com/embed/${shown.id}?autoplay=1&rel=0&hl=${lang}`, title: shown.title,
          allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', referrerpolicy: 'strict-origin-when-cross-origin' }));
        stage.classList.add('plays');
        stage.after(el('p', { class: 'dim' }, t('video.trouble') + ' ', onYouTube()));
      });
      stage.append(el('h3', {}, t('video.warnTitle')), el('p', {}, t('video.warn')), el('p', {}, t('video.warnNothing')), el('div', { class: 'film-choice' }, yes, no),
        el('p', { class: 'dim' }, el('a', { href: 'https://policies.google.com/privacy?hl=' + lang, target: '_blank', rel: 'noopener noreferrer' }, t('video.policy') + ' ↗')));
      return { title: shown.title, kids: [el('p', { class: 'dim' }, t('video.by', { by: shown.by, min: shown.minutes })), stage] };
    }, () => t('about.close'));
    win.dialog.addEventListener('close', () => {
      win!.dialog.replaceChildren(); // ends the film
      filmWindow.changed(false);
    });
  }
  win.open();
  filmWindow.changed(true);
}

const buttons = (list: Video[], note = '') => list.map(v => {
  const b = el('button', { class: 'video' }, el('span', { class: 'icon', 'aria-hidden': 'true' }, '▶'),
    el('span', {}, v.title, el('span', { class: 'extra' }, t('video.by', { by: v.by, min: v.minutes }) + note)));
  b.addEventListener('click', () => openFilm(v));
  return b;
});

/** In German the English ones follow below, folded unless they are few and the only ones: else a telescope with films would seem to have none. */
export function videoBox(id: string): HTMLElement[] {
  const list = videosFor(id, lang), foreign = lang === 'en' ? [] : videosFor(id, 'en');
  if (!list.length && !foreign.length) return [];
  const box: HTMLElement[] = [el('h3', {}, t('video.title')), ...buttons(list)];
  if (foreign.length) {
    const more = el('details', { class: 'tour-films' }, el('summary', {}, `🎬 ${t('video.inEnglish')} (${foreign.length})`), ...buttons(foreign, ` · ${t('video.english')}`));
    more.open = !list.length && foreign.length <= 3;
    box.push(more);
  }
  return box;
}

/** Those of a tour; English ones, and said so, when there are none in German. */
export function tourVideos(id: string, day?: string): { list: Video[]; foreign: boolean } {
  const list = videosFor(`tour:${id}`, lang, day), foreign = !list.length && lang !== 'en';
  return { list: foreign ? videosFor(`tour:${id}`, 'en', day) : list, foreign };
}

let unfolded = false;
/** Folded, because the card of a tour is small; stays open from stop to stop. */
export function tourVideoBox(id: string): HTMLElement[] {
  const { list, foreign } = tourVideos(id);
  if (!list.length) return [];
  const box = el('details', { class: 'tour-films' }, el('summary', {}, `🎬 ${t('video.title')} (${list.length})`), ...buttons(list, foreign ? ` · ${t('video.english')}` : ''));
  box.open = unfolded;
  box.addEventListener('toggle', () => { unfolded = box.open; });
  return [box];
}
