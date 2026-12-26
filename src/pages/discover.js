/* Discover — editorial Explore / Movies / TV views, See All collections and
   title search with a filter drawer.

   The URL query is the source of truth (view, collection, search and filters),
   so Back and detail links land exactly where the viewer was. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, getYear, plural } from '../core/utils.js';
import { localDay } from '../core/progress.js';
import { onCleanup } from '../core/lifecycle.js';
import { imdbAdvancedSearchUrl } from '../core/links.js';
import { card, rail, emptyState } from '../ui/card.js';
import { languageOptions, languageName, regionOptions, regionName, getRegion } from '../core/catalog.js';
import { toggleWatchlist, openMediaMenu } from '../ui/actions/media.js';
import { showModal, hideModal } from '../ui/modal.js';
import { icon } from '../ui/icons.js';
import { enhance } from '../ui/motion.js';

const DEFAULT_SORT = 'popularity.desc';

const SORTS = [
  { value: 'popularity.desc', label: 'Most popular' },
  { value: 'vote_average.desc', label: 'Highest rated' },
  { value: 'vote_count.desc', label: 'Most voted' },
  { value: 'primary_release_date.desc', label: 'Newest first' },
  { value: 'primary_release_date.asc', label: 'Oldest first' },
  { value: 'revenue.desc', label: 'Biggest box office', movieOnly: true },
  { value: 'title.asc', label: 'Title: A–Z' },
];

const TV_SORT_MAP = {
  'primary_release_date.desc': 'first_air_date.desc',
  'primary_release_date.asc': 'first_air_date.asc',
  'title.asc': 'name.asc',
};

/* Without a floor, "Highest rated" is all ten-out-of-ten titles with one vote. */
const RATED_VOTE_FLOOR = { movie: 200, tv: 100 };

const VIEWS = [
  { id: 'explore', label: 'Explore' },
  { id: 'movies', label: 'Movies' },
  { id: 'tv', label: 'TV Shows' },
];

const viewType = view => (view === 'tv' ? 'tv' : view === 'movies' ? 'movie' : 'all');

const TEXT_FIELDS = ['from', 'to', 'rmin', 'rmax', 'votes', 'tmin', 'tmax', 'lang'];

const emptyFilters = () => ({
  inc: [], exc: [], prov: [],
  from: '', to: '', rmin: '', rmax: '', votes: '', tmin: '', tmax: '', lang: '',
});

let state = null;
let region = 'US';
let library = { watchlist: new Set(), watched: new Set(), started: new Set() };
let items = new Map();
let pending = [];
let seen = new Set();
let bodySeq = 0;
let trendingSeq = 0;
let searchTimer = null;

/* ==================== URL state ==================== */

const list = (value, separator) => (value ? String(value).split(separator).filter(Boolean) : []);

function parseState(params) {
  const type = params.type === 'tv' || params.type === 'movie' ? params.type : null;
  const view = VIEWS.some(item => item.id === params.view)
    ? params.view
    : type === 'tv' ? 'tv' : type === 'movie' ? 'movies' : 'explore';

  const next = {
    view,
    type: type || (view === 'tv' ? 'tv' : 'movie'),
    collection: params.collection || '',
    period: params.period === 'day' ? 'day' : 'week',
    q: (params.q || '').trim(),
    year: params.year || '',
    sort: SORTS.some(sort => sort.value === params.sort) ? params.sort : DEFAULT_SORT,
    page: Math.min(500, Math.max(1, parseInt(params.page, 10) || 1)),
    results: params.results === '1' || Boolean(params.genre),
    ...emptyFilters(),
  };

  for (const key of TEXT_FIELDS) next[key] = params[key] || '';
  next.inc = list(params.genre, ',');
  next.exc = list(params.not, ',');
  // Service ids only mean something in the region they were chosen for.
  if (!params.pr || params.pr === region) next.prov = list(params.prov, '|');

  if (next.type === 'tv' && next.sort === 'revenue.desc') next.sort = DEFAULT_SORT;
  return next;
}

function discoverHref(values) {
  const query = new URLSearchParams(
    Object.entries(values).filter(([, value]) => value !== '' && value !== undefined && value !== null));
  const text = query.toString();
  return `#/discover${text ? `?${text}` : ''}`;
}

const viewParam = () => (state.view === 'explore' ? '' : state.view);

/** Keeps the address bar in step without re-rendering the route. */
function writeUrl() {
  const values = {
    view: viewParam(),
    collection: state.collection,
    period: state.period === 'day' ? 'day' : '',
    page: state.page > 1 ? state.page : '',
  };

  if (isResults()) {
    Object.assign(values, {
      // Explicit, or `type` would reopen Explore results under Movies or TV.
      view: state.view,
      type: state.type,
      results: '1',
      q: state.q,
      year: state.year,
      sort: state.sort === DEFAULT_SORT ? '' : state.sort,
      genre: state.inc.join(','),
      not: state.exc.join(','),
      prov: state.prov.join('|'),
      pr: state.prov.length ? region : '',
    });
    for (const key of TEXT_FIELDS) values[key] = state[key];
  }

  window.history.replaceState(window.history.state, '', discoverHref(values));
}

/** Filters that only apply when browsing, not during a title search. */
const browseFilterCount = () => state.inc.length + state.exc.length + state.prov.length
  + [state.from || state.to, state.rmin || state.rmax, state.votes, state.tmin || state.tmax, state.lang]
    .filter(Boolean).length;

const filterCount = () => (state.q ? Number(Boolean(state.year)) : browseFilterCount());

const isResults = () =>
  state.results || Boolean(state.q) || state.sort !== DEFAULT_SORT || browseFilterCount() > 0;

/* ==================== library state ==================== */

