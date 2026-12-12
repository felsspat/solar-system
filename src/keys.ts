// The whole picture by keyboard, and what changes read out for screen readers.
import { el } from './dom';
import { t } from './i18n';
import type { App } from './view/app';

export interface KeyActions { play(): void; faster(): void; slower(): void; now(): void; help(): void; back(): void; touring(): boolean }

export function setupKeys(app: App, act: KeyActions) {
  const view = document.getElementById('view')!;
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.altKey || e.metaKey || document.querySelector('dialog[open]')) return;
    const on = e.target as HTMLElement;
    if (on.closest?.('input, select, textarea')) return;
    // Arrows and space mean something else in the panels: there they scroll and press buttons.
    const free = on === document.body || on === view;
    const step = e.shiftKey ? 0.35 : 0.09;
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowRight':
        if (!free || act.touring()) return; // a tour goes to its next stop
        app.controls.turnBy(e.key === 'ArrowLeft' ? -step : step, 0);
        break;
      case 'ArrowUp': case 'ArrowDown':
        if (!free) return;
        app.controls.turnBy(0, e.key === 'ArrowUp' ? step : -step);
        break;
      case '+': case '=': app.controls.zoomBy(1 / 1.35); break;
      case '-': app.controls.zoomBy(1.35); break;
      case ' ':
        if (!free) return;
        act.play();
        break;
      case '.': act.faster(); break;
      case ',': act.slower(); break;
      case 'n': act.now(); break;
      case '/':
        document.body.classList.add('side-open');
        document.getElementById('search')!.focus();
        break;
      case '?': act.help(); break;
      case 'Escape':
        if (!act.touring()) act.back();
        return;
      default: return;
    }
    e.preventDefault();
  });
}

let box: HTMLElement | null = null;
/** Read out by screen readers, not seen. */
export function announce(text: string) {
  box ??= document.body.appendChild(el('div', { class: 'unseen', role: 'status' }));
  if (box.textContent !== text) box.textContent = text;
}

/** Names for everything that shows only a symbol, in the page's language. */
export function nameControls() {
  const view = document.getElementById('view')!;
  view.setAttribute('tabindex', '0');
  view.setAttribute('role', 'application');
  view.setAttribute('aria-label', t('a11y.view'));
  document.getElementById('labels')!.setAttribute('aria-hidden', 'true');
  for (const [id, key, role] of [['side', 'a11y.side'], ['info', 'a11y.info', 'region'], ['bar', 'a11y.bar'], ['tree', 'a11y.tree'], ['search', 'search'],
    ['t-date', 'a11y.date'], ['results', 'a11y.results', 'group'], ['switches', 'a11y.switches', 'group']]) {
    const e = document.getElementById(id)!;
    e.setAttribute('aria-label', t(key));
    if (role) e.setAttribute('role', role);
  }
}
