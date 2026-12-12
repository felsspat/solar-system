// The page as an app: a service worker keeps its files (public/sw.js), and browsers that offer it get a button to install it.
import { el } from './dom';
import { t } from './i18n';

interface InstallEvent extends Event { prompt(): Promise<void> }

export async function installable(side: HTMLElement) {
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    if (document.getElementById('install')) return;
    const b = el('button', { id: 'install', class: 'sky-open' }, '📲 ' + t('install'));
    b.addEventListener('click', () => {
      void (e as InstallEvent).prompt();
      b.remove();
    });
    side.append(b);
  });
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('./sw.js').catch(() => console.info('no service worker'));
}