async function loadLibrary() {
  const [lists, history] = await Promise.all([store.getLists(), store.getHistory()]);

  const next = { watchlist: new Set(), watched: new Set(), started: new Set() };

  for (const entry of lists.find(item => item.isDefault)?.items || []) {
    if (entry.mediaType === 'movie' || entry.mediaType === 'tv') {
      next.watchlist.add(`${entry.mediaType}:${entry.tmdbId}`);
    }
  }

  for (const watch of history) {
    if (watch.mediaType === 'movie') next.watched.add(`movie:${watch.tmdbId}`);
    else if (watch.showTmdbId) next.started.add(`tv:${watch.showTmdbId}`);
  }

  library = next;
}

function stateBadge(key) {
  if (library.watched.has(key)) return `${icon('check')} Watched`;
  if (library.watchlist.has(key)) return `${icon('bookmark')} Watchlist`;
  if (library.started.has(key)) return `${icon('eye')} Started`;
  return '';
}

const watchlistLabel = on => (on ? 'Remove from watchlist' : 'Add to watchlist');

const featureButtonHtml = on => `${icon(on ? 'check' : 'bookmark')} ${on ? 'In watchlist' : 'Add to watchlist'}`;

/* ==================== cards ==================== */

const typeOf = (item, fallback) =>
  (item.media_type === 'tv' || item.media_type === 'movie' ? item.media_type : fallback);

const titlesOnly = results => (results || []).filter(item => item.media_type !== 'person');

const keyOf = (item, fallback) => `${typeOf(item, fallback)}:${item.id}`;

function remember(item, fallbackType) {
  const key = keyOf(item, fallbackType);
  items.set(key, {
    tmdbId: item.id,
    mediaType: typeOf(item, fallbackType),
    title: item.title || item.name || '',
    posterPath: item.poster_path || '',
  });
  return key;
}

const hrefOf = entry => (entry.mediaType === 'tv' ? `#/show/${entry.tmdbId}` : `#/movie/${entry.tmdbId}`);

function titleCard(item, fallbackType, shape = 'portrait') {
  const key = remember(item, fallbackType);
  const entry = items.get(key);
  const onList = library.watchlist.has(key);

  const image = shape === 'landscape'
    ? item.backdrop_path && tmdb.IMG.backdropCard(item.backdrop_path)
    : item.poster_path && tmdb.IMG.posterCard(item.poster_path);

  return card({
    href: hrefOf(entry),
    image: image || null,
    shape,
    title: entry.title,
    sub: [
      getYear(item.release_date || item.first_air_date),
      item.vote_average ? `TMDB ${item.vote_average.toFixed(1)}` : '',
    ].filter(Boolean).join(' · '),
    badge: `<span class="discover-state">${stateBadge(key)}</span>`,
    id: key,
    reveal: false,
    quick: [
      { icon: 'bookmark', label: watchlistLabel(onList), action: 'watchlist' },
      { icon: 'more', label: `More actions for ${entry.title}`, action: 'menu' },
    ],
    className: onList ? 'is-listed' : '',
  });
}

function paintStates(root) {
  root.querySelectorAll('.card[data-card-id]').forEach(element => {
    const key = element.dataset.cardId;
    const on = library.watchlist.has(key);
    element.classList.toggle('is-listed', on);

    const badge = element.querySelector('.discover-state');
    if (badge) badge.innerHTML = stateBadge(key);

    const button = element.querySelector('[data-card-action="watchlist"]');
    if (button) {
      button.title = watchlistLabel(on);
      button.setAttribute('aria-label', watchlistLabel(on));
    }
  });

  root.querySelectorAll('[data-feature-watchlist]').forEach(button => {
    button.innerHTML = featureButtonHtml(library.watchlist.has(button.dataset.featureWatchlist));
  });
}

/* ==================== collections ==================== */

function isoDay(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return localDay(date);
}

const streaming = type => () => ({
  endpoint: `/discover/${type}`,
  params: {
    include_adult: 'false',
    watch_region: region,
    with_watch_monetization_types: 'flatrate',
    sort_by: 'popularity.desc',
  },
});

const COLLECTIONS = {
  trending: {
    title: () => 'Trending Now',
    shape: 'landscape',
    request: () => ({ endpoint: `/trending/${viewType(state.view)}/${state.period}`, params: {} }),
  },
  'popular-movies': {
    title: () => 'Popular Movies', type: 'movie',
    request: () => ({ endpoint: '/movie/popular', params: { region } }),
  },
  'popular-tv': {
    title: () => 'Popular TV Shows', type: 'tv',
    request: () => ({ endpoint: '/tv/popular', params: {} }),
  },
  'streaming-movies': {
    title: () => `Movies Streaming in ${regionName(region)}`, type: 'movie', request: streaming('movie'),
  },
  'streaming-tv': {
    title: () => `TV Streaming in ${regionName(region)}`, type: 'tv', request: streaming('tv'),
  },
  cinemas: {
    title: () => 'In Cinemas', type: 'movie',
    request: () => ({ endpoint: '/movie/now_playing', params: { region } }),
  },
  upcoming: {
    title: () => 'Coming to Cinemas', type: 'movie',
    request: () => ({
      endpoint: '/discover/movie',
      params: {
        include_adult: 'false',
        region,
        'release_date.gte': isoDay(1),
        'release_date.lte': isoDay(180),
        with_release_type: '2|3',
        sort_by: 'popularity.desc',
      },
    }),
  },
  'on-air': {
    title: () => 'Airing This Week', type: 'tv', shape: 'landscape',
    request: () => ({ endpoint: '/tv/on_the_air', params: {} }),
  },
  'top-movies': {
    title: () => 'Top Rated Movies', type: 'movie', keep: true,
    request: () => ({ endpoint: '/movie/top_rated', params: {} }),
  },
  'top-tv': {
    title: () => 'Top Rated Series', type: 'tv', keep: true,
    request: () => ({ endpoint: '/tv/top_rated', params: {} }),
  },
};

