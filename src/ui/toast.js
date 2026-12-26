import { icon } from './icons.js';

const ICONS = {
  success: 'check',
  error: 'alert',
  info: 'info',
};

function stack() {
  let element = document.querySelector('.toast-stack');

  if (!element) {
    element = document.createElement('div');
    element.className = 'toast-stack';
    element.setAttribute('role', 'status');
    element.setAttribute('aria-live', 'polite');
    document.body.appendChild(element);
  }

  return element;
}

/** Toasts stack rather than replacing each other, so a burst of saves reads. */
export function showToast(message, type = 'info', duration = 3200, action = null) {
  const host = stack();

  while (host.children.length >= 3) host.firstElementChild?.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `
    <span class="toast__icon">${icon(ICONS[type] || ICONS.info)}</span>
    <span class="toast__text"></span>
    ${action ? '<button type="button" class="toast__action"></button>' : ''}`;

  toast.querySelector('.toast__text').textContent = message;
  host.appendChild(toast);

  const dismiss = () => {
    if (toast.dataset.gone) return;
    toast.dataset.gone = '1';
    toast.classList.add('is-out');
    setTimeout(() => toast.remove(), 230);
  };

  const lifetime = action ? Math.max(duration, 6000) : duration;
  let timer = setTimeout(dismiss, lifetime);
  const hold = () => clearTimeout(timer);
  const release = () => { hold(); timer = setTimeout(dismiss, lifetime); };

  toast.addEventListener('pointerenter', hold);
  toast.addEventListener('pointerleave', release);
  toast.addEventListener('focusin', hold);
  toast.addEventListener('focusout', release);

  const button = toast.querySelector('.toast__action');
  if (button) {
    button.textContent = action.label;
    button.addEventListener('click', event => {
      event.stopPropagation();
      hold();
      dismiss();
      action.run();
    });
  }

  toast.addEventListener('click', () => { hold(); dismiss(); });

  return toast;
}
