/* Discover — curated shelves plus a full advanced title search.

   The search is TMDB's /discover endpoint driven by the same filter set
   IMDb's Advanced Title Search exposes, and every query can be handed
   straight over to IMDb with one click. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, getYear, debounce, plural } from '../core/utils.js';
import { imdbAdvancedSearchUrl } from '../core/links.js';
import { card, rail, section, emptyState } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { showToast } from '../ui/toast.js';
import { enhance } from '../ui/motion.js';

const SORTS = [
  { value: 'popularity.desc', label: 'Most popular' },
  { value: 'vote_average.desc', label: 'Highest rated' },
  { value: 'vote_count.desc', label: 'Most voted' },
  { value: 'primary_release_date.desc', label: 'Newest first' },
  { value: 'primary_release_date.asc', label: 'Oldest first' },
  { value: 'revenue.desc', label: 'Biggest box office' },
  { value: 'title.asc', label: 'Title A–Z' },
];

const TV_SORT_MAP = {
  'primary_release_date.desc': 'first_air_date.desc',
  'primary_release_date.asc': 'first_air_date.asc',
  'revenue.desc': 'popularity.desc',
  'title.asc': 'name.asc',
};

const SHELVES = [
  { id: 'trending-day', title: 'Trending today', load: () => tmdb.getTrending('all', 'day') },
  { id: 'trending-week', title: 'Trending this week', load: () => tmdb.getTrending('all', 'week') },
  { id: 'cinemas', title: 'In cinemas now', load: () => tmdb.getNowPlaying(), type: 'movie' },
  { id: 'upcoming', title: 'Coming to cinemas', load: () => tmdb.getUpcoming(), type: 'movie' },
  { id: 'popular-tv', title: 'Popular on television', load: () => tmdb.getPopular('tv'), type: 'tv' },
  { id: 'on-air', title: 'Airing this week', load: () => tmdb.getOnTheAir(), type: 'tv' },
  { id: 'top-movies', title: 'The all-time top 20', load: () => tmdb.getTopRated('movie'), type: 'movie' },
  { id: 'top-tv', title: 'Highest rated series', load: () => tmdb.getTopRated('tv'), type: 'tv' },
];

const state = {
  mode: 'browse',
  mediaType: 'movie',
  query: '',
  sortBy: 'popularity.desc',
  includeGenres: new Set(),
  excludeGenres: new Set(),
  yearFrom: '',
  yearTo: '',
  ratingFrom: '',
  ratingTo: '',
  minVotes: '',
  runtimeFrom: '',
  runtimeTo: '',
  language: '',
  region: 'US',
  providers: new Set(),
  keywordIds: [],
  page: 1,
  totalPages: 1,
  totalResults: 0,
};

let genreCache = { movie: [], tv: [] };
let providerCache = { movie: [], tv: [] };

export async function render(params) {
  if (params.type === 'tv' || params.type === 'movie') state.mediaType = params.type;

  if (params.genre) {
    state.includeGenres = new Set([String(params.genre)]);
    state.mode = 'search';
  }

  const fallbackRegion = (navigator.language?.split('-')[1] || 'US').toUpperCase();
  state.region = (await store.getSetting('discover.region', fallbackRegion)) || fallbackRegion;

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Discover <em>everything</em></h1>
        <p class="page-sub">
          Curated shelves from TMDB, Trakt-style trending, and a full advanced title search
          with every filter IMDb gives you.
        </p>
      </div>
      <div class="tabs" id="mode-tabs" style="margin:0">
        <button class="tab ${state.mode === 'browse' ? 'is-active' : ''}" data-mode="browse">
          ${icon('sparkle')} Browse
        </button>
        <button class="tab ${state.mode === 'search' ? 'is-active' : ''}" data-mode="search">
          ${icon('filter')} Advanced search
        </button>
      </div>
    </div>

    <div id="browse-pane" ${state.mode === 'browse' ? '' : 'hidden'}>
      ${SHELVES.map(shelf => `
        <section class="section" id="shelf-${shelf.id}" data-reveal>
          <div class="section__head"><h2 class="section__title">${shelf.title}</h2></div>
          <div class="skel-rail">${'<div class="skeleton skel-poster"></div>'.repeat(7)}</div>
        </section>`).join('')}
    </div>

    <div id="search-pane" ${state.mode === 'search' ? '' : 'hidden'}>
      ${renderFilters()}
      <div class="filter-summary" id="filter-summary"></div>
      <div class="grid" id="search-results"></div>
      <div class="pager" id="search-pager"></div>
    </div>
  </div>`;
}

function renderFilters() {
  return `<div class="discover-filters" data-reveal>
    <div class="field discover-filters__wide">
      <label class="label" for="f-query">Title contains</label>
      <input class="input" id="f-query" placeholder="Leave empty to browse by filters alone">
    </div>

    <div class="field">
      <label class="label" for="f-type">Type</label>
      <select class="select" id="f-type">
        <option value="movie">Films</option>
        <option value="tv">TV series</option>
      </select>
    </div>

    <div class="field">
      <label class="label" for="f-sort">Sort by</label>
      <select class="select" id="f-sort">
        ${SORTS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
      </select>
    </div>

    <div class="field">
      <label class="label">Release years</label>
      <div class="field-row">
        <input class="input" id="f-year-from" type="number" placeholder="From" min="1874" max="2100">
        <input class="input" id="f-year-to" type="number" placeholder="To" min="1874" max="2100">
      </div>
    </div>

    <div class="field">
      <label class="label">User rating</label>
      <div class="field-row">
        <input class="input" id="f-rating-from" type="number" step="0.1" min="0" max="10" placeholder="Min">
        <input class="input" id="f-rating-to" type="number" step="0.1" min="0" max="10" placeholder="Max">
      </div>
    </div>

    <div class="field">
      <label class="label" for="f-votes">Minimum votes</label>
      <input class="input" id="f-votes" type="number" min="0" placeholder="e.g. 1000">
    </div>

    <div class="field">
      <label class="label">Runtime (minutes)</label>
      <div class="field-row">
        <input class="input" id="f-runtime-from" type="number" min="0" placeholder="Min">
        <input class="input" id="f-runtime-to" type="number" min="0" placeholder="Max">
      </div>
    </div>

    <div class="field">
      <label class="label" for="f-language">Original language</label>
      <select class="select" id="f-language">
        <option value="">Any language</option>
        <option value="en">English</option>
        <option value="ja">Japanese</option>
        <option value="ko">Korean</option>
        <option value="fr">French</option>
        <option value="es">Spanish</option>
        <option value="de">German</option>
        <option value="it">Italian</option>
        <option value="hi">Hindi</option>
        <option value="ta">Tamil</option>
        <option value="te">Telugu</option>
        <option value="ml">Malayalam</option>
        <option value="kn">Kannada</option>
        <option value="zh">Chinese</option>
        <option value="da">Danish</option>
        <option value="sv">Swedish</option>
        <option value="pt">Portuguese</option>
        <option value="ru">Russian</option>
      </select>
    </div>

    <div class="field">
      <label class="label" for="f-region">Streaming region</label>
      <select class="select" id="f-region">
        ${['US', 'GB', 'IN', 'CA', 'AU', 'DE', 'FR', 'JP', 'BR', 'ES', 'IT', 'NL', 'SE', 'KR', 'MX']
          .map(code => `<option value="${code}">${code}</option>`).join('')}
      </select>
    </div>

    <div class="field discover-filters__wide">
      <label class="label">
        Genres
        <span class="muted" style="text-transform:none;letter-spacing:0;font-weight:500">
          — click once to include, twice to exclude
        </span>
      </label>
      <div class="pill-picker" id="f-genres"></div>
    </div>

    <div class="field discover-filters__wide">
      <label class="label">Available on</label>
      <div class="provider-grid" id="f-providers"></div>
    </div>

    <div class="field discover-filters__wide">
      <div class="btn-row">
        <button class="btn btn--primary btn--lg" id="run-search">${icon('search')} Search</button>
        <button class="btn btn--lg" id="reset-search">${icon('refresh')} Reset</button>
        <a class="btn btn--lg ext--imdb" id="imdb-link" target="_blank" rel="noopener">
          ${icon('external')} Same search on IMDb
        </a>
      </div>
    </div>
  </div>`;
}

/* ==================== init ==================== */