const LAYOUT = {
  explore: ['trending', 'popular-movies', 'genres', 'streaming-movies', 'cinemas', 'on-air', 'popular-tv', 'top-movies'],
  movies: ['trending', 'popular-movies', 'genres', 'streaming-movies', 'cinemas', 'upcoming', 'top-movies'],
  tv: ['trending', 'popular-tv', 'genres', 'streaming-tv', 'on-air', 'top-tv'],
};

const collectionType = collection => collection.type || (state.view === 'tv' ? 'tv' : 'movie');

/* ==================== blocks ====================
   A block paints from cache during render, or later once its data arrives. */

function requestBlock(id, request, html, skeleton, error) {
  return {
    id,
    peek: () => tmdb.peek(request.endpoint, request.params),
    load: () => tmdb.browse(request.endpoint, request.params),
    html,
    skeleton,
    error,
  };
}

const posterSkeleton = '<div class="skeleton skel-poster"></div>'.repeat(8);

const shelfSkeleton = (id, title) => `<section class="section" id="d-${id}" aria-busy="true">
  <div class="section__head"><h2 class="section__title">${escapeHtml(title)}</h2></div>
  <div class="skel-rail">${posterSkeleton}</div>
</section>`;

const shelfError = (id, title) => `<section class="section" id="d-${id}">
  <div class="section__head"><h2 class="section__title">${escapeHtml(title)}</h2></div>
  <p class="muted">Could not reach TMDB for this collection.
    <button type="button" class="btn btn--sm" data-retry>Retry</button></p>
</section>`;

/** The titles a shelf shows, skipping ones already on screen where there are enough others. */
function shelfItems(results, type, shape, keep) {
  const art = shape === 'landscape' ? 'backdrop_path' : 'poster_path';
  const all = titlesOnly(results).filter(item => item[art]);
  const fresh = keep ? all : all.filter(item => !seen.has(keyOf(item, type)));
  const chosen = (fresh.length >= 8 ? fresh : all).slice(0, 20);
  chosen.forEach(item => seen.add(keyOf(item, type)));
  return chosen;
}

const seeAllHref = id => discoverHref({
  view: viewParam(),
  collection: id,
  period: id === 'trending' && state.period === 'day' ? 'day' : '',
});

function shelfCards(data, id) {
  const collection = COLLECTIONS[id];
  const type = collectionType(collection);
  const shape = collection.shape || 'portrait';
  const cards = shelfItems(data.results, type, shape, collection.keep)
    .map(item => titleCard(item, type, shape)).join('');

  return cards ? rail(cards) : '<p class="muted">Nothing to show right now.</p>';
}

const periodSwitch = () => `<div class="discover-switch" role="group" aria-label="Trending period">
  ${[['day', 'Today'], ['week', 'This week']].map(([value, label]) =>
    `<button type="button" data-period="${value}" aria-pressed="${state.period === value}">${label}</button>`).join('')}
</div>`;

function shelfBlock(id) {
  const collection = COLLECTIONS[id];
  const title = collection.title();

  return requestBlock(id, collection.request(), data => `
    <section class="section" id="d-${id}">
      <div class="section__head">
        <h2 class="section__title">${escapeHtml(title)}</h2>
        <div class="discover-head">
          ${id === 'trending' ? periodSwitch() : ''}
          <a class="section__link" href="${seeAllHref(id)}" aria-label="See all: ${escapeHtml(title)}">
            See All ${icon('arrowRight')}
          </a>
        </div>
      </div>
      <div data-shelf-body>${shelfCards(data, id)}</div>
    </section>`,
  shelfSkeleton(id, title), shelfError(id, title));
}

function featureBlock() {
  const request = { endpoint: `/trending/${viewType(state.view)}/week`, params: {} };

  return requestBlock('feature', request, data => {
    const item = titlesOnly(data.results).find(entry => entry.backdrop_path);
    if (!item) return '<div id="d-feature"></div>';

    const key = remember(item, state.view === 'tv' ? 'tv' : 'movie');
    const entry = items.get(key);
    seen.add(key);

    return `<section class="discover-feature" id="d-feature" aria-label="Featured">
      <img class="discover-feature__art" src="${tmdb.IMG.backdropWide(item.backdrop_path)}" alt="" fetchpriority="high">
      <div class="discover-feature__body">
        <p class="discover-feature__kicker">Featured this week</p>
        <h2 class="discover-feature__title">${escapeHtml(entry.title)}</h2>
        <p class="discover-feature__meta">${[
          entry.mediaType === 'tv' ? 'TV Show' : 'Movie',
          getYear(item.release_date || item.first_air_date),
          item.vote_average ? `TMDB ${item.vote_average.toFixed(1)}` : '',
        ].filter(Boolean).join(' · ')}</p>
        ${item.overview ? `<p class="discover-feature__text">${escapeHtml(item.overview)}</p>` : ''}
        <div class="btn-row">
          <a class="btn discover-feature__primary" href="${hrefOf(entry)}">View details</a>
          <button type="button" class="btn discover-feature__secondary" data-feature-watchlist="${key}">
            ${featureButtonHtml(library.watchlist.has(key))}
          </button>
        </div>
      </div>
    </section>`;
  }, '<div id="d-feature" class="skeleton discover-feature" aria-busy="true"></div>', '<div id="d-feature"></div>');
}

function genreBlock() {
  const type = state.view === 'tv' ? 'tv' : 'movie';
  const title = 'Browse by Genre';

  return requestBlock('genres', { endpoint: `/genre/${type}/list`, params: {} }, data => `
    <section class="section" id="d-genres">
      <div class="section__head"><h2 class="section__title">${title}</h2></div>
      <div class="discover-genres">
        ${(data.genres || []).map(genre =>
          `<a href="${discoverHref({ view: viewParam(), type, genre: genre.id })}">${escapeHtml(genre.name)}</a>`).join('')}
      </div>
    </section>`,
  shelfSkeleton('genres', title), shelfError('genres', title));
}

/* ---------- collection and search results ---------- */

