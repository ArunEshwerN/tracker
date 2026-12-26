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

const LANGUAGES = [
  ['', 'Any language'],
  ['en', 'English'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['hi', 'Hindi'],
  ['ta', 'Tamil'],
  ['te', 'Telugu'],
  ['ml', 'Malayalam'],
  ['kn', 'Kannada'],
  ['zh', 'Chinese'],
  ['da', 'Danish'],
  ['sv', 'Swedish'],
  ['pt', 'Portuguese'],
  ['ru', 'Russian'],
];

function createDefaultState() {
  return {
    page: 1,
    types: new Set(['movie', 'episode']),
    query: '',
    sort: 'date',
    direction: 'desc',
    grouped: true,
    filtersOpen: false,
    yearFrom: '',
    yearTo: '',
    ratingFrom: '',
    ratingTo: '',
    tmdbRatingFrom: '',
    tmdbRatingTo: '',
    votesMin: '',
    runtimeFrom: '',
    runtimeTo: '',
    language: '',
    includeGenres: new Set(),
    excludeGenres: new Set(),
  };
}

let state = createDefaultState();
let availableGenres = [];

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

      <div class="pill-picker" id="h-types" role="group" aria-label="Media types" style="padding:0">
        <button type="button" class="pill is-in" data-h-type="movie">Movies</button>
        <button type="button" class="pill" data-h-type="tv">TV shows</button>
        <button type="button" class="pill is-in" data-h-type="episode">Episodes</button>
      </div>

      <select class="select" id="h-sort" aria-label="Sort by">
        <option value="date">By watch date</option>
        <option value="rating">By your rating</option>
        <option value="tmdb_rating">By TMDB rating</option>
        <option value="title">By title</option>
        <option value="runtime">By runtime</option>
      </select>
      <select class="select" id="h-dir" aria-label="Direction">
        <option value="desc">Newest first</option>
        <option value="asc">Oldest first</option>
      </select>

      <button type="button" class="btn" id="h-toggle-filters" aria-expanded="false">
        ${icon('filter')} Filters <span class="badge" id="h-filter-count" hidden>0</span>
      </button>

      <label class="switch toolbar__spacer">
        <input type="checkbox" id="h-grouped" checked>
        <span class="switch__track"></span>
        <span>Group by day</span>
      </label>
    </div>

    <div class="discover-filters" id="h-filters-panel" hidden>
      <div class="field">
        <label class="label">Release years</label>
        <div class="field-row">
          <input class="input" id="h-year-from" type="number" placeholder="From" min="1874" max="2100">
          <input class="input" id="h-year-to" type="number" placeholder="To" min="1874" max="2100">
        </div>
      </div>

      <div class="field">
        <label class="label">Your rating</label>
        <div class="field-row">
          <input class="input" id="h-rating-from" type="number" step="0.5" min="0" max="10" placeholder="Min">
          <input class="input" id="h-rating-to" type="number" step="0.5" min="0" max="10" placeholder="Max">
        </div>
      </div>

      <div class="field">
        <label class="label">TMDB rating</label>
        <div class="field-row">
          <input class="input" id="h-tmdb-from" type="number" step="0.1" min="0" max="10" placeholder="Min">
          <input class="input" id="h-tmdb-to" type="number" step="0.1" min="0" max="10" placeholder="Max">
        </div>
      </div>

      <div class="field">
        <label class="label" for="h-votes">Minimum TMDB votes</label>
        <input class="input" id="h-votes" type="number" min="0" placeholder="e.g. 1000">
      </div>

      <div class="field">
        <label class="label">Runtime (minutes)</label>
        <div class="field-row">
          <input class="input" id="h-runtime-from" type="number" min="0" placeholder="Min">
          <input class="input" id="h-runtime-to" type="number" min="0" placeholder="Max">
        </div>
      </div>

      <div class="field">
        <label class="label" for="h-language">Original language</label>
        <select class="select" id="h-language">
          ${LANGUAGES.map(([code, label]) => `<option value="${code}">${label}</option>`).join('')}
        </select>
      </div>

      <div class="field discover-filters__wide">
        <label class="label">
          Genres
          <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">
            — click once to include, twice to exclude
          </span>
        </label>
        <div class="pill-picker" id="h-genres"></div>
      </div>

      <div class="field discover-filters__wide">
        <div class="btn-row">
          <button type="button" class="btn" id="h-reset-filters">${icon('refresh')} Reset filters</button>
        </div>
      </div>
    </div>

    <div class="filter-summary" id="h-summary"></div>
    <div id="h-list"></div>
    <div id="h-pager" class="pager"></div>
  </div>`;
}

export async function init() {
  state = createDefaultState();

  syncDirectionLabels();
  syncFilterCount();
  await loadAvailableGenres();
  renderGenrePills();
  paint();

  document.getElementById('h-search')?.addEventListener('input', event => {
    state.query = event.target.value.trim().toLowerCase();
    state.page = 1;
    paint();
  });

  document.getElementById('h-types')?.addEventListener('click', event => {
    const button = event.target.closest('[data-h-type]');
    if (!button) return;

    const kind = button.dataset.hType;
    if (state.types.has(kind)) state.types.delete(kind);
    else state.types.add(kind);

    button.classList.toggle('is-in', state.types.has(kind));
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

  document.getElementById('h-toggle-filters')?.addEventListener('click', () => {
    state.filtersOpen = !state.filtersOpen;
    const panel = document.getElementById('h-filters-panel');
    const toggle = document.getElementById('h-toggle-filters');
    if (panel) panel.hidden = !state.filtersOpen;
    if (toggle) toggle.setAttribute('aria-expanded', String(state.filtersOpen));
  });

  const bindField = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      state[key] = el.value.trim();
      state.page = 1;
      syncFilterCount();
      paint();
    });
  };

  bindField('h-year-from', 'yearFrom');
  bindField('h-year-to', 'yearTo');
  bindField('h-rating-from', 'ratingFrom');
  bindField('h-rating-to', 'ratingTo');
  bindField('h-tmdb-from', 'tmdbRatingFrom');
  bindField('h-tmdb-to', 'tmdbRatingTo');
  bindField('h-votes', 'votesMin');
  bindField('h-runtime-from', 'runtimeFrom');
  bindField('h-runtime-to', 'runtimeTo');
  bindField('h-language', 'language');

  document.getElementById('h-genres')?.addEventListener('click', event => {
    const pill = event.target.closest('[data-genre]');
    if (!pill) return;

    const genre = pill.dataset.genre;
    if (state.includeGenres.has(genre)) {
      state.includeGenres.delete(genre);
      state.excludeGenres.add(genre);
    } else if (state.excludeGenres.has(genre)) {
      state.excludeGenres.delete(genre);
    } else {
      state.includeGenres.add(genre);
    }

    renderGenrePills();
    state.page = 1;
    syncFilterCount();
    paint();
  });

  document.getElementById('h-reset-filters')?.addEventListener('click', () => {
    const keepOpen = state.filtersOpen;
    const keepGrouped = state.grouped;
    state = createDefaultState();
    state.filtersOpen = keepOpen;
    state.grouped = keepGrouped;

    syncInputs();
    syncDirectionLabels();
    syncFilterCount();
    renderGenrePills();
    paint();
  });
}

function syncInputs() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('h-search', state.query);
  setVal('h-sort', state.sort);
  setVal('h-dir', state.direction);
  setVal('h-year-from', state.yearFrom);
  setVal('h-year-to', state.yearTo);
  setVal('h-rating-from', state.ratingFrom);
  setVal('h-rating-to', state.ratingTo);
  setVal('h-tmdb-from', state.tmdbRatingFrom);
  setVal('h-tmdb-to', state.tmdbRatingTo);
  setVal('h-votes', state.votesMin);
  setVal('h-runtime-from', state.runtimeFrom);
  setVal('h-runtime-to', state.runtimeTo);
  setVal('h-language', state.language);

  document.querySelectorAll('#h-types [data-h-type]').forEach(btn => {
    btn.classList.toggle('is-in', state.types.has(btn.dataset.hType));
  });
}

function syncFilterCount() {
  const count =
    (state.yearFrom ? 1 : 0) +
    (state.yearTo ? 1 : 0) +
    (state.ratingFrom ? 1 : 0) +
    (state.ratingTo ? 1 : 0) +
    (state.tmdbRatingFrom ? 1 : 0) +
    (state.tmdbRatingTo ? 1 : 0) +
    (state.votesMin ? 1 : 0) +
    (state.runtimeFrom ? 1 : 0) +
    (state.runtimeTo ? 1 : 0) +
    (state.language ? 1 : 0) +
    state.includeGenres.size +
    state.excludeGenres.size;

  const badge = document.getElementById('h-filter-count');
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

async function loadAvailableGenres() {
  const history = await store.getHistory();
  const seenKeys = new Set();
  const genres = new Set();

  for (const entry of history) {
    const isEpisode = entry.mediaType === 'episode';
    const id = isEpisode ? entry.showTmdbId : entry.tmdbId;
    const type = isEpisode ? 'tv' : 'movie';
    const key = `${type}:${id}`;
    if (!id || seenKeys.has(key)) continue;
    seenKeys.add(key);

    const cached = await store.getCached(id, type);
    if (Array.isArray(cached?.genres)) {
      for (const g of cached.genres) {
        if (g?.name) genres.add(g.name);
      }
    }
  }

  availableGenres = [...genres].sort((a, b) => a.localeCompare(b));
}

function renderGenrePills() {
  const host = document.getElementById('h-genres');
  if (!host) return;

  if (availableGenres.length === 0) {
    host.innerHTML = '<span class="muted">No cached genres found in your history yet.</span>';
    return;
  }

  host.innerHTML = availableGenres.map(name => {
    const cls = state.includeGenres.has(name)
      ? 'pill is-in'
      : state.excludeGenres.has(name)
        ? 'pill is-out'
        : 'pill';
    return `<button type="button" class="${cls}" data-genre="${escapeHtml(name)}">${escapeHtml(name)}</button>`;
  }).join('');
}

function syncDirectionLabels() {
  const select = document.getElementById('h-dir');
  if (!select) return;

  const [descending, ascending] = select.options;
  if (state.sort === 'rating' || state.sort === 'tmdb_rating') {
    descending.textContent = 'Highest rated';
    ascending.textContent = 'Lowest rated';
  } else if (state.sort === 'title') {
    descending.textContent = 'Z to A';
    ascending.textContent = 'A to Z';
  } else if (state.sort === 'runtime') {
    descending.textContent = 'Longest first';
    ascending.textContent = 'Shortest first';
  } else {
    descending.textContent = 'Newest first';
    ascending.textContent = 'Oldest first';
  }
}

async function filtered() {
  if (state.types.size === 0) return [];

  const history = await store.getHistory();
  const candidates = [];

  if (state.types.has('movie')) {
    for (const entry of history) {
      if (entry.mediaType === 'movie') {
        candidates.push({ ...entry, _kind: 'movie' });
      }
    }
  }

  if (state.types.has('episode')) {
    for (const entry of history) {
      if (entry.mediaType === 'episode') {
        candidates.push({ ...entry, _kind: 'episode' });
      }
    }
  }

  if (state.types.has('tv')) {
    const showsMap = new Map();
    for (const entry of history) {
      if (entry.mediaType !== 'episode' || !entry.showTmdbId) continue;
      const existing = showsMap.get(entry.showTmdbId);
      if (!existing) {
        showsMap.set(entry.showTmdbId, {
          ...entry,
          _kind: 'tv',
          _playCount: 1,
        });
      } else {
        existing._playCount += 1;
        if (new Date(entry.watchedAt) > new Date(existing.watchedAt)) {
          const count = existing._playCount;
          Object.assign(existing, entry, { _kind: 'tv', _playCount: count });
        }
      }
    }
    candidates.push(...showsMap.values());
  }

  const cacheMemo = new Map();
  const getMeta = async (id, type) => {
    const key = `${type}:${id}`;
    if (!cacheMemo.has(key)) cacheMemo.set(key, await store.getCached(id, type));
    return cacheMemo.get(key);
  };

  const results = [];
  const yFrom = state.yearFrom ? Number(state.yearFrom) : null;
  const yTo = state.yearTo ? Number(state.yearTo) : null;
  const rFrom = state.ratingFrom !== '' ? Number(state.ratingFrom) : null;
  const rTo = state.ratingTo !== '' ? Number(state.ratingTo) : null;
  const tFrom = state.tmdbRatingFrom !== '' ? Number(state.tmdbRatingFrom) : null;
  const tTo = state.tmdbRatingTo !== '' ? Number(state.tmdbRatingTo) : null;
  const vMin = state.votesMin !== '' ? Number(state.votesMin) : null;
  const rtFrom = state.runtimeFrom !== '' ? Number(state.runtimeFrom) : null;
  const rtTo = state.runtimeTo !== '' ? Number(state.runtimeTo) : null;

  for (const entry of candidates) {
    if (state.query) {
      const hay = `${entry.title || ''} ${entry.showTitle || ''}`.toLowerCase();
      if (!hay.includes(state.query)) continue;
    }

    const isShowOrEp = entry._kind === 'episode' || entry._kind === 'tv';
    const metaId = isShowOrEp ? entry.showTmdbId : entry.tmdbId;
    const metaType = isShowOrEp ? 'tv' : 'movie';
    const cached = await getMeta(metaId, metaType);

    const releaseYear = Number((cached?.release_date || cached?.first_air_date || '').slice(0, 4)) || null;
    if (yFrom !== null && (!releaseYear || releaseYear < yFrom)) continue;
    if (yTo !== null && (!releaseYear || releaseYear > yTo)) continue;

    if (state.language && cached?.original_language !== state.language) continue;

    const tmdbScore = Number(cached?.vote_average) || 0;
    if (tFrom !== null && tmdbScore < tFrom) continue;
    if (tTo !== null && tmdbScore > tTo) continue;

    const votes = Number(cached?.vote_count) || 0;
    if (vMin !== null && votes < vMin) continue;

    const runtime = entry._kind === 'episode'
      ? (Array.isArray(cached?.episode_run_time) && cached.episode_run_time[0]) || 45
      : entry._kind === 'tv'
        ? (Array.isArray(cached?.episode_run_time) && cached.episode_run_time[0]) || 45
        : Number(cached?.runtime) || 120;

    if (rtFrom !== null && runtime < rtFrom) continue;
    if (rtTo !== null && runtime > rtTo) continue;

    const genreNames = new Set((cached?.genres || []).map(g => g?.name).filter(Boolean));
    if (state.includeGenres.size > 0) {
      let ok = true;
      for (const g of state.includeGenres) {
        if (!genreNames.has(g)) { ok = false; break; }
      }
      if (!ok) continue;
    }
    if (state.excludeGenres.size > 0) {
      let excluded = false;
      for (const g of state.excludeGenres) {
        if (genreNames.has(g)) { excluded = true; break; }
      }
      if (excluded) continue;
    }

    const userRating = await store.getRating(
      metaId,
      metaType,
      entry._kind === 'episode' ? entry.seasonNumber : null,
      entry._kind === 'episode' ? entry.episodeNumber : null
    );

    if (rFrom !== null && (userRating || 0) < rFrom) continue;
    if (rTo !== null && (userRating || 0) > rTo) continue;

    results.push({
      ...entry,
      _cached: cached,
      _rating: userRating || 0,
      _tmdbRating: tmdbScore,
      _runtime: runtime,
      _sortTitle: (entry._kind === 'tv' ? (cached?.name || entry.showTitle) : (entry.title || entry.showTitle || '')).toLowerCase(),
    });
  }

  const dir = state.direction === 'desc' ? -1 : 1;
  results.sort((a, b) => {
    if (state.sort === 'rating') {
      return (a._rating - b._rating) * dir || new Date(b.watchedAt) - new Date(a.watchedAt);
    }
    if (state.sort === 'tmdb_rating') {
      return (a._tmdbRating - b._tmdbRating) * dir || new Date(b.watchedAt) - new Date(a.watchedAt);
    }
    if (state.sort === 'title') {
      return a._sortTitle.localeCompare(b._sortTitle) * (state.direction === 'desc' ? -1 : 1);
    }
    if (state.sort === 'runtime') {
      return (a._runtime - b._runtime) * dir || new Date(b.watchedAt) - new Date(a.watchedAt);
    }
    return (new Date(a.watchedAt) - new Date(b.watchedAt)) * dir;
  });

  return results;
}

async function buildCard(entry) {
  const cached = entry._cached ?? await store.getCached(
    entry._kind === 'movie' ? entry.tmdbId : entry.showTmdbId,
    entry._kind === 'movie' ? 'movie' : 'tv'
  );

  if (entry._kind === 'tv') {
    const poster = cached?.poster_path || entry.posterPath;
    const image = poster ? tmdb.IMG.posterCard(poster) : null;
    const title = cached?.name || entry.showTitle || 'Untitled show';

    return {
      runtime: entry._runtime || 45,
      html: card({
        href: `#/show/${entry.showTmdbId}`,
        image,
        title,
        sub: `${plural(entry._playCount || 1, 'play')} · <time>${formatDate(entry.watchedAt)}</time>`,
        badge: 'TV',
        rating: entry._rating || null,
        shape: 'portrait',
        hover: true,
      }),
    };
  }

  const isEpisode = entry._kind === 'episode';
  const display = await store.getHistoryEntryDisplay(entry, cached);
  const rating = entry._rating ?? await store.getRating(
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

  const runtime = entry._runtime || (isEpisode
    ? (Array.isArray(cached?.episode_run_time) && cached.episode_run_time[0]) || 45
    : Number(cached?.runtime) || 120);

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
  const summary = document.getElementById('h-summary');
  if (!container || !pager) return;

  container.innerHTML = '<div class="loading"><span class="spinner"></span> Gathering your history…</div>';

  const items = await filtered();
  if (summary) {
    summary.textContent = state.types.size === 0
      ? 'No media types selected.'
      : `${plural(items.length, 'matching entry', 'matching entries')}`;
  }
  const useDays = state.grouped && state.sort === 'date';

  if (items.length === 0) {
    container.innerHTML = emptyState({
      title: state.types.size === 0 ? 'No media types selected' : 'Nothing matches',
      text: state.types.size === 0
        ? 'Pick Movies, TV shows, or Episodes above.'
        : 'Try a different search, or widen the filters.',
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
