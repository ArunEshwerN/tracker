import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatTime, escapeHtml, relativeDay, plural,
} from '../core/utils.js';
import { card, emptyState } from '../ui/card.js';
import { showToast } from '../ui/toast.js';
import { confirmModal } from '../ui/modal.js';
import { icon } from '../ui/icons.js';
import { enhance } from '../ui/motion.js';

const DAYS_PER_PAGE = 12;
const ITEMS_PER_PAGE = 60;

const state = {
  page: 1,
  type: 'all',
  query: '',
  sort: 'date',
  direction: 'desc',
  grouped: true,
};

export async function render() {
  const history = await store.getHistory();

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Watch <em>history</em></h1>
        <p class="page-sub">Every play, in order. ${plural(history.length, 'entry', 'entries')} logged.</p>
      </div>
    </div>

    <div class="toolbar" data-reveal>
      <input type="search" class="input toolbar__grow" id="h-search"
             placeholder="Search titles…" aria-label="Search history">
      <select class="select" id="h-type" aria-label="Media type">
        <option value="all">Everything</option>
        <option value="movie">Films only</option>
        <option value="episode">Episodes only</option>
      </select>
      <select class="select" id="h-sort" aria-label="Sort by">
        <option value="date">By date</option>
        <option value="rating">By rating</option>
      </select>
      <select class="select" id="h-dir" aria-label="Direction">
        <option value="desc">Newest first</option>
        <option value="asc">Oldest first</option>
      </select>
      <label class="switch toolbar__spacer">
        <input type="checkbox" id="h-grouped" checked>
        <span class="switch__track"></span>
        <span>Group by day</span>
      </label>
    </div>

    <div id="h-list"></div>
    <div id="h-pager" class="pager"></div>
  </div>`;
}

export function init() {
  Object.assign(state, {
    page: 1, type: 'all', query: '', sort: 'date', direction: 'desc', grouped: true,
  });

  syncDirectionLabels();
  paint();

  document.getElementById('h-search')?.addEventListener('input', event => {
    state.query = event.target.value.trim().toLowerCase();
    state.page = 1;
    paint();
  });

  document.getElementById('h-type')?.addEventListener('change', event => {
    state.type = event.target.value;
    state.page = 1;
    paint();
  });

  document.getElementById('h-sort')?.addEventListener('change', event => {
    state.sort = event.target.value;
    state.page = 1;
    syncDirectionLabels();
    paint();
  });

  document.getElementById('h-dir')?.addEventListener('change', event => {
    state.direction = event.target.value;
    state.page = 1;
    paint();
  });

  document.getElementById('h-grouped')?.addEventListener('change', event => {
    state.grouped = event.target.checked;
    state.page = 1;
    paint();
  });
}

function syncDirectionLabels() {
  const select = document.getElementById('h-dir');
  if (!select) return;

  const [descending, ascending] = select.options;
  descending.textContent = state.sort === 'rating' ? 'Highest rated' : 'Newest first';
  ascending.textContent = state.sort === 'rating' ? 'Lowest rated' : 'Oldest first';
}

async function filtered() {
  let items = await store.getHistory();

  if (state.type !== 'all') items = items.filter(entry => entry.mediaType === state.type);

  if (state.query) {
    items = items.filter(entry =>
      `${entry.title || ''} ${entry.showTitle || ''}`.toLowerCase().includes(state.query));
  }

  if (state.sort === 'rating') {
    const scored = [];

    for (const entry of items) {
      const isEpisode = entry.mediaType === 'episode';

      const rating = await store.getRating(
        isEpisode ? entry.showTmdbId : entry.tmdbId,
        isEpisode ? 'tv' : 'movie',
        isEpisode ? entry.seasonNumber : null,
        isEpisode ? entry.episodeNumber : null
      );

      scored.push({ ...entry, _rating: rating || 0 });
    }

    scored.sort((a, b) => state.direction === 'desc'
      ? b._rating - a._rating || new Date(b.watchedAt) - new Date(a.watchedAt)
      : a._rating - b._rating || new Date(a.watchedAt) - new Date(b.watchedAt));

    return scored;
  }

  items.sort((a, b) => state.direction === 'desc'
    ? new Date(b.watchedAt) - new Date(a.watchedAt)
    : new Date(a.watchedAt) - new Date(b.watchedAt));

  return items;
}

async function buildCard(entry) {
  const isEpisode = entry.mediaType === 'episode';
  const cached = await store.getCached(
    isEpisode ? entry.showTmdbId : entry.tmdbId,
    isEpisode ? 'tv' : 'movie'
  );

  const display = await store.getHistoryEntryDisplay(entry, cached);

  const rating = await store.getRating(
    isEpisode ? entry.showTmdbId : entry.tmdbId,
    isEpisode ? 'tv' : 'movie',
    isEpisode ? entry.seasonNumber : null,
    isEpisode ? entry.episodeNumber : null
  );

  let image = null;
  let shape = 'portrait';

  if (isEpisode) {
    if (entry.stillPath) { image = tmdb.IMG.stillCard(entry.stillPath); shape = 'landscape'; }
    else if (cached?.poster_path) image = tmdb.IMG.posterCard(cached.poster_path);
    else if (entry.posterPath) image = tmdb.IMG.posterCard(entry.posterPath);
  } else {
    const poster = cached?.poster_path || entry.posterPath;
    if (poster) image = tmdb.IMG.posterCard(poster);
  }

  const runtime = isEpisode
    ? (Array.isArray(cached?.episode_run_time) && cached.episode_run_time[0]) || 45
    : Number(cached?.runtime) || 120;

  return {
    runtime,
    html: card({
      href: isEpisode
        ? `#/episode/${entry.showTmdbId}/${entry.seasonNumber}/${entry.episodeNumber}`
        : `#/movie/${entry.tmdbId}`,
      image,
      title: isEpisode ? display.detailLabel : display.itemTitle,
      sub: isEpisode
        ? `${escapeHtml(display.itemTitle)}<br><time>${formatTime(entry.watchedAt)}</time>`
        : `<time>${formatDate(entry.watchedAt)} · ${formatTime(entry.watchedAt)}</time>`,
      rating,
      shape,
      hover: true,
      id: entry.id,
      quick: [{ icon: 'trash', label: 'Remove this watch', action: 'remove', danger: true }],
    }),
  };
}