function searchRequest() {
  const isTv = state.type === 'tv';

  // Title search: TMDB's /search honours only the title, type and a single year.
  if (state.q) {
    return {
      endpoint: `/search/${state.type}`,
      params: {
        query: state.q,
        page: state.page,
        include_adult: 'false',
        [isTv ? 'first_air_date_year' : 'primary_release_year']: state.year,
      },
    };
  }

  const dateKey = isTv ? 'first_air_date' : 'primary_release_date';
  const newest = state.sort === 'primary_release_date.desc';
  const oldest = state.sort === 'primary_release_date.asc';

  return {
    endpoint: `/discover/${state.type}`,
    params: {
      include_adult: 'false',
      page: state.page,
      sort_by: isTv ? (TV_SORT_MAP[state.sort] || state.sort) : state.sort,
      'vote_count.gte': state.votes || (state.sort === 'vote_average.desc' ? RATED_VOTE_FLOOR[state.type] : ''),
      'vote_average.gte': state.rmin,
      'vote_average.lte': state.rmax,
      'with_runtime.gte': state.tmin,
      'with_runtime.lte': state.tmax,
      with_original_language: state.lang,
      with_genres: state.inc.join(','),
      without_genres: state.exc.join(','),
      with_watch_providers: state.prov.join('|'),
      watch_region: state.prov.length ? region : '',
      [`${dateKey}.gte`]: state.from ? `${state.from}-01-01` : oldest ? '1874-01-01' : '',
      // "Newest" means released: without a ceiling it lists unreleased titles.
      [`${dateKey}.lte`]: state.to ? `${state.to}-12-31` : newest ? isoDay(0) : '',
    },
  };
}

const range = (from, to, low = 'Any', high = 'Any') => `${from || low}–${to || high}`;

function chips(genres, providers) {
  const out = [];
  const chip = (label, remove, value = '') => out.push(
    `<button type="button" class="chip" data-remove="${remove}" data-value="${escapeHtml(value)}"
             aria-label="Remove filter: ${escapeHtml(label)}">${escapeHtml(label)} ${icon('close')}</button>`);

  if (state.q) {
    if (state.year) chip(state.year, 'year');
    return out.join('');
  }

  const genreName = id => genres.find(genre => String(genre.id) === id)?.name || 'Genre';
  state.inc.forEach(id => chip(genreName(id), 'inc', id));
  state.exc.forEach(id => chip(`Not ${genreName(id)}`, 'exc', id));
  if (state.from || state.to) chip(range(state.from, state.to), 'years');
  if (state.rmin || state.rmax) chip(`Rating ${range(state.rmin, state.rmax, '0', '10')}`, 'rating');
  if (state.votes) chip(`${Number(state.votes).toLocaleString()}+ votes`, 'votes');
  if (state.tmin || state.tmax) chip(`${range(state.tmin, state.tmax, '0')} min`, 'runtime');
  if (state.lang) chip(languageName(state.lang), 'lang');
  state.prov.forEach(id => chip(
    providers.find(provider => String(provider.provider_id) === id)?.provider_name || 'Streaming service',
    'prov', id));

  return out.join('');
}

function resultNotes() {
  const notes = [];

  if (state.q) {
    notes.push('Title search supports media type and release year only.');
    const paused = browseFilterCount();
    if (paused) notes.push(`${plural(paused, 'other filter')} will apply again when you clear the search.`);
  } else {
    if (state.sort === 'vote_average.desc' && !state.votes) {
      notes.push(`Highest rated counts titles with at least ${RATED_VOTE_FLOOR[state.type]} votes.`);
    }
    if (state.prov.length) notes.push(`Streaming availability in ${regionName(region)}, from JustWatch.`);
  }

  return notes.join(' ');
}

function imdbHref(genres) {
  return imdbAdvancedSearchUrl(state.q
    ? { mediaType: state.type, query: state.q, yearFrom: state.year, yearTo: state.year }
    : {
      mediaType: state.type,
      yearFrom: state.from,
      yearTo: state.to,
      ratingFrom: state.rmin,
      ratingTo: state.rmax,
      minVotes: state.votes,
      runtimeFrom: state.tmin,
      runtimeTo: state.tmax,
      language: state.lang,
      sortBy: state.sort,
      genreNames: genres.filter(genre => state.inc.includes(String(genre.id))).map(genre => genre.name),
    });
}

function pager(totalPages) {
  if (totalPages <= 1) return '';

  return `<nav class="pager" aria-label="Pages">
    <button type="button" class="btn btn--sm" ${state.page <= 1 ? 'disabled' : ''} data-page="${state.page - 1}">
      ${icon('chevLeft')} Previous
    </button>
    <span class="pager__info">Page ${state.page} of ${totalPages}</span>
    <button type="button" class="btn btn--sm" ${state.page >= totalPages ? 'disabled' : ''} data-page="${state.page + 1}">
      Next ${icon('chevRight')}
    </button>
  </nav>`;
}

const gridSkeleton = `<div id="d-list" aria-busy="true">
  <div class="grid">${'<div class="skeleton discover-skel"></div>'.repeat(12)}</div>
</div>`;

const listError = `<div id="d-list">${emptyState({
  title: 'Could not reach TMDB',
  text: 'Check your connection and try again.',
  iconName: 'alert',
  action: '<button type="button" class="btn" data-retry>Retry</button>',
})}</div>`;

function collectionBlock(id) {
  const collection = COLLECTIONS[id];
  const { endpoint, params } = collection.request();
  const type = collectionType(collection);

  return requestBlock('list', { endpoint, params: { ...params, page: state.page } }, data => {
    const cards = titlesOnly(data.results).map(item => titleCard(item, type)).join('');

    return `<div id="d-list">
      <a class="discover-back" href="${discoverHref({ view: viewParam() })}">
        ${icon('chevLeft')} ${VIEWS.find(view => view.id === state.view).label}
      </a>
      <div class="section__head">
        <h2 class="section__title">${escapeHtml(collection.title())}</h2>
        ${id === 'trending' ? periodSwitch() : ''}
      </div>
      ${cards ? `<div class="grid">${cards}</div>` : emptyState({ title: 'Nothing to show right now', iconName: 'film' })}
      ${pager(Math.min(data.total_pages || 1, 500))}
    </div>`;
  }, gridSkeleton, listError);
}