export async function init() {
  document.getElementById('mode-tabs')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-mode]');
    if (!tab) return;

    state.mode = tab.dataset.mode;

    document.querySelectorAll('#mode-tabs .tab').forEach(item =>
      item.classList.toggle('is-active', item.dataset.mode === state.mode));

    document.getElementById('browse-pane').hidden = state.mode !== 'browse';
    document.getElementById('search-pane').hidden = state.mode !== 'search';

    if (state.mode === 'search' && !document.getElementById('search-results').dataset.ran) {
      runSearch();
    }
  });

  loadShelves();
  await loadFilterOptions();
  bindFilters();
  syncFilterInputs();

  if (state.mode === 'search') runSearch();
}

async function loadShelves() {
  for (const shelf of SHELVES) {
    const host = document.getElementById(`shelf-${shelf.id}`);
    if (!host) continue;

    try {
      const items = await shelf.load();

      const cards = (items || [])
        .filter(item => item.poster_path && item.media_type !== 'person')
        .slice(0, 20)
        .map(item => {
          const type = shelf.type || item.media_type || 'movie';
          return card({
            href: type === 'tv' ? `#/show/${item.id}` : `#/movie/${item.id}`,
            image: tmdb.IMG.posterCard(item.poster_path),
            title: item.title || item.name,
            sub: [
              getYear(item.release_date || item.first_air_date),
              item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '',
            ].filter(Boolean).join(' · '),
            blurb: item.overview,
            hover: true,
          });
        }).join('');

      const body = host.querySelector('.skel-rail');
      if (body) body.outerHTML = cards ? rail(cards) : '<p class="muted">Nothing to show right now.</p>';

      enhance(host);
    } catch {
      host.querySelector('.skel-rail')?.replaceWith(
        Object.assign(document.createElement('p'), {
          className: 'muted',
          textContent: 'Could not reach TMDB for this shelf.',
        })
      );
    }
  }
}

