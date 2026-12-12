// Small helpers for building elements.
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else e.setAttribute(k, v);
  }
  e.append(...kids);
  return e;
};

/** A window that closes by ×, Escape or a click beside it. fill() is called every time it opens (the language may have changed). */
export function makeWindow(id: string, fill: (close: () => void) => { title: string; kids: (Node | string)[] }, closeText: () => string) {
  const dialog = el('dialog', { id, class: 'window', 'aria-labelledby': `${id}-title` }) as HTMLDialogElement;
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);
  return {
    dialog,
    open() {
      const x = el('button', { class: 'close', 'aria-label': closeText() }, '×');
      x.addEventListener('click', () => dialog.close());
      const { title, kids } = fill(() => dialog.close());
      dialog.replaceChildren(x, el('h2', { id: `${id}-title`, tabindex: '-1', autofocus: '' }, title), ...kids);
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    },
  };
}

let toast: HTMLElement | null = null, gone = 0;
/** A short message at the bottom, also read out. */
export function say(text: string, seconds = 5) {
  toast ??= el('div', { id: 'toast', role: 'status' });
  // An open window lies over everything else: then the message goes into it.
  (document.querySelector('dialog[open]') ?? document.body).append(toast);
  toast.textContent = text;
  toast.classList.add('on');
  clearTimeout(gone);
  gone = window.setTimeout(() => toast!.classList.remove('on'), seconds * 1000);
}