function resultsBlock() {
  const request = searchRequest();
  const type = state.type;
  const genrePath = `/genre/${type}/list`;
  const needsProviders = state.prov.length > 0 && !state.q;

  return {
    id: 'list',
    peek() {
      const data = tmdb.peek(request.endpoint, request.params);
      const genres = tmdb.peek(genrePath)?.genres;
      const providers = needsProviders
        ? tmdb.peek(`/watch/providers/${type}`, { watch_region: region })?.results
        : [];
      return data && genres && providers ? { data, genres, providers } : null;
    },
    async load() {
      const [data, genres, providers] = await Promise.all([
        tmdb.browse(request.endpoint, request.params),
        tmdb.getGenres(type).catch(() => []),
        needsProviders ? tmdb.getWatchProviders(type, region).catch(() => []) : [],
      ]);
      return { data, genres, providers };
    },
    html({ data, genres, providers }) {
      const total = data.total_results || 0;
      const cards = titlesOnly(data.results).map(item => titleCard(item, type)).join('');
      const active = chips(genres, providers);
      const notes = resultNotes();

      return `<div id="d-list">
        <div class="filter-summary">
          ${active}
          <button type="button" class="btn btn--sm btn--ghost" data-clear>Clear all</button>
        </div>
        <div class="discover-results">
          <p role="status"><b>${total.toLocaleString()}</b> ${total === 1 ? 'result' : 'results'}</p>
          <div class="discover-switch" role="group" aria-label="Media type">
            <button type="button" data-type="movie" aria-pressed="${type === 'movie'}">Movies</button>
            <button type="button" data-type="tv" aria-pressed="${type === 'tv'}">TV Shows</button>
          </div>
          <a class="section__link" href="${imdbHref(genres)}" target="_blank" rel="noopener">
            Search on IMDb ${icon('external')}
          </a>
        </div>
        ${notes ? `<p class="discover-note">${escapeHtml(notes)}</p>` : ''}
        ${cards
          ? `<div class="grid">${cards}</div>`
          : emptyState({
            title: 'Nothing matched',
            text: state.q
              ? 'Check the spelling, or switch between Movies and TV Shows.'
              : 'Loosen a filter. A high vote count with a narrow year range gets strict fast.',
            iconName: 'search',
          })}
        ${pager(Math.min(data.total_pages || 1, 500))}
      </div>`;
    },
    skeleton: gridSkeleton,
    error: listError,
  };
}

/* ==================== painting ==================== */

function blocks() {
  if (isResults()) return [resultsBlock()];
  if (Object.hasOwn(COLLECTIONS, state.collection)) return [collectionBlock(state.collection)];

  return [featureBlock(), ...LAYOUT[state.view].map(id => (id === 'genres' ? genreBlock() : shelfBlock(id)))];
}

/** Markup for everything already cached; the rest is queued in `pending`, in page order. */
function bodyHtml() {
  seen = new Set();
  pending = [];

  return blocks().map(block => {
    const data = pending.length ? null : block.peek();
    if (data) return block.html(data);
    pending.push(block);
    return block.skeleton;
  }).join('');
}

async function fillPending() {
  const ticket = ++bodySeq;
  const queue = pending.map(block => ({ block, result: block.load().then(data => ({ data }), () => null) }));
  pending = [];

  // Requests run together, but paint in order so de-duplication stays stable.
  for (const { block, result } of queue) {
    const loaded = await result;
    const host = document.getElementById(`d-${block.id}`);
    if (ticket !== bodySeq || !host) return;

    host.outerHTML = loaded ? block.html(loaded.data) : block.error;
    enhance(document.getElementById('d-body'));
  }
}

function paint() {
  const body = document.getElementById('d-body');
  if (!body) return;

  writeUrl();
  syncToolbar();
  body.innerHTML = bodyHtml();
  enhance(body);
  fillPending();
}

function sortOptions() {
  if (state.q) return `<option value="${state.sort}" selected>Best match</option>`;

  return SORTS
    .filter(sort => !sort.movieOnly || state.type === 'movie')
    .map(sort => `<option value="${sort.value}" ${sort.value === state.sort ? 'selected' : ''}>${sort.label}</option>`)
    .join('');
}

function filterButtonHtml() {
  const count = filterCount();
  return `${icon('filter')} Filters${count ? ` <span class="discover-count">${count}</span>` : ''}`;
}

function syncToolbar() {
  const input = document.getElementById('d-query');
  if (input && input.value.trim() !== state.q) input.value = state.q;

  const filters = document.getElementById('d-filters');
  if (filters) filters.innerHTML = filterButtonHtml();

  const sort = document.getElementById('d-sort');
  if (sort) {
    sort.innerHTML = sortOptions();
    sort.disabled = Boolean(state.q);
  }
}

export async function render(params) {
  region = await getRegion();
  state = parseState(params);
  const collection = Object.hasOwn(COLLECTIONS, state.collection) && COLLECTIONS[state.collection];
  if (collection?.type && !isResults()) state.type = collection.type;
  items = new Map();
  await loadLibrary();

  return `<div class="page discover">
    <div class="page-head">
      <h1 class="page-title">Discover</h1>
    </div>

    <nav class="tabs" aria-label="Discover sections">
      ${VIEWS.map(view => `
        <a class="tab ${view.id === state.view ? 'is-active' : ''}"
           ${view.id === state.view ? 'aria-current="page"' : ''}
           href="${discoverHref({ view: view.id === 'explore' ? '' : view.id })}">${view.label}</a>`).join('')}
    </nav>

    <form class="discover-bar" id="d-bar" role="search">
      <div class="discover-bar__search">
        ${icon('search')}
        <input class="input" type="search" id="d-query" value="${escapeHtml(state.q)}"
               placeholder="Search titles…" aria-label="Search titles" autocomplete="off" enterkeyhint="search">
      </div>
      <button type="button" class="btn" id="d-filters" aria-haspopup="dialog">${filterButtonHtml()}</button>
      <select class="select" id="d-sort" aria-label="Sort by" ${state.q ? 'disabled' : ''}>${sortOptions()}</select>
    </form>

    <div id="d-body">${bodyHtml()}</div>
  </div>`;
}