async function loadFilterOptions() {
  const genreHost = document.getElementById('f-genres');
  const providerHost = document.getElementById('f-providers');

  try {
    if (genreCache[state.mediaType].length === 0) {
      genreCache[state.mediaType] = await tmdb.getGenres(state.mediaType);
    }
  } catch { genreCache[state.mediaType] = []; }

  if (genreHost) {
    genreHost.innerHTML = genreCache[state.mediaType].map(genre => `
      <button type="button" class="pill ${state.includeGenres.has(String(genre.id)) ? 'is-in' : ''}
              ${state.excludeGenres.has(String(genre.id)) ? 'is-out' : ''}"
              data-genre="${genre.id}">${escapeHtml(genre.name)}</button>`).join('');
  }

  try {
    if (providerCache[state.mediaType].length === 0) {
      providerCache[state.mediaType] = await tmdb.getWatchProviders(state.mediaType, state.region);
    }
  } catch { providerCache[state.mediaType] = []; }

  if (providerHost) {
    providerHost.innerHTML = providerCache[state.mediaType].slice(0, 24).map(provider => `
      <button type="button" class="provider ${state.providers.has(String(provider.provider_id)) ? 'is-on' : ''}"
              data-provider="${provider.provider_id}" title="${escapeHtml(provider.provider_name)}">
        ${provider.logo_path
          ? `<img src="${tmdb.IMG.logo(provider.logo_path, 'w92')}" alt="${escapeHtml(provider.provider_name)}" loading="lazy">`
          : escapeHtml(provider.provider_name.slice(0, 2))}
      </button>`).join('');
  }
}

function bindFilters() {
  const on = (id, event, handler) =>
    document.getElementById(id)?.addEventListener(event, handler);

  on('f-type', 'change', async event => {
    state.mediaType = event.target.value;
    state.includeGenres.clear();
    state.excludeGenres.clear();
    state.providers.clear();
    await loadFilterOptions();
    updateImdbLink();
  });

  on('f-region', 'change', async event => {
    state.region = event.target.value;
    await store.setSetting('discover.region', state.region);
    providerCache[state.mediaType] = [];
    await loadFilterOptions();
  });

  const simple = {
    'f-query': 'query',
    'f-sort': 'sortBy',
    'f-year-from': 'yearFrom',
    'f-year-to': 'yearTo',
    'f-rating-from': 'ratingFrom',
    'f-rating-to': 'ratingTo',
    'f-votes': 'minVotes',
    'f-runtime-from': 'runtimeFrom',
    'f-runtime-to': 'runtimeTo',
    'f-language': 'language',
  };

  for (const [id, key] of Object.entries(simple)) {
    on(id, 'input', debounce(event => {
      state[key] = event.target.value.trim();
      updateImdbLink();
    }, 150));

    on(id, 'change', event => {
      state[key] = event.target.value.trim();
      updateImdbLink();
    });
  }

  on('f-query', 'keydown', event => {
    if (event.key === 'Enter') { state.page = 1; runSearch(); }
  });

  on('run-search', 'click', () => { state.page = 1; runSearch(); });

  on('reset-search', 'click', async () => {
    Object.assign(state, {
      query: '', sortBy: 'popularity.desc', yearFrom: '', yearTo: '',
      ratingFrom: '', ratingTo: '', minVotes: '', runtimeFrom: '', runtimeTo: '',
      language: '', page: 1,
    });

    state.includeGenres.clear();
    state.excludeGenres.clear();
    state.providers.clear();

    await loadFilterOptions();
    syncFilterInputs();
    runSearch();
  });

  bindPickers();
  updateImdbLink();
}