async function paint() {
  const container = document.getElementById('h-list');
  const pager = document.getElementById('h-pager');
  if (!container || !pager) return;

  container.innerHTML = '<div class="loading"><span class="spinner"></span> Gathering your history…</div>';

  const items = await filtered();
  const useDays = state.grouped && state.sort === 'date';

  if (items.length === 0) {
    container.innerHTML = emptyState({
      title: 'Nothing matches',
      text: 'Try a different search, or widen the filters.',
      iconName: 'search',
    });
    pager.innerHTML = '';
    return;
  }

  let totalPages = 1;

  if (useDays) {
    const days = groupByDay(items);
    totalPages = Math.ceil(days.length / DAYS_PER_PAGE) || 1;
    state.page = Math.min(state.page, totalPages);

    const slice = days.slice((state.page - 1) * DAYS_PER_PAGE, state.page * DAYS_PER_PAGE);
    const blocks = [];

    for (const [dayKey, rows] of slice) {
      let minutes = 0;
      const cards = [];

      for (const entry of rows) {
        const built = await buildCard(entry);
        minutes += built.runtime;
        cards.push(built.html);
      }

      blocks.push(`<section class="day" data-reveal>
        <div class="day__head">
          <h2 class="day__date">
            ${dayLabel(dayKey)}<span class="day__rel">${relativeDay(`${dayKey}T12:00:00`)}</span>
          </h2>
          <div class="day__sum">
            <span>${formatRuntime(minutes)}</span>
            <span>${plural(rows.length, 'play')}</span>
          </div>
        </div>
        <div class="day__items">${cards.join('')}</div>
      </section>`);
    }

    container.className = '';
    container.innerHTML = blocks.join('');
  } else {
    totalPages = Math.ceil(items.length / ITEMS_PER_PAGE) || 1;
    state.page = Math.min(state.page, totalPages);

    const slice = items.slice((state.page - 1) * ITEMS_PER_PAGE, state.page * ITEMS_PER_PAGE);
    const cards = [];

    for (const entry of slice) cards.push((await buildCard(entry)).html);

    container.className = 'grid';
    container.innerHTML = cards.join('');
  }

  bindRemoval(container);
  enhance(container);

  if (totalPages <= 1) { pager.innerHTML = ''; return; }

  pager.innerHTML = `
    <button class="btn btn--sm" ${state.page === 1 ? 'disabled' : ''} data-page="${state.page - 1}">
      ${icon('chevLeft')} Newer
    </button>
    <span class="pager__info">Page ${state.page} of ${totalPages}</span>
    <button class="btn btn--sm" ${state.page === totalPages ? 'disabled' : ''} data-page="${state.page + 1}">
      Older ${icon('chevRight')}
    </button>`;

  pager.querySelectorAll('[data-page]').forEach(button => {
    button.addEventListener('click', () => {
      state.page = Number(button.dataset.page);
      paint();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function bindRemoval(container) {
  container.querySelectorAll('[data-card-action="remove"]').forEach(button => {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();

      const ok = await confirmModal({
        title: 'Remove this watch?',
        message: 'It disappears from your history, stats and wraps.',
        confirmLabel: 'Remove',
        danger: true,
      });

      if (!ok) return;

      await store.removeWatch(button.dataset.cardId);
      showToast('Watch removed', 'info');
      paint();
    });
  });
}

function groupByDay(items) {
  const days = {};

  for (const entry of items) {
    const key = entry.watchedAt?.slice(0, 10) || '1970-01-01';
    (days[key] = days[key] || []).push(entry);
  }

  return Object.entries(days).sort((a, b) =>
    state.direction === 'desc' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
}

function dayLabel(dayKey) {
  return new Date(`${dayKey}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}