/* ==================== actions ==================== */

/** Any search or filter change starts again from the first page of results. */
function change(mutate) {
  clearTimeout(searchTimer);
  mutate();
  state.page = 1;
  state.collection = '';
  paint();
}

function clearAll() {
  change(() => Object.assign(state, emptyFilters(), { q: '', year: '', sort: DEFAULT_SORT, results: false }));
}

const REMOVERS = {
  inc: value => { state.inc = state.inc.filter(id => id !== value); },
  exc: value => { state.exc = state.exc.filter(id => id !== value); },
  prov: value => { state.prov = state.prov.filter(id => id !== value); },
  years: () => { state.from = state.to = ''; },
  rating: () => { state.rmin = state.rmax = ''; },
  runtime: () => { state.tmin = state.tmax = ''; },
  votes: () => { state.votes = ''; },
  lang: () => { state.lang = ''; },
  year: () => { state.year = ''; },
};

/** Genre ids and services differ between films and television. */
async function compatible(filters, type) {
  const [genres, providers] = await Promise.all([
    filters.inc.length || filters.exc.length ? tmdb.getGenres(type).catch(() => null) : null,
    filters.prov.length ? tmdb.getWatchProviders(type, region).catch(() => null) : null,
  ]);
  const next = {};

  if (genres) {
    const ids = new Set(genres.map(genre => String(genre.id)));
    next.inc = filters.inc.filter(id => ids.has(id));
    next.exc = filters.exc.filter(id => ids.has(id));
  }
  if (providers) {
    const ids = new Set(providers.map(provider => String(provider.provider_id)));
    next.prov = filters.prov.filter(id => ids.has(id));
  }

  return next;
}

async function switchType(type) {
  if (type === state.type) return;
  const ticket = ++bodySeq;
  const next = await compatible(state, type);
  if (ticket !== bodySeq) return;

  change(() => {
    Object.assign(state, next, { type, results: true });
    if (state.view !== 'explore') state.view = type === 'tv' ? 'tv' : 'movies';
    if (type === 'tv' && state.sort === 'revenue.desc') state.sort = DEFAULT_SORT;
  });
  document.querySelectorAll('.discover > .tabs .tab').forEach((tab, index) => {
    const active = VIEWS[index].id === state.view;
    tab.classList.toggle('is-active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
}

async function setPeriod(period) {
  if (period === state.period) return;
  state.period = period;

  if (state.collection === 'trending') {
    state.page = 1;
    paint();
    return;
  }

  writeUrl();
  const ticket = ++trendingSeq;
  const section = document.getElementById('d-trending');
  const host = section?.querySelector('[data-shelf-body]');
  if (!host) return;

  section.querySelectorAll('[data-period]').forEach(button =>
    button.setAttribute('aria-pressed', String(button.dataset.period === period)));
  section.querySelector('.section__link').href = seeAllHref('trending');
  host.setAttribute('aria-busy', 'true');

  const { endpoint, params } = COLLECTIONS.trending.request();
  let html;
  try {
    const data = await tmdb.browse(endpoint, params);
    if (ticket !== trendingSeq || !host.isConnected) return;
    const feature = document.querySelector('[data-feature-watchlist]')?.dataset.featureWatchlist;
    seen = new Set(feature ? [feature] : []);
    html = shelfCards(data, 'trending');
  } catch {
    if (ticket !== trendingSeq || !host.isConnected) return;
    html = '<p class="muted">Could not reach TMDB for this collection.</p>';
  }

  host.innerHTML = html;
  host.removeAttribute('aria-busy');
  enhance(section);
}

async function refreshStates(root) {
  await loadLibrary();
  if (root.isConnected) paintStates(root);
}

function onClick(event) {
  const root = event.currentTarget;
  const target = event.target.closest('button');
  if (!target || !root.contains(target)) return;

  const { cardAction, cardId, featureWatchlist, period, page, type, remove, value } = target.dataset;

  if (cardAction || featureWatchlist) {
    const item = items.get(cardId || featureWatchlist);
    if (!item) return;

    if (cardAction === 'menu') {
      openMediaMenu(target, { item, log: item.mediaType === 'movie' });
    } else {
      toggleWatchlist(item, { onDone: () => refreshStates(root) });
    }
  } else if (period) {
    setPeriod(period);
  } else if (page) {
    state.page = Number(page);
    paint();
    document.getElementById('d-bar')?.scrollIntoView({ block: 'center' });
  } else if (type) {
    switchType(type);
  } else if (remove) {
    change(() => REMOVERS[remove](value));
  } else if (target.hasAttribute('data-clear')) {
    clearAll();
  } else if (target.hasAttribute('data-retry')) {
    paint();
  } else if (target.id === 'd-filters') {
    openFilters();
  }
}

export async function init() {
  const root = document.querySelector('.discover');
  if (!root) return;

  onCleanup(() => {
    clearTimeout(searchTimer);
    bodySeq++;
    trendingSeq++;
  });

  root.addEventListener('click', onClick);

  const input = root.querySelector('#d-query');
  const submit = () => {
    const query = input.value.trim();
    if (query === state.q) {
      // Typing paused the last load; pick it up again.
      if (document.querySelector('#d-body [aria-busy="true"]')) paint();
      return;
    }

    change(() => {
      // A new title search starts without a year; editing one keeps it.
      if (!state.q || !query) state.year = '';
      state.q = query;
    });
  };

  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    // Anything still in flight answers the previous query.
    bodySeq++;
    searchTimer = setTimeout(submit, 350);
  });

  root.querySelector('#d-bar').addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(searchTimer);
    submit();
  });

  root.querySelector('#d-sort').addEventListener('change', event => {
    if (event.target.value === state.sort) return;
    change(() => Object.assign(state, { sort: event.target.value, results: true }));
  });

  // Not awaited: the router restores scroll as soon as init returns.
  fillPending();
}