/** Delegated once — loadFilterOptions only ever replaces the inner markup. */
function bindPickers() {
  document.getElementById('f-genres')?.addEventListener('click', event => {
    const button = event.target.closest('[data-genre]');
    if (!button) return;

    const id = button.dataset.genre;

    // include → exclude → off
    if (state.includeGenres.has(id)) {
      state.includeGenres.delete(id);
      state.excludeGenres.add(id);
    } else if (state.excludeGenres.has(id)) {
      state.excludeGenres.delete(id);
    } else {
      state.includeGenres.add(id);
    }

    button.classList.toggle('is-in', state.includeGenres.has(id));
    button.classList.toggle('is-out', state.excludeGenres.has(id));
    updateImdbLink();
  });

  document.getElementById('f-providers')?.addEventListener('click', event => {
    const button = event.target.closest('[data-provider]');
    if (!button) return;

    const id = button.dataset.provider;
    state.providers.has(id) ? state.providers.delete(id) : state.providers.add(id);
    button.classList.toggle('is-on', state.providers.has(id));
  });
}

function syncFilterInputs() {
  const set = (id, value) => {
    const element = document.getElementById(id);
    if (element) element.value = value;
  };

  set('f-query', state.query);
  set('f-type', state.mediaType);
  set('f-sort', state.sortBy);
  set('f-year-from', state.yearFrom);
  set('f-year-to', state.yearTo);
  set('f-rating-from', state.ratingFrom);
  set('f-rating-to', state.ratingTo);
  set('f-votes', state.minVotes);
  set('f-runtime-from', state.runtimeFrom);
  set('f-runtime-to', state.runtimeTo);
  set('f-language', state.language);
  set('f-region', state.region);
}

function updateImdbLink() {
  const link = document.getElementById('imdb-link');
  if (!link) return;

  const names = genreCache[state.mediaType]
    .filter(genre => state.includeGenres.has(String(genre.id)))
    .map(genre => genre.name);

  link.href = imdbAdvancedSearchUrl({ ...state, genreNames: names });
}

/* ==================== search ==================== */

function buildParams() {
  const isTv = state.mediaType === 'tv';

  const params = {
    page: state.page,
    sort_by: isTv ? (TV_SORT_MAP[state.sortBy] || state.sortBy) : state.sortBy,
    'vote_count.gte': state.minVotes || undefined,
    'vote_average.gte': state.ratingFrom || undefined,
    'vote_average.lte': state.ratingTo || undefined,
    'with_runtime.gte': state.runtimeFrom || undefined,
    'with_runtime.lte': state.runtimeTo || undefined,
    with_original_language: state.language || undefined,
    watch_region: state.region,
  };

  if (state.includeGenres.size) params.with_genres = [...state.includeGenres].join(',');
  if (state.excludeGenres.size) params.without_genres = [...state.excludeGenres].join(',');
  if (state.providers.size) {
    params.with_watch_providers = [...state.providers].join('|');
  }

  if (state.yearFrom) {
    params[isTv ? 'first_air_date.gte' : 'primary_release_date.gte'] = `${state.yearFrom}-01-01`;
  }
  if (state.yearTo) {
    params[isTv ? 'first_air_date.lte' : 'primary_release_date.lte'] = `${state.yearTo}-12-31`;
  }

  return params;
}

async function runSearch() {
  const grid = document.getElementById('search-results');
  const pager = document.getElementById('search-pager');
  const summary = document.getElementById('filter-summary');
  if (!grid) return;

  grid.dataset.ran = '1';
  grid.innerHTML = `<div class="loading" style="grid-column:1/-1">
    <span class="spinner"></span> Searching TMDB…
  </div>`;

  try {
    // A free-text title always goes through /search; everything else
    // through /discover, then filtered client-side where TMDB cannot.
    let response;

    if (state.query) {
      response = state.mediaType === 'tv'
        ? await tmdb.tmdbGet('/search/tv', { query: state.query, page: state.page })
        : await tmdb.tmdbGet('/search/movie', { query: state.query, page: state.page });

      response.results = applyLocalFilters(response.results || []);
    } else {
      response = await tmdb.discover(state.mediaType, buildParams());
    }

    state.totalPages = Math.min(response.total_pages || 1, 500);
    state.totalResults = response.total_results || 0;

    const results = response.results || [];

    if (results.length === 0) {
      grid.innerHTML = `<div style="grid-column:1/-1">${emptyState({
        title: 'Nothing matched',
        text: 'Loosen a filter — a high minimum vote count with a narrow year range gets strict fast.',
        iconName: 'search',
      })}</div>`;
      pager.innerHTML = '';
      summary.innerHTML = '';
      return;
    }

    summary.innerHTML = `
      <span><b>${state.totalResults.toLocaleString()}</b> ${state.mediaType === 'tv' ? 'series' : 'films'} matched</span>
      ${activeFilterChips()}`;

    grid.innerHTML = results.map(item => card({
      href: state.mediaType === 'tv' ? `#/show/${item.id}` : `#/movie/${item.id}`,
      image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
      title: item.title || item.name,
      sub: [
        getYear(item.release_date || item.first_air_date),
        item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '',
        item.vote_count ? `${item.vote_count.toLocaleString()} votes` : '',
      ].filter(Boolean).join(' · '),
      blurb: item.overview,
      hover: true,
      id: item.id,
      quick: [{ icon: 'bookmark', label: 'Add to watchlist', action: 'watchlist' }],
    })).join('');

    bindWatchlistButtons(grid);
    enhance(grid);
    paintPager(pager);
  } catch (error) {
    grid.innerHTML = `<div style="grid-column:1/-1">${emptyState({
      title: 'Search failed',
      text: escapeHtml(error.message),
      iconName: 'alert',
    })}</div>`;
  }
}

