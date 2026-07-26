import { escapeHtml } from '../core/utils.js';
import { icon } from './icons.js';

/**
 * The single poster tile used by every rail, wall and grid in WHU.
 *
 * shape   — 'portrait' | 'landscape' | 'square'
 * hover   — when true the caption lives inside the artwork and lifts in on
 *           hover (used for dense walls); otherwise it sits underneath.
 * quick   — [{ icon, label, action }] floating buttons, emitted as
 *           data-card-action so pages can delegate one listener.
 */
export function card({
  href = '#',
  image = null,
  title = '',
  sub = '',
  blurb = '',
  rating = null,
  badge = '',
  rank = null,
  progress = null,
  shape = 'portrait',
  hover = false,
  tilt = true,
  quick = [],
  id = '',
  className = '',
  reveal = true,
} = {}) {
  const safeTitle = escapeHtml(title);

  const art = image
    ? `<img src="${image}" alt="${safeTitle}" loading="lazy" decoding="async">`
    : `<div class="noart">${safeTitle || 'No artwork'}</div>`;

  const caption = `
    <div class="card__t">${safeTitle}</div>
    ${sub ? `<div class="card__s">${sub}</div>` : ''}
    ${hover && blurb ? `<div class="card__blurb">${escapeHtml(blurb)}</div>` : ''}`;

  const quickHtml = quick.length
    ? `<div class="card__quick">${quick.map(action => `
        <button type="button"
                class="card__qbtn ${action.danger ? 'card__qbtn--danger' : ''}"
                data-card-action="${action.action}"
                data-card-id="${id}"
                title="${escapeHtml(action.label || '')}"
                aria-label="${escapeHtml(action.label || '')}">${icon(action.icon)}</button>`).join('')}</div>`
    : '';

  return `<a class="card card--${shape} ${className}"
             href="${href}"
             ${id ? `data-card-id="${id}"` : ''}
             ${tilt ? 'data-tilt="7"' : ''}
             ${reveal ? 'data-reveal' : ''}>
    <div class="card__art">
      ${art}
      ${hover ? '<div class="card__veil"></div>' : ''}
      ${rank !== null ? `<span class="card__chip card__chip--tl card__chip--rank">${rank}</span>` : ''}
      ${badge ? `<span class="card__chip card__chip--tl">${badge}</span>` : ''}
      ${rating ? `<span class="card__chip card__chip--tr card__chip--star">★ ${rating}</span>` : ''}
      ${quickHtml}
      ${hover ? `<div class="card__hoverbody">${caption}</div>` : ''}
      ${progress !== null ? `<div class="card__progress"><i style="width:${Math.max(0, Math.min(100, progress))}%"></i></div>` : ''}
    </div>
    ${hover ? '' : `<div class="card__body">${caption}</div>`}
  </a>`;
}

/** A horizontally scrolling shelf with hover arrows. */
export function rail(cardsHtml, { id = '' } = {}) {
  if (!cardsHtml) return '';

  return `<div class="rail-wrap">
    <button type="button" class="rail-nav rail-nav--prev" aria-label="Scroll left">${icon('chevLeft')}</button>
    <div class="rail" ${id ? `id="${id}"` : ''}>${cardsHtml}</div>
    <button type="button" class="rail-nav rail-nav--next" aria-label="Scroll right">${icon('chevRight')}</button>
  </div>`;
}

export function section({ title, count = null, link = null, linkLabel = 'View all', body, id = '' }) {
  return `<section class="section" ${id ? `id="${id}"` : ''}>
    <div class="section__head">
      <h2 class="section__title">${escapeHtml(title)}${count !== null ? `<span class="section__count">${count}</span>` : ''}</h2>
      ${link ? `<a href="${link}" class="section__link">${escapeHtml(linkLabel)}${icon('arrowRight')}</a>` : ''}
    </div>
    ${body}
  </section>`;
}

export function emptyState({ title, text = '', iconName = 'film', action = '' }) {
  return `<div class="empty">
    <div class="empty__icon">${icon(iconName)}</div>
    <div class="empty__title">${escapeHtml(title)}</div>
    ${text ? `<div class="empty__text">${text}</div>` : ''}
    ${action}
  </div>`;
}

export function stat({ label, value, sub = '', tone = 'accent', count = null, decimals = 0, prefix = '', suffix = '' }) {
  const valueHtml = count !== null
    ? `<span data-count="${count}" data-count-decimals="${decimals}" data-count-prefix="${prefix}" data-count-suffix="${suffix}">0</span>`
    : value;

  return `<div class="stat stat--${tone}" data-reveal>
    <div class="stat__label">${escapeHtml(label)}</div>
    <div class="stat__value">${valueHtml}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

/** SVG progress ring — used for show completion. */
export function ring(percent, size = 54, stroke = 5) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, percent)) / 100);

  return `<div class="ring" style="--ring-circumference:${circumference.toFixed(1)}">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs>
        <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="var(--art)"/>
          <stop offset="1" stop-color="var(--accent-2)"/>
        </linearGradient>
      </defs>
      <circle class="ring__track" cx="${size / 2}" cy="${size / 2}" r="${radius}" stroke-width="${stroke}"/>
      <circle class="ring__value" cx="${size / 2}" cy="${size / 2}" r="${radius}"
              stroke-width="${stroke}" stroke-dashoffset="${offset.toFixed(1)}"/>
    </svg>
    <span class="ring__label">${Math.round(percent)}%</span>
  </div>`;
}

export function meter(percent, { tone = '', slim = false } = {}) {
  return `<div class="meter ${tone ? `meter--${tone}` : ''} ${slim ? 'meter--slim' : ''}">
    <div class="meter__fill" style="width:${Math.max(0, Math.min(100, percent))}%"></div>
  </div>`;
}