/* ==================== filter drawer ==================== */

const numberInput = (name, label, value, attrs) =>
  `<input class="input" type="number" name="${name}" value="${escapeHtml(value)}"
          placeholder="${label}" aria-label="${label}" inputmode="decimal" ${attrs}>`;

const drawerSection = (title, body, open = false) =>
  `<details class="discover-group" ${open ? 'open' : ''}>
    <summary>${title}${icon('chevRight')}</summary>
    <div class="discover-group__body">${body}</div>
  </details>`;

function drawerHtml(draft) {
  const typeField = `<div class="field">
    <span class="label" id="df-type">Media type</span>
    <div class="segmented" role="radiogroup" aria-labelledby="df-type">
      <label><input type="radio" name="type" value="movie" ${draft.type === 'movie' ? 'checked' : ''}><span>Movies</span></label>
      <label><input type="radio" name="type" value="tv" ${draft.type === 'tv' ? 'checked' : ''}><span>TV Shows</span></label>
    </div>
  </div>`;

  if (state.q) {
    return `${typeField}
      <div class="field">
        <span class="label">Release year</span>
        ${numberInput('year', 'Any year', draft.year, 'min="1874" max="2100" step="1"')}
      </div>
      <p class="help">Title search supports media type and release year. Clear the search to use genre,
        rating, runtime, language and streaming filters.</p>`;
  }

  return `${typeField}
    <div class="field">
      <span class="label">Release year</span>
      <div class="field-row">
        ${numberInput('from', 'From', draft.from, 'min="1874" max="2100" step="1"')}
        ${numberInput('to', 'To', draft.to, 'min="1874" max="2100" step="1"')}
      </div>
    </div>
    ${drawerSection('Genres', `
      <p class="help">Select once to include, twice to exclude.</p>
      <div class="pill-picker" data-genres><span class="spinner"></span></div>`,
    draft.inc.length + draft.exc.length > 0)}
    ${drawerSection('Rating', `
      <div class="field-row">
        ${numberInput('rmin', 'Minimum', draft.rmin, 'min="0" max="10" step="0.1"')}
        ${numberInput('rmax', 'Maximum', draft.rmax, 'min="0" max="10" step="0.1"')}
      </div>
      <span class="label">Minimum votes</span>
      ${numberInput('votes', 'Minimum votes', draft.votes, 'min="0" step="1"')}`,
    Boolean(draft.rmin || draft.rmax || draft.votes))}
    ${drawerSection('Runtime', `
      <div class="field-row">
        ${numberInput('tmin', 'Minimum minutes', draft.tmin, 'min="0" step="1"')}
        ${numberInput('tmax', 'Maximum minutes', draft.tmax, 'min="0" step="1"')}
      </div>`,
    Boolean(draft.tmin || draft.tmax))}
    ${drawerSection('Original language', `
      <select class="select" name="lang" aria-label="Original language">${languageOptions(draft.lang)}</select>`,
    Boolean(draft.lang))}
    ${drawerSection('Streaming services', `
      <input class="input" type="search" data-provider-search placeholder="Find a service…" aria-label="Find a service">
      <p class="help" data-provider-status role="status"></p>
      <div class="provider-grid discover-providers" data-providers></div>`,
    draft.prov.length > 0)}
    ${drawerSection('Streaming region', `
      <select class="select" name="region" aria-label="Streaming region">${regionOptions(draft.region)}</select>
      <p class="help">Saved as your region for availability across WHU.</p>`)}`;
}

