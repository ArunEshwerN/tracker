import { icon } from './icons.js';

const ICONS = {
  success: 'checkCircle',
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
export function showToast(message, type = 'info', duration = 3200) {
  const host = stack();

  // Keep the stack short enough to stay out of the way.
  while (host.children.length >= 4) host.firstElementChild?.remove();

  const toast = document.createElement('div');
  toast.className = `toast toast--${type}`;
  toast.innerHTML = `
    <span class="toast__icon">${icon(ICONS[type] || ICONS.info)}</span>
    <span class="toast__text"></span>
    <span class="toast__life" style="animation-duration:${duration}ms"></span>`;

  toast.querySelector('.toast__text').textContent = message;
  host.appendChild(toast);

  const dismiss = () => {
    if (toast.dataset.gone) return;
    toast.dataset.gone = '1';
    toast.classList.add('is-out');
    setTimeout(() => toast.remove(), 230);
  };

  const timer = setTimeout(dismiss, duration);
  toast.addEventListener('click', () => { clearTimeout(timer); dismiss(); });

  return toast;
}
