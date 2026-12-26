/* Diary — a chronological journal, with poster-grid and calendar views.
   View, filters and page live in module state so returning from a detail page
   lands exactly where you left. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatTime, escapeHtml, relativeDay, plural,
} from '../core/utils.js';
import { card, emptyState } from '../ui/card.js';
import { languageOptions } from '../core/catalog.js';
import { localDay, isUndated, spacedCode } from '../core/progress.js';
import { showToast } from '../ui/toast.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { openMenu } from '../ui/primitives/menu.js';
import { openLog, openRate, openListPicker } from '../ui/actions/media.js';
import { icon } from '../ui/icons.js';
import { enhance } from '../ui/motion.js';

const DAYS_PER_PAGE = 12;
const ROWS_PER_PAGE = 50;
const ITEMS_PER_PAGE = 60;
const UNDATED = 'undated';

const VIEWS = [['diary', 'Diary'], ['grid', 'Grid'], ['calendar', 'Calendar']];

// One list carries both the field and its direction.
const SORT_CHOICES = [
  ['date:desc', 'Recently watched'],
  ['date:asc', 'Earliest watched'],
  ['rating:desc', 'Highest rated by you'],
  ['rating:asc', 'Lowest rated by you'],
  ['tmdb_rating:desc', 'Highest TMDB rating'],
  ['title:asc', 'Title: A–Z'],
  ['title:desc', 'Title: Z–A'],
  ['runtime:desc', 'Longest first'],
  ['runtime:asc', 'Shortest first'],
];

function createDefaultState() {
  return {
    view: 'diary',
    page: 1,
    types: new Set(['movie', 'episode']),
    query: '',
    sort: 'date',
    direction: 'desc',
    grouped: true,
    filtersOpen: false,
    calMonth: '',
    calDay: '',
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
let visible = [];
let plays = new Map();
let token = 0;

async function allWatches() {
  const [dated, undated] = await Promise.all([store.getHistory(), store.getUndatedHistory()]);
  return [...dated, ...undated];
}

export async function render() {
  return `<div class="page diary">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Diary</h1>
        <p class="page-sub" id="h-totals">Everything you have watched.</p>
      </div>
      <div class="tabs" id="h-views" role="group" aria-label="Diary view">
        ${VIEWS.map(([value, label]) =>
          `<button type="button" class="tab" data-view="${value}">${label}</button>`).join('')}
      </div>
    </div>

    <div class="toolbar">
      <input type="search" class="input toolbar__grow" id="h-search"
             placeholder="Search titles…" aria-label="Search diary">

      <div class="pill-picker lib-pills" id="h-types" role="group" aria-label="Media types">
        <button type="button" class="pill" data-h-type="movie">Movies</button>
        <button type="button" class="pill" data-h-type="tv">TV shows</button>
        <button type="button" class="pill" data-h-type="episode">Episodes</button>
      </div>

      <select class="select" id="h-sort" aria-label="Sort by">
        ${SORT_CHOICES.map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
      </select>

      <button type="button" class="btn" id="h-toggle-filters" aria-expanded="false" aria-controls="h-filters-panel">
        ${icon('filter')} Filters <span class="badge" id="h-filter-count" hidden>0</span>
      </button>

      <span id="h-jump"></span>

      <label class="switch toolbar__spacer" id="h-grouped-wrap">
        <input type="checkbox" id="h-grouped">
        <span class="switch__track"></span>
        <span>Group by day</span>
      </label>
    </div>

    <div class="discover-filters" id="h-filters-panel" hidden>
      <div class="field">
        <span class="label">Release years</span>
        <div class="field-row">
          <input class="input" id="h-year-from" type="number" placeholder="From" aria-label="Release year from" min="1874" max="2100">
          <input class="input" id="h-year-to" type="number" placeholder="To" aria-label="Release year to" min="1874" max="2100">
        </div>
      </div>

      <div class="field">
        <span class="label">Your rating</span>
        <div class="field-row">
          <input class="input" id="h-rating-from" type="number" step="0.5" min="0" max="10" placeholder="Min" aria-label="Your minimum rating">
          <input class="input" id="h-rating-to" type="number" step="0.5" min="0" max="10" placeholder="Max" aria-label="Your maximum rating">
        </div>
      </div>

      <div class="field">
        <span class="label">TMDB rating</span>
        <div class="field-row">
          <input class="input" id="h-tmdb-from" type="number" step="0.1" min="0" max="10" placeholder="Min" aria-label="Minimum TMDB rating">
          <input class="input" id="h-tmdb-to" type="number" step="0.1" min="0" max="10" placeholder="Max" aria-label="Maximum TMDB rating">
        </div>
      </div>

      <div class="field">
        <label class="label" for="h-votes">Minimum TMDB votes</label>
        <input class="input" id="h-votes" type="number" min="0" placeholder="e.g. 1000">
      </div>

      <div class="field">
        <span class="label">Runtime (minutes)</span>
        <div class="field-row">
          <input class="input" id="h-runtime-from" type="number" min="0" placeholder="Min" aria-label="Minimum runtime">
          <input class="input" id="h-runtime-to" type="number" min="0" placeholder="Max" aria-label="Maximum runtime">
        </div>
      </div>

      <div class="field">
        <label class="label" for="h-language">Original language</label>
        <select class="select" id="h-language">${languageOptions()}</select>
      </div>

      <div class="field discover-filters__wide">
        <span class="label">Genres <span class="muted diary-hint">— click once to include, twice to exclude</span></span>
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
  visible = [];
  syncInputs();
  syncFilterCount();
  await loadAvailableGenres();
  renderGenrePills();

  const repaint = () => { state.page = 1; paint(); };

  document.getElementById('h-views')?.addEventListener('click', event => {
    const button = event.target.closest('[data-view]');
    if (!button || button.dataset.view === state.view) return;
    state.view = button.dataset.view;
    syncInputs();
    repaint();
  });

  document.getElementById('h-search')?.addEventListener('input', event => {
    state.query = event.target.value.trim().toLowerCase();
    repaint();
  });

  document.getElementById('h-types')?.addEventListener('click', event => {
    const button = event.target.closest('[data-h-type]');
    if (!button) return;

    const kind = button.dataset.hType;
    if (state.types.has(kind)) state.types.delete(kind);
    else state.types.add(kind);

    syncInputs();
    repaint();
  });

  document.getElementById('h-sort')?.addEventListener('change', event => {
    [state.sort, state.direction] = event.target.value.split(':');
    repaint();
  });

  document.getElementById('h-grouped')?.addEventListener('change', event => {
    state.grouped = event.target.checked;
    repaint();
  });

  document.getElementById('h-toggle-filters')?.addEventListener('click', () => {
    state.filtersOpen = !state.filtersOpen;
    syncInputs();
  });

  document.getElementById('h-jump')?.addEventListener('change', event => jumpTo(event.target.value));

  const bindField = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      state[key] = el.value.trim();
      syncFilterCount();
      repaint();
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
    syncFilterCount();
    repaint();
  });

  document.getElementById('h-reset-filters')?.addEventListener('click', () => {
    const { view, grouped, filtersOpen } = state;
    state = { ...createDefaultState(), view, grouped, filtersOpen };

    syncInputs();
    syncFilterCount();
    renderGenrePills();
    paint();
  });

  document.getElementById('h-list')?.addEventListener('click', onListClick);

  document.getElementById('h-pager')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-page]');
    if (!button) return;
    state.page = Number(button.dataset.page);
    await paint();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // Awaited so the router can restore the scroll position afterwards.
  await paint();
}

function syncInputs() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('h-search', state.query);
  setVal('h-sort', `${state.sort}:${state.direction}`);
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

  document.querySelectorAll('#h-types [data-h-type]').forEach(button => {
    const on = state.types.has(button.dataset.hType);
    button.classList.toggle('is-in', on);
    button.setAttribute('aria-pressed', String(on));
  });

  document.querySelectorAll('#h-views [data-view]').forEach(button => {
    const on = button.dataset.view === state.view;
    button.classList.toggle('is-active', on);
    button.setAttribute('aria-pressed', String(on));
  });

  const panel = document.getElementById('h-filters-panel');
  if (panel) panel.hidden = !state.filtersOpen;
  document.getElementById('h-toggle-filters')?.setAttribute('aria-expanded', String(state.filtersOpen));

  const grouped = document.getElementById('h-grouped');
  if (grouped) grouped.checked = state.grouped;
  const wrap = document.getElementById('h-grouped-wrap');
  if (wrap) wrap.hidden = state.view !== 'grid';
}

function syncFilterCount() {
  const count = [
    state.yearFrom, state.yearTo, state.ratingFrom, state.ratingTo, state.tmdbRatingFrom,
    state.tmdbRatingTo, state.votesMin, state.runtimeFrom, state.runtimeTo, state.language,
  ].filter(Boolean).length + state.includeGenres.size + state.excludeGenres.size;

  const badge = document.getElementById('h-filter-count');
  if (!badge) return;
  badge.textContent = String(count);
  badge.hidden = count === 0;
}

async function loadAvailableGenres() {
  const history = await allWatches();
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
    for (const genre of cached?.genres || []) {
      if (genre?.name) genres.add(genre.name);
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
      : state.excludeGenres.has(name) ? 'pill is-out' : 'pill';
    return `<button type="button" class="${cls}" data-genre="${escapeHtml(name)}">${escapeHtml(name)}</button>`;
  }).join('');
}

/* ==================== data ==================== */