function openFilters() {
  let draft = {
    type: state.type,
    year: state.year,
    region,
    ...Object.fromEntries(TEXT_FIELDS.map(key => [key, state[key]])),
    inc: [...state.inc],
    exc: [...state.exc],
    prov: [...state.prov],
  };
  let regions = null;
  let typeSeq = 0;
  let genreSeq = 0;
  let providerSeq = 0;

  const overlay = showModal(
    'Filters',
    '<form id="d-drawer" novalidate></form>',
    `<button type="button" class="btn btn--ghost modal__lead" data-reset>Reset all</button>
     <button type="submit" form="d-drawer" class="btn btn--primary">Show results</button>`
  );
  overlay.classList.add('discover-drawer');
  const form = overlay.querySelector('#d-drawer');

  function genrePill(id, name) {
    const included = draft.inc.includes(id);
    const excluded = draft.exc.includes(id);
    const label = `${name}: ${included ? 'included' : excluded ? 'excluded' : 'not selected'}`;

    return `<button type="button" class="pill ${included ? 'is-in' : ''} ${excluded ? 'is-out' : ''}"
      data-genre="${id}" data-name="${escapeHtml(name)}" aria-label="${escapeHtml(label)}">${escapeHtml(name)}</button>`;
  }

  async function paintGenres() {
    const host = form.querySelector('[data-genres]');
    if (!host) return;

    const ticket = ++genreSeq;
    const genres = await tmdb.getGenres(draft.type).catch(() => null);
    if (ticket !== genreSeq || !host.isConnected) return;

    host.innerHTML = genres
      ? genres.map(genre => genrePill(String(genre.id), genre.name)).join('')
      : '<p class="muted">Genres could not be loaded.</p>';
  }

  function filterProviders() {
    const term = form.querySelector('[data-provider-search]')?.value.trim().toLowerCase() || '';
    form.querySelectorAll('[data-provider]').forEach(button => {
      button.hidden = !button.title.toLowerCase().includes(term);
    });
  }

  async function paintProviders() {
    const host = form.querySelector('[data-providers]');
    if (!host) return;

    const ticket = ++providerSeq;
    const status = form.querySelector('[data-provider-status]');
    const place = regionName(draft.region);
    host.innerHTML = '';
    status.textContent = `Loading services in ${place}…`;

    const providers = await tmdb.getWatchProviders(draft.type, draft.region).catch(() => null);
    if (ticket !== providerSeq || !host.isConnected) return;

    if (!providers) {
      status.textContent = `Services for ${place} could not be loaded.`;
      return;
    }

    const available = new Set(providers.map(provider => String(provider.provider_id)));
    draft.prov = draft.prov.filter(id => available.has(id));
    status.textContent = providers.length
      ? `${plural(providers.length, 'service')} in ${place}`
      : `No streaming information for ${place}.`;

    host.innerHTML = providers.map(provider => {
      const on = draft.prov.includes(String(provider.provider_id));
      const name = escapeHtml(provider.provider_name);
      return `<button type="button" class="provider ${on ? 'is-on' : ''}" aria-pressed="${on}"
              data-provider="${provider.provider_id}" title="${name}" aria-label="${name}">
        ${provider.logo_path
          ? `<img src="${tmdb.IMG.logo(provider.logo_path, 'w92')}" alt="" loading="lazy">`
          : escapeHtml(provider.provider_name.slice(0, 2))}
      </button>`;
    }).join('');
    filterProviders();
  }

  // TMDB's own region list replaces the built-in one once it arrives.
  function paintRegions() {
    const select = form.querySelector('[name="region"]');
    if (!select || !regions?.length) return;

    const options = regions
      .map(entry => [entry.iso_3166_1, regionName(entry.iso_3166_1) || entry.english_name])
      .sort((a, b) => a[1].localeCompare(b[1]));
    if (!options.some(([code]) => code === draft.region)) options.unshift([draft.region, regionName(draft.region)]);

    select.innerHTML = options.map(([code, label]) =>
      `<option value="${escapeHtml(code)}" ${code === draft.region ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
  }

  function paintForm() {
    form.innerHTML = drawerHtml(draft);
    paintGenres();
    paintProviders();
    paintRegions();
  }

  form.addEventListener('input', event => {
    const { name, value } = event.target;
    if (event.target.matches('[data-provider-search]')) filterProviders();
    else if (name && name !== 'type' && name !== 'region') draft[name] = value.trim();
  });

  form.addEventListener('change', async event => {
    const { name, value } = event.target;

    if (name === 'region' && value !== draft.region) {
      draft.region = value;
      paintProviders();
    } else if (name === 'type') {
      draft.type = value;
      const ticket = ++typeSeq;
      const next = await compatible({ ...draft, prov: [] }, value);
      if (ticket !== typeSeq || !form.isConnected) return;
      Object.assign(draft, next, { prov: draft.prov });
      paintGenres();
      paintProviders();
    } else if (name === 'lang') {
      draft.lang = value;
    }
  });

  form.addEventListener('click', event => {
    const genre = event.target.closest('[data-genre]');
    const provider = event.target.closest('[data-provider]');

    if (genre) {
      const id = genre.dataset.genre;
      // include → exclude → off
      if (draft.inc.includes(id)) {
        draft.inc = draft.inc.filter(value => value !== id);
        draft.exc.push(id);
      } else if (draft.exc.includes(id)) {
        draft.exc = draft.exc.filter(value => value !== id);
      } else {
        draft.inc.push(id);
      }

      const holder = document.createElement('div');
      holder.innerHTML = genrePill(id, genre.dataset.name);
      const next = holder.firstElementChild;
      genre.replaceWith(next);
      next.focus();
    } else if (provider) {
      const id = provider.dataset.provider;
      const on = !draft.prov.includes(id);
      draft.prov = on ? [...draft.prov, id] : draft.prov.filter(value => value !== id);
      provider.classList.toggle('is-on', on);
      provider.setAttribute('aria-pressed', String(on));
    }
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();

    const numeric = (value, min, max) => (value === '' || Number.isNaN(Number(value))
      ? ''
      : String(Math.min(max, Math.max(min, Number(value)))));
    const whole = (value, min, max) => {
      const clamped = numeric(value, min, max);
      return clamped && String(Math.round(Number(clamped)));
    };
    const ordered = (a, b) => (a && b && Number(a) > Number(b) ? [b, a] : [a, b]);

    const [from, to] = ordered(whole(draft.from, 1874, 2100), whole(draft.to, 1874, 2100));
    const [rmin, rmax] = ordered(numeric(draft.rmin, 0, 10), numeric(draft.rmax, 0, 10));
    const [tmin, tmax] = ordered(whole(draft.tmin, 0, 100000), whole(draft.tmax, 0, 100000));
    const chosen = draft;

    hideModal();
    if (chosen.region !== region) {
      region = chosen.region;
      await store.setSetting('discover.region', region);
    }

    change(() => {
      Object.assign(state, {
        type: chosen.type,
        year: whole(chosen.year, 1874, 2100),
        from, to, rmin, rmax, tmin, tmax,
        votes: whole(chosen.votes, 0, 10000000),
        lang: chosen.lang,
        inc: chosen.inc,
        exc: chosen.exc,
        prov: chosen.prov,
        results: true,
      });
      if (state.view !== 'explore') state.view = chosen.type === 'tv' ? 'tv' : 'movies';
      if (chosen.type === 'tv' && state.sort === 'revenue.desc') state.sort = DEFAULT_SORT;
    });
    document.getElementById('d-filters')?.focus({ preventScroll: true });
  });

  overlay.querySelector('[data-reset]').addEventListener('click', () => {
    draft = { ...draft, ...emptyFilters(), year: '' };
    paintForm();
  });

  paintForm();
  tmdb.getProviderRegions().then(results => {
    regions = results;
    paintRegions();
  }).catch(() => { /* the built-in list stays */ });
}
