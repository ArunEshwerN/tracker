import { icon } from './icons.js';

/* Letterboxd-ish vocabulary: a number is a number, but a word is a verdict. */
const CAPTIONS = [
  '', 'Unwatchable', 'Bad', 'Weak', 'Meh', 'Fine',
  'Good', 'Really good', 'Great', 'Superb', 'Masterpiece',
];

const readout = value => (value
  ? `<b>${value} / 10</b><span>${CAPTIONS[value]}</span>`
  : '<b>– / 10</b><span>Not rated</span>');

export function renderRating(current, { id = 'rating' } = {}) {
  return `<div class="rating-field">
    <div class="rating__readout" id="${id}-caption" aria-live="polite">${readout(current)}</div>
    <div class="rating" id="${id}" role="radiogroup" aria-label="Your rating out of ten">
      ${Array.from({ length: 10 }, (_, i) => i + 1).map(value => `
        <button type="button" class="rating__btn" role="radio" aria-checked="${current === value}"
                tabindex="${value === (current || 1) ? 0 : -1}"
                aria-label="${value} out of 10, ${CAPTIONS[value]}"
                data-val="${value}">${value}</button>`).join('')}
    </div>
  </div>`;
}

/** Hover preview, click and arrow-key selection. Returns { clear }. */
export function initRating(containerId, callback) {
  const container = document.getElementById(containerId);
  if (!container) return null;

  const caption = document.getElementById(`${containerId}-caption`);
  const buttons = [...container.querySelectorAll('.rating__btn')];
  let selected = buttons.findIndex(button => button.getAttribute('aria-checked') === 'true') + 1 || null;

  const paint = preview => {
    const shown = preview || selected;
    buttons.forEach((button, index) => {
      button.classList.toggle('is-lit', Boolean(shown) && index < shown);
      button.setAttribute('aria-checked', String(index + 1 === selected));
      button.tabIndex = index + 1 === (selected || 1) ? 0 : -1;
    });
    if (caption) caption.innerHTML = readout(shown);
  };

  const select = value => {
    selected = value;
    paint();
    callback?.(selected);
  };

  container.addEventListener('pointerover', event => {
    const button = event.target.closest('[data-val]');
    if (button && event.pointerType === 'mouse') paint(Number(button.dataset.val));
  });
  container.addEventListener('pointerleave', () => paint());

  container.addEventListener('click', event => {
    const button = event.target.closest('[data-val]');
    if (button) select(Number(button.dataset.val));
  });

  container.addEventListener('keydown', event => {
    let value = null;
    if (event.key === 'Home') value = 1;
    else if (event.key === 'End') value = 10;
    else {
      const delta = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!delta) return;
      const at = Number(event.target.dataset.val) || selected || 0;
      value = Math.max(1, Math.min(10, selected ? at + delta : at));
    }
    event.preventDefault();
    select(value);
    buttons[value - 1].focus();
  });

  paint();
  return { clear: () => select(null) };
}

export function ratingDisplay(value) {
  if (!value) return '';
  return `<span class="rating__read" title="Your rating">${icon('starFill')}${value}</span>`;
}

export function ratingCaption(value) {
  return CAPTIONS[value] || '';
}
