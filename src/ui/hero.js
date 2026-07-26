/* The cinematic hero shared by every detail page.

   Backdrop → parallax + Ken Burns, poster → tilt, and the artwork's own
   dominant colour becomes --art so buttons, meters and section rules all
   pick up the film's palette. */

import { escapeHtml } from '../core/utils.js';
import { applyArtAccent } from '../core/palette.js';
import { openArtworkPicker } from './artwork.js';
import { icon } from './icons.js';

export function renderHero({
  backdrop = '',
  poster = '',
  logo = '',
  crumbs = '',
  title = '',
  titleSuffix = '',
  tagline = '',
  facts = [],
  scores = '',
  genres = '',
  actions = '',
  overview = '',
  progress = '',
  note = '',
  editable = true,
} = {}) {
  const factsHtml = facts.filter(Boolean).join('<span class="dot"></span>');

  return `<header class="hero" id="hero">
    ${backdrop
      ? `<div class="hero__bg" data-parallax="0.14" style="background-image:url('${backdrop}')"></div>`
      : '<div class="hero__bg" style="background:linear-gradient(160deg,var(--surface),var(--bg))"></div>'}
    <div class="hero__scrim"></div>
    <div class="hero__bloom"></div>
    <div class="hero__vignette"></div>

    ${editable ? `<button type="button" class="art-edit art-edit--bg" data-art="background">
      ${icon('image')} Change background
    </button>` : ''}

    <div class="hero__inner">
      <div class="hero__poster" data-tilt="6">
        ${poster
          ? `<img src="${poster}" alt="${escapeHtml(title)} poster" fetchpriority="high" id="hero-poster-img">`
          : `<div class="noart" style="aspect-ratio:2/3">${escapeHtml(title)}</div>`}
        ${editable ? `<button type="button" class="art-edit art-edit--poster" data-art="poster">
          ${icon('image')} Change poster
        </button>` : ''}
      </div>

      <div class="hero__meta">
        ${crumbs ? `<div class="hero__crumbs">${crumbs}</div>` : ''}
        ${logo
          ? `<img class="hero__logo" src="${logo}" alt="${escapeHtml(title)}">`
          : `<h1 class="hero__title">${escapeHtml(title)}${titleSuffix ? ` <small>${titleSuffix}</small>` : ''}</h1>`}
        ${logo ? `<h1 class="sr-only">${escapeHtml(title)}</h1>` : ''}
        ${tagline ? `<p class="hero__tagline">“${escapeHtml(tagline)}”</p>` : ''}
        ${factsHtml ? `<div class="hero__facts">${factsHtml}</div>` : ''}
        ${scores ? `<div class="hero__scores">${scores}</div>` : ''}
        ${genres ? `<div class="hero__genres">${genres}</div>` : ''}
        ${actions ? `<div class="hero__actions">${actions}</div>` : ''}
        ${progress}
        ${overview ? `<p class="hero__overview">${escapeHtml(overview)}</p>` : ''}
        ${note ? `<div class="hero__note">${note}</div>` : ''}
      </div>
    </div>
  </header>`;
}

/**
 * Binds the artwork buttons and paints the page accent.
 * `target` is the descriptor the artwork picker understands.
 */
export function initHero(target, { accentSource, onArtworkChange } = {}) {
  if (accentSource) applyArtAccent(accentSource);

  document.querySelectorAll('.hero [data-art]').forEach(button => {
    button.addEventListener('click', event => {
      event.preventDefault();
      openArtworkPicker(target, button.dataset.art, onArtworkChange);
    });
  });
}

export function score(label, value, tone = '') {
  if (!value) return '';

  return `<span class="score ${tone ? `score--${tone}` : ''}">
    <span class="score__v">${value}</span>
    <span class="score__l">${escapeHtml(label)}</span>
  </span>`;
}

export function genreChips(genres = [], hrefBuilder = null) {
  return genres.map(genre => hrefBuilder
    ? `<a class="chip" href="${hrefBuilder(genre)}">${escapeHtml(genre.name)}</a>`
    : `<span class="chip">${escapeHtml(genre.name)}</span>`).join('');
}

/** External service buttons, in a consistent order everywhere. */
export function extLinks(links = []) {
  const html = links
    .filter(link => link.href)
    .map(link => `<a class="ext ext--${link.kind}" href="${link.href}" target="_blank" rel="noopener">
      <span class="ext__dot"></span>${escapeHtml(link.label)}${icon('external', 'style="width:12px;height:12px;opacity:.6"')}
    </a>`).join('');

  return html ? `<div class="ext-row">${html}</div>` : '';
}

/** Picks the best English (or language-neutral) logo TMDB offers. */
export function bestLogo(images) {
  const logos = images?.logos || [];
  if (logos.length === 0) return null;

  const preferred = logos.filter(logo =>
    ['en', null, ''].includes(logo.iso_639_1) && !/\.svg$/i.test(logo.file_path));

  const pool = preferred.length ? preferred : logos.filter(l => !/\.svg$/i.test(l.file_path));
  if (pool.length === 0) return null;

  return pool.sort((a, b) =>
    (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0))[0];
}
