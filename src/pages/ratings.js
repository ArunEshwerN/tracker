/* Ratings — everything you have scored, newest or highest first. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, formatDate, episodeCode, plural } from '../core/utils.js';
import { card, emptyState } from '../ui/card.js';
import { enhance } from '../ui/motion.js';

const PAGE_SIZE = 60;
const TYPES = [
  ['all', 'All'], ['movie', 'Movies'], ['tv', 'Shows'], ['season', 'Seasons'], ['episode', 'Episodes'],
];

// Module state so filters survive a visit to a detail page.
let filters = { type: 'all', score: null, sort: 'recent', limit: PAGE_SIZE };
let rows = [];

async function loadRows() {
  const [ratings, history] = await Promise.all([store.getRatings(), store.getHistory()]);

  const known = new Map();
  for (const watch of history) {
    if (watch.mediaType === 'episode') {
      known.set(`tv_${watch.showTmdbId}`, watch.showTitle);
    } else {
      known.set(`movie_${watch.tmdbId}`, watch.title);
    }
  }

  const list = [];

  for (const [key, value] of Object.entries(ratings)) {
    const match = key.match(/^(movie|tv|person)_(\d+)(?:_s(\d+))?(?:_e(\d+))?$/);
    if (!match || !value.rating) continue;

    const [, type, id, season, episode] = match;
    const cached = await store.getCached(Number(id), type);
    const name = cached?.title || cached?.name || known.get(`${type}_${id}`) || `Title ${id}`;
    const code = episode !== undefined ? episodeCode(season, episode)
      : season !== undefined ? `Season ${season}` : '';
    const poster = (season !== undefined && episode === undefined
      && cached?.seasons?.find(entry => entry.season_number === Number(season))?.poster_path)
      || cached?.poster_path || cached?.profile_path;

    list.push({
      kind: episode !== undefined ? 'episode'
        : season !== undefined ? 'season'
          : type,
      href: episode !== undefined ? `#/episode/${id}/${season}/${episode}`
        : season !== undefined ? `#/show/${id}/season/${season}`
          : type === 'movie' ? `#/movie/${id}` : type === 'person' ? `#/person/${id}` : `#/show/${id}`,
      title: name,
      code,
      poster: poster ? tmdb.IMG.posterCard(poster) : null,
      rating: value.rating,
      at: value.at || '',
    });
  }

  return list;
}

export async function render() {
  return `<div class="page ratings">
    <div class="page-head">
      <div>
        <h1 class="page-title">Ratings</h1>
        <p class="page-sub" id="ratings-count">Your verdicts, out of ten.</p>
      </div>
      <select class="select" id="ratings-sort" aria-label="Sort by">
        <option value="recent">Recently rated</option>
        <option value="high">Highest rated</option>
        <option value="low">Lowest rated</option>
        <option value="title">Title: A–Z</option>
      </select>
    </div>
    <div class="tabs ratings__tabs" id="ratings-type" role="group" aria-label="Media type">
      ${TYPES.map(([value, label]) =>
        `<button type="button" class="tab" data-type="${value}">${label}</button>`).join('')}
    </div>
    <div class="ratings__scores" id="ratings-scores" role="group" aria-label="Your score">
      ${Array.from({ length: 10 }, (_, index) => 10 - index).map(score =>
        `<button type="button" class="chip" data-score="${score}" aria-label="Rated ${score}">${score}</button>`).join('')}
    </div>
    <div id="ratings-grid"></div>
    <div class="pager" id="ratings-pager"></div>
  </div>`;
}

export async function init() {
  rows = await loadRows();
  document.getElementById('ratings-sort').value = filters.sort;
  paint();

  const update = change => {
    filters = { ...filters, ...change, limit: PAGE_SIZE };
    paint();
  };

  document.getElementById('ratings-type')?.addEventListener('click', event => {
    const button = event.target.closest('[data-type]');
    if (button) update({ type: button.dataset.type });
  });

  document.getElementById('ratings-scores')?.addEventListener('click', event => {
    const button = event.target.closest('[data-score]');
    if (!button) return;
    const score = Number(button.dataset.score);
    update({ score: filters.score === score ? null : score });
  });

  document.getElementById('ratings-sort')?.addEventListener('change', event => update({ sort: event.target.value }));

  document.getElementById('ratings-pager')?.addEventListener('click', event => {
    if (!event.target.closest('button')) return;
    filters.limit += PAGE_SIZE;
    paint();
  });
}

const SORTERS = {
  recent: (a, b) => b.at.localeCompare(a.at),
  high: (a, b) => b.rating - a.rating || b.at.localeCompare(a.at),
  low: (a, b) => a.rating - b.rating || b.at.localeCompare(a.at),
  title: (a, b) => a.title.localeCompare(b.title),
};

function paint() {
  const grid = document.getElementById('ratings-grid');
  const pager = document.getElementById('ratings-pager');
  if (!grid) return;

  document.querySelectorAll('#ratings-type [data-type]').forEach(button => {
    const on = button.dataset.type === filters.type;
    button.classList.toggle('is-active', on);
    button.setAttribute('aria-pressed', String(on));
  });
  document.querySelectorAll('#ratings-scores [data-score]').forEach(button => {
    const on = Number(button.dataset.score) === filters.score;
    button.classList.toggle('is-on', on);
    button.setAttribute('aria-pressed', String(on));
  });

  const shown = rows.filter(row => (filters.type === 'all' || row.kind === filters.type)
    && (filters.score === null || Math.floor(row.rating) === filters.score))
    .sort(SORTERS[filters.sort]);

  document.getElementById('ratings-count').textContent = plural(shown.length, 'rating');
  pager.innerHTML = shown.length > filters.limit ? '<button type="button" class="btn">Show more</button>' : '';

  if (!shown.length) {
    grid.className = '';
    grid.innerHTML = emptyState(rows.length
      ? { title: 'No matches', text: 'Try another type or score.', iconName: 'search' }
      : {
        title: 'Nothing rated yet',
        text: 'Rate a movie, series or episode and it will appear here.',
        iconName: 'star',
      });
    return;
  }

  grid.className = 'grid';
  grid.innerHTML = shown.slice(0, filters.limit).map(row => card({
    href: row.href,
    image: row.poster,
    title: row.title,
    sub: [row.code, row.at ? formatDate(row.at) : ''].filter(Boolean).map(escapeHtml).join(' · '),
    rating: row.rating,
    reveal: false,
  })).join('');

  enhance(grid);
}
