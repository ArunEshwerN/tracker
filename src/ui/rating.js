import { icon } from './icons.js';

/* Letterboxd-ish vocabulary: a number is a number, but a word is a verdict. */
const CAPTIONS = [
  '', 'Unwatchable', 'Bad', 'Weak', 'Meh', 'Fine',
  'Good', 'Really good', 'Great', 'Superb', 'Masterpiece',
];

export function renderRating(current, { id = 'rating' } = {}) {
  return `<div class="rating" id="${id}" role="radiogroup" aria-label="Rating out of ten">
      ${Array.from({ length: 10 }, (_, i) => i + 1).map(value => `
        <button type="button"
                class="rating__btn ${current === value ? 'is-active' : ''}"
                role="radio"
                aria-checked="${current === value}"
                aria-label="${value} out of 10 — ${CAPTIONS[value]}"
                data-val="${value}">${value}</button>`).join('')}
    </div>
    <div class="rating__caption" id="${id}-caption">${current ? CAPTIONS[current] : 'Pick a score'}</div>`;
}

/**
 * Wires hover-fill, click-to-set and click-again-to-clear.
 * `callback` receives the selected value, or null when cleared.
 */
export function initRating(containerId, callback) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const caption = document.getElementById(`${containerId}-caption`);
  const buttons = [...container.querySelectorAll('.rating__btn')];
  let selected = buttons.findIndex(button => button.classList.contains('is-active')) + 1 || null;

  const paint = (upTo, activeValue) => {
    buttons.forEach((button, index) => {
      button.classList.toggle('is-lit', upTo > 0 && index + 1 <= upTo && index + 1 !== activeValue);
      button.classList.toggle('is-active', index + 1 === activeValue);
      button.setAttribute('aria-checked', String(index + 1 === activeValue));
    });

    if (caption) {
      const shown = upTo || activeValue;
      caption.textContent = shown ? CAPTIONS[shown] : 'Pick a score';
    }
  };

  container.addEventListener('pointerover', event => {
    const button = event.target.closest('[data-val]');
    if (button) paint(Number(button.dataset.val), selected);
  });

  container.addEventListener('pointerleave', () => paint(selected || 0, selected));

  container.addEventListener('click', event => {
    const button = event.target.closest('[data-val]');
    if (!button) return;

    const value = Number(button.dataset.val);
    selected = selected === value ? null : value;

    paint(selected || 0, selected);
    callback?.(selected);
  });

  paint(selected || 0, selected);
}

export function ratingDisplay(value) {
  if (!value) return '<span class="muted">—</span>';
  return `<span class="rating__read">${icon('starFill')}${value}</span>`;
}

export function ratingCaption(value) {
  return CAPTIONS[value] || '';
}
