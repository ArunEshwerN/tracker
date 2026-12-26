import { icon } from './icons.js';
import { closePopover } from './primitives/popover.js';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), '
  + 'select:not([disabled]):not(.dd__native), summary, [tabindex]:not([tabindex="-1"])';

let keysBound = false;
let returnFocus = null;

const openOverlay = () => document.querySelector('.modal-overlay:not(.is-closing)');

function bindKeys() {
  if (keysBound) return;
  keysBound = true;

  document.addEventListener('keydown', event => {
    const overlay = openOverlay();
    if (!overlay) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!overlay.dataset.locked) hideModal();
      return;
    }

    if (event.key !== 'Tab') return;

    const nodes = [...overlay.querySelectorAll(FOCUSABLE)].filter(node => node.getClientRects().length);
    if (!nodes.length) return;

    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const outside = !overlay.contains(document.activeElement);

    if (event.shiftKey && (document.activeElement === first || outside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || outside)) {
      event.preventDefault();
      first.focus();
    }
  });

  window.addEventListener('hashchange', () => hideModal(true));
}

/**
 * Opens a modal (a bottom sheet on small screens) and returns the overlay so
 * callers can query their own controls out of it.
 *
 * options.size   — 'default' | 'wide' | 'full'
 * options.locked — disables Escape / backdrop dismissal
 */
export function showModal(title, bodyHtml, footerHtml = '', options = {}) {
  const opener = openOverlay() ? returnFocus : document.activeElement;
  closePopover();
  hideModal(true);
  returnFocus = opener;
  bindKeys();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  if (options.locked) overlay.dataset.locked = '1';

  const sizeClass = options.size === 'wide' ? ' modal--wide'
    : options.size === 'full' ? ' modal--full' : '';

  overlay.innerHTML = `
    <div class="modal${sizeClass}" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">
      <div class="modal__head">
        <h2 class="modal__title" id="modal-title">${title}</h2>
        ${options.headExtra || ''}
        <button type="button" class="icon-btn" data-modal-close aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal__foot">${footerHtml}</div>` : ''}
    </div>`;

  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';

  overlay.querySelector('[data-modal-close]').addEventListener('click', () => hideModal());
  overlay.querySelectorAll('[data-modal-cancel]').forEach(button =>
    button.addEventListener('click', () => hideModal()));
  overlay.addEventListener('mousedown', event => {
    if (event.target === overlay && !options.locked) hideModal();
  });

  (overlay.querySelector('[autofocus]') || overlay.querySelector('.modal')).focus();
  return overlay;
}

export function hideModal(immediate = false) {
  const overlays = document.querySelectorAll('.modal-overlay');
  if (overlays.length === 0) return;

  closePopover();
  overlays.forEach(overlay => {
    if (immediate) { overlay.remove(); return; }
    overlay.classList.add('is-closing');
    setTimeout(() => overlay.remove(), 170);
  });

  document.body.style.overflow = '';
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

/** Promise-based replacement for window.confirm, styled like the rest of WHU. */
export function confirmModal({
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
} = {}) {
  return new Promise(resolve => {
    const overlay = showModal(
      title,
      `<p style="line-height:1.65;color:var(--text-2)">${message}</p>`,
      `<button type="button" class="btn" data-confirm-no>${cancelLabel}</button>
       <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-confirm-yes>${confirmLabel}</button>`
    );

    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      hideModal();
      resolve(value);
    };

    // Any other way of closing (Escape, backdrop, route change) counts as "no".
    const observer = new MutationObserver(() => {
      if (!overlay.isConnected || overlay.classList.contains('is-closing')) finish(false);
    });
    observer.observe(document.body, { childList: true });
    observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });

    overlay.querySelector('[data-confirm-yes]').addEventListener('click', () => finish(true));
    overlay.querySelector('[data-confirm-no]').addEventListener('click', () => finish(false));
    overlay.querySelector('[data-confirm-yes]').focus();
  });
}