const playKey = entry => (entry.mediaType === 'episode'
  ? `e:${entry.showTmdbId}:${entry.seasonNumber}:${entry.episodeNumber}`
  : `m:${entry.tmdbId}`);

const timeOf = entry => (isUndated(entry.watchedAt) ? 0 : new Date(entry.watchedAt).getTime());

/** Watch id → which play of that title it was (1 = first). */
function countPlays(history) {
  const seen = new Map();
  const result = new Map();

  for (const entry of [...history].sort((a, b) => timeOf(a) - timeOf(b))) {
    const key = playKey(entry);
    const count = (seen.get(key) || 0) + 1;
    seen.set(key, count);
    result.set(entry.id, count);
  }

  return result;
}

async function filtered() {
  const history = await allWatches();
  plays = countPlays(history);
  if (state.types.size === 0) return [];

  const candidates = [];

  for (const kind of ['movie', 'episode']) {
    if (!state.types.has(kind)) continue;
    for (const entry of history) {
      if (entry.mediaType === kind) candidates.push({ ...entry, _kind: kind });
    }
  }

  if (state.types.has('tv')) {
    const shows = new Map();
    for (const entry of history) {
      if (entry.mediaType !== 'episode' || !entry.showTmdbId) continue;
      const existing = shows.get(entry.showTmdbId);
      if (!existing) {
        shows.set(entry.showTmdbId, { ...entry, _kind: 'tv', _playCount: 1 });
      } else {
        const count = existing._playCount + 1;
        if (timeOf(entry) > timeOf(existing)) Object.assign(existing, entry, { _kind: 'tv' });
        existing._playCount = count;
      }
    }
    candidates.push(...shows.values());
  }

  const cacheMemo = new Map();
  const getMeta = async (id, type) => {
    const key = `${type}:${id}`;
    if (!cacheMemo.has(key)) cacheMemo.set(key, await store.getCached(id, type));
    return cacheMemo.get(key);
  };

  const ratings = await store.getRatings();
  const results = [];
  const number = value => (value !== '' ? Number(value) : null);
  const yFrom = number(state.yearFrom);
  const yTo = number(state.yearTo);
  const rFrom = number(state.ratingFrom);
  const rTo = number(state.ratingTo);
  const tFrom = number(state.tmdbRatingFrom);
  const tTo = number(state.tmdbRatingTo);
  const vMin = number(state.votesMin);
  const rtFrom = number(state.runtimeFrom);
  const rtTo = number(state.runtimeTo);

  for (const entry of candidates) {
    if (state.query) {
      const hay = `${entry.title || ''} ${entry.showTitle || ''}`.toLowerCase();
      if (!hay.includes(state.query)) continue;
    }

    const isShow = entry._kind !== 'movie';
    const metaId = isShow ? entry.showTmdbId : entry.tmdbId;
    const cached = await getMeta(metaId, isShow ? 'tv' : 'movie');

    const releaseYear = Number((cached?.release_date || cached?.first_air_date || '').slice(0, 4)) || null;
    if (yFrom !== null && (!releaseYear || releaseYear < yFrom)) continue;
    if (yTo !== null && (!releaseYear || releaseYear > yTo)) continue;

    if (state.language && cached?.original_language !== state.language) continue;

    const tmdbScore = Number(cached?.vote_average) || 0;
    if (tFrom !== null && tmdbScore < tFrom) continue;
    if (tTo !== null && tmdbScore > tTo) continue;

    if (vMin !== null && (Number(cached?.vote_count) || 0) < vMin) continue;

    const knownRuntime = isShow ? cached?.episode_run_time?.[0] : Number(cached?.runtime);
    const runtime = knownRuntime || (isShow ? 45 : 120);
    if (rtFrom !== null && runtime < rtFrom) continue;
    if (rtTo !== null && runtime > rtTo) continue;

    const genres = new Set((cached?.genres || []).map(genre => genre?.name).filter(Boolean));
    if ([...state.includeGenres].some(genre => !genres.has(genre))) continue;
    if ([...state.excludeGenres].some(genre => genres.has(genre))) continue;

    const ratingKey = entry._kind === 'movie' ? `movie_${metaId}`
      : entry._kind === 'tv' ? `tv_${metaId}`
        : `tv_${metaId}_s${entry.seasonNumber}_e${entry.episodeNumber}`;
    const rating = ratings[ratingKey]?.rating || 0;

    if (rFrom !== null && rating < rFrom) continue;
    if (rTo !== null && rating > rTo) continue;

    results.push({
      ...entry,
      _cached: cached,
      _rating: rating,
      _tmdbRating: tmdbScore,
      _runtime: runtime,
      _estimated: !knownRuntime,
      _day: isUndated(entry.watchedAt) ? UNDATED : localDay(entry.watchedAt),
      _sortTitle: (entry._kind === 'tv'
        ? (cached?.name || entry.showTitle || '')
        : (entry.title || entry.showTitle || '')).toLowerCase(),
    });
  }

  const dir = state.direction === 'desc' ? -1 : 1;
  const newest = (a, b) => timeOf(b) - timeOf(a);

  results.sort((a, b) => {
    if (state.sort === 'rating') return (a._rating - b._rating) * dir || newest(a, b);
    if (state.sort === 'tmdb_rating') return (a._tmdbRating - b._tmdbRating) * dir || newest(a, b);
    if (state.sort === 'title') return a._sortTitle.localeCompare(b._sortTitle) * dir;
    if (state.sort === 'runtime') return (a._runtime - b._runtime) * dir || newest(a, b);
    // Undated plays stay at the end in either direction.
    return (a._day === UNDATED) - (b._day === UNDATED) || (timeOf(a) - timeOf(b)) * dir;
  });

  return results;
}

