/** Native dialog provides an inert background and keyboard focus containment. */
export function initMenu() {
  const dialog = document.querySelector('#mobile-menu');
  const trigger = document.querySelector('.menu-toggle');
  const closeButton = dialog?.querySelector('.menu-close');
  if (!dialog || !trigger || !closeButton || typeof dialog.showModal !== 'function') return;
  trigger.hidden = false;
  const close = () => { if (dialog.open) dialog.close(); };
  trigger.addEventListener('click', () => {
    dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    document.body.classList.add('menu-open');
  });
  closeButton.addEventListener('click', close);
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('a[href], button:not([disabled]), [tabindex="0"]')].filter(element => element.getClientRects().length);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });
  dialog.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('menu-open');
    if (trigger.getClientRects().length) trigger.focus({ preventScroll: true });
  });
  dialog.querySelectorAll('a').forEach(link => link.addEventListener('click', close));
  const desktop = window.matchMedia('(min-width: 600px)');
  desktop.addEventListener('change', event => {
    if (event.matches && dialog.open) {
      close();
      // The mobile trigger is now hidden; keep keyboard focus on a visible control.
      document.querySelector('.site-header .wordmark')?.focus({ preventScroll: true });
    }
  });
  window.addEventListener('pagehide', close);
}