/** TMDB's /search endpoint ignores discover filters, so apply them here. */
function applyLocalFilters(results) {
  return results.filter(item => {
    const year = Number(getYear(item.release_date || item.first_air_date));

    if (state.yearFrom && year && year < Number(state.yearFrom)) return false;
    if (state.yearTo && year && year > Number(state.yearTo)) return false;
    if (state.ratingFrom && (item.vote_average || 0) < Number(state.ratingFrom)) return false;
    if (state.ratingTo && (item.vote_average || 0) > Number(state.ratingTo)) return false;
    if (state.minVotes && (item.vote_count || 0) < Number(state.minVotes)) return false;
    if (state.language && item.original_language !== state.language) return false;

    if (state.includeGenres.size
      && !(item.genre_ids || []).some(id => state.includeGenres.has(String(id)))) return false;

    if (state.excludeGenres.size
      && (item.genre_ids || []).some(id => state.excludeGenres.has(String(id)))) return false;

    return true;
  });
}

function activeFilterChips() {
  const chips = [];
  const names = id => genreCache[state.mediaType].find(genre => String(genre.id) === id)?.name || id;

  for (const id of state.includeGenres) chips.push(`<span class="chip is-on">${escapeHtml(names(id))}</span>`);
  for (const id of state.excludeGenres) chips.push(`<span class="chip">not ${escapeHtml(names(id))}</span>`);

  if (state.yearFrom || state.yearTo) {
    chips.push(`<span class="chip">${state.yearFrom || '…'}–${state.yearTo || '…'}</span>`);
  }
  if (state.ratingFrom || state.ratingTo) {
    chips.push(`<span class="chip">★ ${state.ratingFrom || '0'}–${state.ratingTo || '10'}</span>`);
  }
  if (state.minVotes) chips.push(`<span class="chip">${Number(state.minVotes).toLocaleString()}+ votes</span>`);
  if (state.providers.size) chips.push(`<span class="chip is-on">${plural(state.providers.size, 'service')}</span>`);

  return chips.join('');
}

function paintPager(pager) {
  if (state.totalPages <= 1) { pager.innerHTML = ''; return; }

  pager.innerHTML = `
    <button class="btn btn--sm" ${state.page === 1 ? 'disabled' : ''} data-page="${state.page - 1}">
      ${icon('chevLeft')} Previous
    </button>
    <span class="pager__info">Page ${state.page} of ${state.totalPages}</span>
    <button class="btn btn--sm" ${state.page === state.totalPages ? 'disabled' : ''} data-page="${state.page + 1}">
      Next ${icon('chevRight')}
    </button>`;

  pager.querySelectorAll('[data-page]').forEach(button => {
    button.addEventListener('click', () => {
      state.page = Number(button.dataset.page);
      runSearch();
      document.getElementById('search-pane')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

function bindWatchlistButtons(root) {
  root.querySelectorAll('[data-card-action="watchlist"]').forEach(button => {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();

      const lists = await store.getLists();
      const watchlist = lists.find(list => list.isDefault);
      if (!watchlist) return;

      const tmdbId = Number(button.dataset.cardId);
      const title = button.closest('.card')?.querySelector('.card__t')?.textContent?.trim() || '';

      await store.addToList(watchlist.id, {
        tmdbId,
        mediaType: state.mediaType,
        title,
      });

      button.classList.add('is-on');
      showToast(`“${title}” added to your watchlist`, 'success');
    });
  });
}