/* ==================== shared pieces ==================== */

const hrefOf = entry => (entry._kind === 'tv' ? `#/show/${entry.showTmdbId}`
  : entry._kind === 'episode'
    ? `#/episode/${entry.showTmdbId}/${entry.seasonNumber}/${entry.episodeNumber}`
    : `#/movie/${entry.tmdbId}`);

const titleOf = entry => (entry._kind === 'movie'
  ? entry._cached?.title || entry.title || 'Untitled'
  : entry._cached?.name || entry.showTitle || 'Unknown show');

const monthLabel = key => new Date(`${key}-01T12:00:00`)
  .toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

const monthOf = entry => (entry._day === UNDATED ? UNDATED : entry._day.slice(0, 7));

function dayLabel(dayKey) {
  if (dayKey === UNDATED) return 'Undated';
  return new Date(`${dayKey}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

/** Unique titles are counted apart from plays. */
function totals(entries) {
  const films = new Set();
  const shows = new Set();
  let episodes = 0;
  let rewatches = 0;

  for (const entry of entries) {
    if (entry._kind === 'movie') films.add(entry.tmdbId);
    else {
      shows.add(entry.showTmdbId);
      episodes += entry._kind === 'tv' ? 0 : 1;
    }
    if (entry._kind !== 'tv' && plays.get(entry.id) > 1) rewatches += 1;
  }

  return [
    films.size && plural(films.size, 'film'),
    shows.size && plural(shows.size, 'show'),
    episodes && plural(episodes, 'episode play'),
    rewatches && plural(rewatches, 'rewatch', 'rewatches'),
  ].filter(Boolean).join(' · ');
}

const moreButton = entry => (entry._kind === 'tv' ? ''
  : `<button type="button" class="icon-btn diary-row__more" data-watch="${escapeHtml(String(entry.id))}"
             aria-label="Actions for ${escapeHtml(titleOf(entry))}" aria-haspopup="menu">${icon('more')}</button>`);

function row(entry, showDate) {
  const cached = entry._cached;
  const isMovie = entry._kind === 'movie';
  const still = entry._kind === 'episode' && entry.stillPath;
  const poster = cached?.poster_path || entry.posterPath;
  const image = still ? tmdb.IMG.stillCard(entry.stillPath) : poster ? tmdb.IMG.posterThumb(poster) : '';
  const title = titleOf(entry);

  const sub = isMovie
    ? [
      (cached?.release_date || '').slice(0, 4),
      cached?.runtime ? formatRuntime(cached.runtime) : '',
    ].filter(Boolean).join(' · ')
    : entry._kind === 'tv'
      ? plural(entry._playCount || 1, 'episode play')
      : [spacedCode(entry.seasonNumber, entry.episodeNumber), entry.title].filter(Boolean).join(' · ');

  const count = plays.get(entry.id);
  const dated = entry._day !== UNDATED;
  const date = dated ? new Date(`${entry._day}T12:00:00`) : null;

  return `<li class="diary-row ${showDate ? 'diary-row--first' : ''}">
    <div class="diary-row__date">
      ${showDate && dated ? `<b>${date.getDate()}</b><span>${date.toLocaleDateString('en-US', { weekday: 'short' })}</span>` : ''}
    </div>
    <a class="diary-row__link" href="${hrefOf(entry)}">
      <span class="diary-row__art ${still ? 'diary-row__art--still' : ''}">
        ${image ? `<img src="${image}" alt="" loading="lazy">` : `<span class="noart">${escapeHtml(title.slice(0, 2))}</span>`}
      </span>
      <span class="diary-row__main">
        <span class="diary-row__title">${escapeHtml(title)}</span>
        <span class="diary-row__sub">${escapeHtml(sub)}</span>
        <span class="diary-row__meta">
          ${entry._rating ? `<span class="diary-row__mine" title="Your rating">★ ${entry._rating}<span class="sr-only"> your rating</span></span>` : ''}
          ${entry._tmdbRating && entry._kind !== 'episode' ? `<span class="diary-row__tmdb">TMDB ${entry._tmdbRating.toFixed(1)}</span>` : ''}
          ${dated ? `<time>${formatTime(entry.watchedAt)}</time>` : ''}
          ${entry._kind !== 'tv' && count > 1 ? `<span class="badge badge--gold">Rewatch · play ${count}</span>` : ''}
        </span>
      </span>
    </a>
    ${moreButton(entry)}
  </li>`;
}

/* ==================== diary view ==================== */

/** Pages never split a day. */
function dayPages(items, fits) {
  const pages = [];
  let page = [];

  for (const [day, rows] of groupByDay(items)) {
    if (page.length && !fits(page, rows)) { pages.push(page); page = []; }
    page.push([day, rows]);
  }
  if (page.length) pages.push(page);

  return pages;
}

function groupByDay(items) {
  const days = new Map();
  for (const entry of items) {
    if (!days.has(entry._day)) days.set(entry._day, []);
    days.get(entry._day).push(entry);
  }
  return [...days];
}

function chunk(items, size) {
  const pages = [];
  for (let at = 0; at < items.length; at += size) pages.push(items.slice(at, at + size));
  return pages;
}

function pagesFor(items) {
  if (state.sort === 'date' && state.view === 'diary') {
    return dayPages(items, (page, rows) =>
      page.reduce((sum, [, list]) => sum + list.length, 0) + rows.length <= ROWS_PER_PAGE);
  }
  if (state.sort === 'date' && state.grouped && state.view === 'grid') {
    return dayPages(items, page => page.length < DAYS_PER_PAGE);
  }
  return chunk(items, state.view === 'diary' ? ROWS_PER_PAGE : ITEMS_PER_PAGE);
}

const entriesOf = page => (Array.isArray(page[0]) ? page.flatMap(([, rows]) => rows) : page);

function diaryHtml(page) {
  if (state.sort !== 'date') {
    return `<ul class="diary-list">${page.map(entry => row(entry, true)).join('')}</ul>`;
  }

  const months = new Map();
  for (const [day, rows] of page) {
    const month = day === UNDATED ? UNDATED : day.slice(0, 7);
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(rows);
  }

  return [...months].map(([month, days]) => `
    <section class="diary-month" id="m-${month}">
      <div class="diary-month__head">
        <h2>${month === UNDATED ? 'Undated' : monthLabel(month)}</h2>
        <span>${totals(visible.filter(entry => monthOf(entry) === month))}</span>
      </div>
      <ul class="diary-list">
        ${days.map(rows => rows.map((entry, index) => row(entry, index === 0)).join('')).join('')}
      </ul>
    </section>`).join('');
}

/* ==================== grid view ==================== */

async function buildCard(entry) {
  const cached = entry._cached;
  const dated = entry._day !== UNDATED;
  const when = dated ? formatDate(entry.watchedAt) : 'Undated';
  const quick = entry._kind === 'tv' ? [] : [{ icon: 'more', label: 'Watch actions', action: 'more' }];

  if (entry._kind === 'tv') {
    const poster = cached?.poster_path || entry.posterPath;
    return card({
      href: hrefOf(entry),
      image: poster ? tmdb.IMG.posterCard(poster) : null,
      title: titleOf(entry),
      sub: `${plural(entry._playCount || 1, 'play')} · <time>${when}</time>`,
      badge: 'TV',
      rating: entry._rating || null,
      reveal: false,
    });
  }

  const isEpisode = entry._kind === 'episode';
  const display = await store.getHistoryEntryDisplay(entry, cached);
  const poster = cached?.poster_path || entry.posterPath;
  const still = isEpisode && entry.stillPath;
  const image = still ? tmdb.IMG.stillCard(entry.stillPath) : poster ? tmdb.IMG.posterCard(poster) : null;
  const time = dated ? formatTime(entry.watchedAt) : 'Undated';

  return card({
    href: hrefOf(entry),
    image,
    title: isEpisode ? display.detailLabel : display.itemTitle,
    sub: isEpisode
      ? `${escapeHtml(display.itemTitle)}<br><time>${time}</time>`
      : `<time>${dated ? `${when} · ${time}` : when}</time>`,
    badge: plays.get(entry.id) > 1 ? 'Rewatch' : '',
    rating: entry._rating || null,
    shape: still ? 'landscape' : 'portrait',
    id: escapeHtml(String(entry.id)),
    quick,
    reveal: false,
  });
}

async function gridHtml(page) {
  if (!Array.isArray(page[0])) {
    return `<div class="grid lib-grid">${(await Promise.all(page.map(buildCard))).join('')}</div>`;
  }

  const blocks = [];
  for (const [day, rows] of page) {
    const cards = await Promise.all(rows.map(buildCard));
    const minutes = rows.reduce((sum, entry) => sum + entry._runtime, 0);
    const estimated = rows.some(entry => entry._estimated);

    blocks.push(`<section class="day" data-day="${day}">
      <div class="day__head">
        <h2 class="day__date">
          ${dayLabel(day)}${day === UNDATED ? '' : `<span class="day__rel">${relativeDay(`${day}T12:00:00`)}</span>`}
        </h2>
        <div class="day__sum">
          <span>${estimated ? '~' : ''}${formatRuntime(minutes)}</span>
          <span>${plural(rows.length, 'play')}</span>
        </div>
      </div>
      <div class="day__items">${cards.join('')}</div>
    </section>`);
  }
  return blocks.join('');
}

/* ==================== calendar view ==================== */

const shiftMonth = (key, by) => {
  const [year, month] = key.split('-').map(Number);
  return localDay(new Date(year, month - 1 + by, 1, 12)).slice(0, 7);
};

function calendarHtml(items) {
  const dated = items.filter(entry => entry._day !== UNDATED);
  const byDay = new Map(groupByDay(dated));

  if (!state.calMonth) {
    state.calMonth = [...byDay.keys()].sort().at(-1)?.slice(0, 7) || localDay().slice(0, 7);
  }
  if (!state.calDay.startsWith(state.calMonth)) {
    state.calDay = [...byDay.keys()].filter(day => day.startsWith(state.calMonth)).sort().at(-1) || '';
  }

  const [year, month] = state.calMonth.split('-').map(Number);
  const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const length = new Date(year, month, 0).getDate();
  const today = localDay();

  const cells = ['<span></span>'.repeat(offset)];
  for (let number = 1; number <= length; number++) {
    const day = `${state.calMonth}-${String(number).padStart(2, '0')}`;
    const rows = byDay.get(day) || [];
    const first = rows[0];
    const poster = first && (first._cached?.poster_path || first.posterPath);

    cells.push(`<button type="button" class="diary-cal__day ${day === today ? 'is-today' : ''} ${day === state.calDay ? 'is-picked' : ''}"
        data-cal-day="${day}" ${rows.length ? '' : 'disabled'} aria-pressed="${day === state.calDay}"
        aria-label="${dayLabel(day)}, ${plural(rows.length, 'play')}">
      <b>${number}</b>
      ${poster ? `<img src="${tmdb.IMG.posterThumb(poster)}" alt="" loading="lazy">` : ''}
      ${rows.length ? `<i>${rows.length}</i>` : ''}
    </button>`);
  }

  const picked = byDay.get(state.calDay) || [];
  const inMonth = dated.filter(entry => entry._day.startsWith(state.calMonth));
  const undated = items.length - dated.length;

  return `<div class="diary-cal">
    <div class="diary-cal__head">
      <button type="button" class="icon-btn" data-cal-shift="-1" aria-label="Previous month">${icon('chevLeft')}</button>
      <h2 aria-live="polite">${monthLabel(state.calMonth)}</h2>
      <button type="button" class="icon-btn" data-cal-shift="1" aria-label="Next month">${icon('chevRight')}</button>
    </div>
    <p class="diary-cal__sum">${totals(inMonth) || 'Nothing watched this month'}</p>
    <div class="diary-cal__grid">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => `<span class="diary-cal__dow">${name}</span>`).join('')}
      ${cells.join('')}
    </div>
  </div>
  ${picked.length
    ? `<section class="diary-month">
        <div class="diary-month__head"><h2>${dayLabel(state.calDay)}</h2><span>${totals(picked)}</span></div>
        <ul class="diary-list">${picked.map((entry, index) => row(entry, index === 0)).join('')}</ul>
      </section>`
    : ''}
  ${undated ? `<p class="muted">${plural(undated, 'undated play')} listed at the end of the Diary view.</p>` : ''}`;
}

/* ==================== paint ==================== */

async function jumpTo(month) {
  if (!month) return;

  if (state.view === 'calendar') {
    state.calMonth = month;
    state.calDay = '';
    await paint();
    return;
  }

  if (state.sort !== 'date') {
    state.sort = 'date';
    state.direction = 'desc';
    syncInputs();
    visible = await filtered();
  }

  const index = pagesFor(visible).findIndex(page => entriesOf(page).some(entry => monthOf(entry) === month));
  if (index < 0) return;

  state.page = index + 1;
  await paint();

  const target = document.getElementById(`m-${month}`)
    || [...document.querySelectorAll('#h-list [data-day]')].find(node => node.dataset.day.startsWith(month))
    || document.getElementById('h-list');
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function paintJump() {
  const host = document.getElementById('h-jump');
  if (!host) return;

  const months = [...new Set(visible.filter(entry => entry._day !== UNDATED).map(monthOf))].sort().reverse();
  const selected = state.view === 'calendar' ? state.calMonth : '';
  const signature = `${state.view}|${selected}|${months.join()}`;
  if (host.dataset.signature === signature) {
    const select = host.querySelector('select');
    if (select) select.value = selected;
    return;
  }
  host.dataset.signature = signature;

  host.innerHTML = months.length
    ? `<select class="select" aria-label="Jump to month">
        <option value="">Jump to month…</option>
        ${months.map(month => `<option value="${month}" ${month === selected ? 'selected' : ''}>${monthLabel(month)}</option>`).join('')}
      </select>`
    : '';
}

async function paint() {
  const container = document.getElementById('h-list');
  const pager = document.getElementById('h-pager');
  if (!container || !pager) return;

  const current = ++token;
  if (!container.childElementCount) {
    container.innerHTML = '<div class="loading"><span class="spinner"></span> Gathering your diary…</div>';
  }

  const items = await filtered();
  if (current !== token || !container.isConnected) return;
  visible = items;

  document.getElementById('h-totals').textContent = totals(items) || 'Nothing to show yet.';
  document.getElementById('h-summary').textContent = state.types.size === 0
    ? 'No media types selected.'
    : plural(items.length, 'matching entry', 'matching entries');

  if (items.length === 0 && !(state.view === 'calendar' && state.types.size)) {
    container.innerHTML = emptyState({
      title: state.types.size === 0 ? 'No media types selected' : 'Nothing matches',
      text: state.types.size === 0
        ? 'Pick Movies, TV shows, or Episodes above.'
        : 'Try a different search, or widen the filters.',
      iconName: 'search',
    });
    pager.innerHTML = '';
    paintJump();
    return;
  }

  if (state.view === 'calendar') {
    container.innerHTML = calendarHtml(items);
    pager.innerHTML = '';
    paintJump();
    enhance(container);
    return;
  }

  const pages = pagesFor(items);
  state.page = Math.max(1, Math.min(state.page, pages.length));
  const page = pages[state.page - 1];

  const html = state.view === 'grid' ? await gridHtml(page) : diaryHtml(page);
  if (current !== token) return;
  container.innerHTML = html;
  paintJump();
  enhance(container);

  const byDate = state.sort === 'date';
  const [back, forward] = !byDate ? ['Previous', 'Next']
    : state.direction === 'desc' ? ['Newer', 'Older'] : ['Older', 'Newer'];

  pager.innerHTML = pages.length <= 1 ? '' : `
    <button type="button" class="btn btn--sm" ${state.page === 1 ? 'disabled' : ''} data-page="${state.page - 1}">
      ${icon('chevLeft')} ${back}
    </button>
    <span class="pager__info">Page ${state.page} of ${pages.length}</span>
    <button type="button" class="btn btn--sm" ${state.page === pages.length ? 'disabled' : ''} data-page="${state.page + 1}">
      ${forward} ${icon('chevRight')}
    </button>`;
}

/* ==================== actions ==================== */

function onListClick(event) {
  const shift = event.target.closest('[data-cal-shift]');
  if (shift) {
    state.calMonth = shiftMonth(state.calMonth, Number(shift.dataset.calShift));
    state.calDay = '';
    paint();
    return;
  }

  const day = event.target.closest('[data-cal-day]');
  if (day) {
    state.calDay = day.dataset.calDay;
    paint().then(() => document.querySelector(`[data-cal-day="${state.calDay}"]`)?.focus({ preventScroll: true }));
    return;
  }

  const button = event.target.closest('[data-watch], [data-card-action="more"]');
  if (!button) return;
  event.preventDefault();

  const id = button.dataset.watch ?? button.dataset.cardId;
  const entry = visible.find(item => item._kind !== 'tv' && String(item.id) === id);
  if (entry) openWatchMenu(button, entry);
}

function openWatchMenu(anchor, entry) {
  const isEpisode = entry.mediaType === 'episode';
  const title = titleOf(entry);
  const item = {
    mediaType: entry.mediaType,
    tmdbId: entry.tmdbId,
    title: isEpisode ? entry.title : title,
    posterPath: entry.posterPath || entry._cached?.poster_path || '',
    showTmdbId: entry.showTmdbId,
    showTitle: entry.showTitle,
    seasonNumber: entry.seasonNumber,
    episodeNumber: entry.episodeNumber,
    stillPath: entry.stillPath,
  };
  const listItem = isEpisode
    ? { ...item, tmdbId: entry.showTmdbId, title: `${title} ${spacedCode(entry.seasonNumber, entry.episodeNumber)} ${entry.title || ''}`.trim() }
    : item;

  openMenu(anchor, [
    {
      label: entry._day === UNDATED ? 'Add a date' : 'Edit date and time',
      icon: 'edit',
      run: () => openDateEditor(entry),
    },
    { label: 'Log another watch', icon: 'check', run: () => openLog(item, { onDone: paint }) },
    { label: 'Rate', icon: 'star', run: () => openRate(item, { onSaved: paint }) },
    { label: 'Add to list', icon: 'plus', run: () => openListPicker(listItem) },
    'separator',
    { label: 'Remove this watch', icon: 'trash', danger: true, run: () => removeWatch(entry) },
  ], { label: title });
}

function openDateEditor(entry) {
  const local = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const overlay = showModal(
    'When did you watch it?',
    `<div class="field" style="margin:0">
       <label class="label" for="watch-date">Date and time</label>
       <input type="datetime-local" class="input" id="watch-date" max="${local(new Date())}"
              value="${entry._day === UNDATED ? '' : local(new Date(entry.watchedAt))}">
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-date-save>Save</button>`
  );

  overlay.querySelector('[data-date-save]').addEventListener('click', async () => {
    const value = overlay.querySelector('#watch-date').value;
    const date = value ? new Date(value) : null;

    if (!date || date > new Date() || date.getFullYear() <= 1970) {
      showToast('Pick a time that has already happened', 'error');
      return;
    }

    await store.updateWatchDate(entry.id, date.toISOString());
    hideModal();
    showToast('Watch date updated', 'success');
    await paint();
  });
}

async function removeWatch(entry) {
  const ok = await confirmModal({
    title: 'Remove this watch?',
    message: 'It disappears from your history, stats and wraps.',
    confirmLabel: 'Remove',
    danger: true,
  });

  if (!ok) return;

  await store.removeWatch(entry.id);
  showToast('Watch removed', 'info');
  await paint();
}
