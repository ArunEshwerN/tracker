import { icon } from './icons.js';

let escapeBound = false;

function bindEscape() {
  if (escapeBound) return;
  escapeBound = true;

  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;

    const open = document.querySelector('.modal-overlay:not(.is-closing)');
    if (open && !open.dataset.locked) hideModal();
  });
}

/**
 * Opens a modal and returns the overlay so callers can query their own
 * controls out of it.
 *
 * options.size   — 'default' | 'wide' | 'full'
 * options.locked — disables Escape / backdrop dismissal
 */
export function showModal(title, bodyHtml, footerHtml = '', options = {}) {
  hideModal(true);
  bindEscape();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  if (options.locked) overlay.dataset.locked = '1';

  const sizeClass = options.size === 'wide' ? ' modal--wide'
    : options.size === 'full' ? ' modal--full' : '';

  overlay.innerHTML = `
    <div class="modal${sizeClass}" role="dialog" aria-modal="true" aria-label="${title}">
      <div class="modal__head">
        <div class="modal__title">${title}</div>
        ${options.headExtra || ''}
        <button class="icon-btn" data-modal-close aria-label="Close">${icon('close')}</button>
      </div>
      <div class="modal__body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal__foot">${footerHtml}</div>` : ''}
    </div>`;

  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';

  overlay.querySelector('[data-modal-close]')?.addEventListener('click', () => hideModal());
  overlay.addEventListener('mousedown', event => {
    if (event.target === overlay && !options.locked) hideModal();
  });

  overlay.querySelector('[autofocus]')?.focus();
  return overlay;
}

export function hideModal(immediate = false) {
  const overlays = document.querySelectorAll('.modal-overlay');
  if (overlays.length === 0) return;

  overlays.forEach(overlay => {
    if (immediate) { overlay.remove(); return; }
    overlay.classList.add('is-closing');
    setTimeout(() => overlay.remove(), 170);
  });

  document.body.style.overflow = '';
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
      `<p style="font-size:14px;line-height:1.65;color:var(--text-2)">${message}</p>`,
      `<button class="btn" data-confirm-no>${cancelLabel}</button>
       <button class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-confirm-yes>${confirmLabel}</button>`
    );

    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      hideModal();
      resolve(value);
    };

    overlay.querySelector('[data-confirm-yes]')?.addEventListener('click', () => finish(true));
    overlay.querySelector('[data-confirm-no]')?.addEventListener('click', () => finish(false));
    overlay.querySelector('[data-modal-close]')?.addEventListener('click', () => finish(false));
    overlay.addEventListener('mousedown', event => {
      if (event.target === overlay) finish(false);
    });

    overlay.querySelector('[data-confirm-yes]')?.focus();
  });
}
