// Visible error messages (German or English): instead of a page that stays empty or half empty when something fails.
import { t } from './i18n';

const shown = new Set<string>();
let box: HTMLElement | null = null;

/** Shows a message in a box at the top of the page; the same message only once. */
export function showError(message: string, detail?: string) {
  const key = message + '|' + (detail ?? '');
  if (shown.has(key) || shown.size >= 5) return;
  shown.add(key);
  if (!box) {
    box = document.createElement('div');
    box.id = 'errors';
    box.setAttribute('role', 'alert');
    const close = document.createElement('button');
    close.className = 'close';
    close.textContent = '×';
    close.title = t('error.close');
    close.addEventListener('click', () => box?.remove());
    const reload = document.createElement('button');
    reload.className = 'reload';
    reload.textContent = t('error.reload');
    reload.addEventListener('click', () => location.reload());
    const title = document.createElement('strong');
    title.textContent = t('error.title');
    box.append(close, title, document.createElement('ul'), reload);
    document.body.append(box);
  }
  const li = document.createElement('li');
  li.textContent = message;
  if (detail) {
    const d = document.createElement('span');
    d.className = 'detail';
    d.textContent = ` (${detail})`;
    li.append(d);
  }
  box.querySelector('ul')!.append(li);
}

/** Loads a JSON file of the page; on failure shows which data are missing and gives null. */
export async function loadJson<T>(url: string, what: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } catch (e) {
    showError(t('error.load', { what: t(`error.what.${what}`) }), e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** True when the browser can draw with WebGL; otherwise says so on the page. */
export function checkWebGl(): boolean {
  const c = document.createElement('canvas');
  if (c.getContext('webgl2') || c.getContext('webgl')) return true;
  showError(t('error.webgl'));
  return false;
}

/** Anything not caught elsewhere: show it instead of failing silently. */
export function catchAll() {
  window.addEventListener('error', e => showError(t('error.unexpected'), e.message));
  window.addEventListener('unhandledrejection', e => showError(t('error.unexpected'), e.reason instanceof Error ? e.reason.message : String(e.reason)));
}
