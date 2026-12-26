/* List detail (and the Watchlist): mixed media in the order you chose.
   Search, sort, filters and layout are remembered per list. */

import Sortable from 'sortablejs';
import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { formatRuntimeSmart, escapeHtml, debounce, plural } from '../core/utils.js';
import { summarizeProgress } from '../core/progress.js';
import { getRegion, regionName } from '../core/catalog.js';
import { onCleanup } from '../core/lifecycle.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { card, emptyState } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { openMenu } from '../ui/primitives/menu.js';
import { recordWatch, openListPicker } from '../ui/actions/media.js';
import { enhance } from '../ui/motion.js';
import { navigate, refreshRoute } from '../core/router.js';
import { buildListItemDetail, getFilterYear, getListItemMetaLabel } from '../core/list-items.js';

const TYPES = ['movie', 'tv', 'season', 'episode', 'person'];
const TYPE_LABELS = {
  movie: 'Films', tv: 'Shows', season: 'Seasons', episode: 'Episodes', person: 'People',
};
const MEDIA_TABS = [
  { key: 'all', label: 'All', types: TYPES },
  { key: 'movies', label: 'Movies', types: ['movie'] },
  { key: 'shows', label: 'TV Shows', types: ['tv', 'season', 'episode'] },
  { key: 'people', label: 'People', types: ['person'] },
];
const SORTS = [
  { value: 'custom', label: 'Custom order' },
  { value: 'rating', label: 'Highest rated' },
  { value: 'alpha', label: 'Title: A–Z' },
  { value: 'year', label: 'Newest first' },
];

const saved = new Map();
const defaultState = () => ({
  query: '',
  sort: 'custom',
  genres: new Set(),
  hiddenTypes: new Set(),
  years: null,
  filtersOpen: false,
  layout: 'grid',
  providers: false,
});

let listId = null;
let state = defaultState();
let isWatchlist = false;
let sortable = null;
let selecting = false;
let selected = new Set();
let visible = [];
let filtering = false;
let paintToken = 0;

export async function render(params) {
  const list = await store.getList(params.id);

  if (!list) {
    return `<div class="page">${emptyState({
      title: 'List not found',
      iconName: 'lists',
      action: '<a class="btn btn--primary" href="#/lists">Back to lists</a>',
    })}</div>`;
  }

  return `<div class="page list-detail">
    <div class="page-head" data-reveal>
      <div>
        ${list.isDefault ? '' : '<div class="hero__crumbs"><a href="#/lists">Lists</a><i>›</i></div>'}
        <h1 class="page-title">${escapeHtml(list.name)}</h1>
        ${list.description ? `<p class="page-sub">${escapeHtml(list.description)}</p>` : ''}
        <p class="list-detail__summary" id="list-summary"></p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn--sm btn--primary" id="add-items">${icon('plus')} Add titles</button>
        <button type="button" class="btn btn--sm" id="toggle-select">${icon('checkCircle')} Select</button>
        <button type="button" class="icon-btn" id="list-menu" aria-label="List actions" aria-haspopup="menu">${icon('more')}</button>
      </div>
    </div>

    ${list.isDefault ? '<div class="tabs list-detail__tabs" id="media-tabs" role="group" aria-label="Media type"></div>' : ''}

    <div class="toolbar">
      <input type="search" class="input toolbar__grow" id="list-search"
             placeholder="Search inside this list…" aria-label="Search list">
      <select class="select" id="list-sort" aria-label="Sort">
        ${SORTS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
      </select>
      <button type="button" class="btn btn--sm" id="toggle-filters" aria-controls="filter-panel">${icon('filter')} Filters</button>
      <button type="button" class="btn btn--sm toolbar__spacer" id="toggle-layout"></button>
    </div>

    <div class="panel list-detail__filters" id="filter-panel" hidden>
      <div class="three-col">
        <div>
          <div class="label">Year range</div>
          <div id="year-filter"></div>
        </div>
        <div>
          <div class="label">Type</div>
          <div class="chip-row" id="type-filters"></div>
        </div>
        <div>
          <div class="label">Genre</div>
          <div class="pill-picker" id="genre-filters"></div>
        </div>
      </div>
    </div>

    <div id="list-items"></div>
  </div>`;
}

export async function init(params) {
  listId = params.id;
  selecting = false;
  selected = new Set();
  visible = [];
  removeSelectBar();

  const list = await store.getList(listId);
  if (!list) return;

  isWatchlist = Boolean(list.isDefault);
  if (!saved.has(listId)) saved.set(listId, defaultState());
  state = saved.get(listId);

  onCleanup(() => {
    selecting = false;
    removeSelectBar();
    teardownSortable();
  });

  document.getElementById('list-search').value = state.query;
  document.getElementById('list-sort').value = state.sort;
  syncControls();

  document.getElementById('list-search').addEventListener('input', debounce(async event => {
    state.query = event.target.value.trim().toLowerCase();
    await paintItems();
  }, 180));

  document.getElementById('list-sort').addEventListener('change', async event => {
    state.sort = event.target.value;
    await paintItems();
  });

  document.getElementById('toggle-filters').addEventListener('click', () => {
    state.filtersOpen = !state.filtersOpen;
    syncControls();
  });

  document.getElementById('toggle-layout').addEventListener('click', async () => {
    state.layout = state.layout === 'grid' ? 'rows' : 'grid';
    syncControls();
    await paintItems();
  });

  document.getElementById('media-tabs')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;

    const tab = MEDIA_TABS.find(entry => entry.key === button.dataset.tab);
    state.hiddenTypes = new Set(TYPES.filter(type => !tab.types.includes(type)));
    await repaint();
  });

  bindFilters();
  document.getElementById('add-items').addEventListener('click', openAddItems);
  document.getElementById('toggle-select').addEventListener('click', toggleSelectMode);
  document.getElementById('list-menu').addEventListener('click', openPageMenu);
  document.getElementById('list-items').addEventListener('click', onItemsClick);

  // Awaited so the router can restore the scroll position afterwards.
  await repaint();
}

function syncControls() {
  const panel = document.getElementById('filter-panel');
  const filters = document.getElementById('toggle-filters');
  const layout = document.getElementById('toggle-layout');
  if (!panel || !filters || !layout) return;

  panel.hidden = !state.filtersOpen;
  filters.classList.toggle('is-on', state.filtersOpen);
  filters.setAttribute('aria-expanded', String(state.filtersOpen));
  layout.innerHTML = state.layout === 'grid' ? `${icon('lists')} Rows` : `${icon('grid')} Grid`;
  layout.setAttribute('aria-label', state.layout === 'grid' ? 'Show as rows' : 'Show as grid');
}

async function repaint() {
  await paintFilters();
  await paintItems();
}

/* ==================== data ==================== */

async function details(items) {
  const out = [];
  for (const item of items) out.push(await buildListItemDetail(item));
  return out;
}

function filterMeta(items) {
  const years = items.map(item => item.filterYearNumber).filter(Number.isFinite);

  return {
    types: [...new Set(items.map(item => item.mediaType))],
    genres: [...new Set(items.flatMap(item => item.filterGenres))].sort((a, b) => a.localeCompare(b)),
    minYear: years.length ? Math.min(...years) : null,
    maxYear: years.length ? Math.max(...years) : null,
  };
}

const yearRange = meta => {
  const clamp = value => Math.max(meta.minYear, Math.min(value, meta.maxYear));
  return state.years
    ? { min: clamp(state.years.min), max: clamp(state.years.max) }
    : { min: meta.minYear, max: meta.maxYear };
};

function matches(item) {
  if (state.query && !item.searchText.includes(state.query)) return false;
  if (state.hiddenTypes.has(item.mediaType)) return false;
  if (state.genres.size > 0 && !item.filterGenres.some(genre => state.genres.has(genre))) return false;

  if (state.years) {
    const year = item.filterYearNumber;
    if (year === null || year < state.years.min || year > state.years.max) return false;
  }

  return true;
}

function sortItems(items) {
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  const sorted = [...items];

  if (state.sort === 'rating') {
    sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b));
  } else if (state.sort === 'alpha') {
    sorted.sort((a, b) => byTitle(a, b) || a.position - b.position);
  } else if (state.sort === 'year') {
    sorted.sort((a, b) => (b.filterYearNumber ?? -1) - (a.filterYearNumber ?? -1) || byTitle(a, b));
  } else {
    sorted.sort((a, b) => a.position - b.position);
  }

  return sorted;
}

/** Item ids that count as watched; shows and seasons need every aired episode. */
async function watchedIds(items) {
  const history = await store.getHistory();
  const done = new Set();

  for (const item of items) {
    const showId = item.showTmdbId || item.tmdbId;
    let seen = false;

    if (item.mediaType === 'movie') {
      seen = history.some(entry => entry.mediaType === 'movie' && entry.tmdbId == item.tmdbId);
    } else if (item.mediaType === 'episode') {
      seen = history.some(entry => entry.showTmdbId == showId
        && entry.seasonNumber === item.seasonNumber
        && entry.episodeNumber === item.episodeNumber);
    } else if (item.mediaType === 'tv' || item.mediaType === 'season') {
      const progress = summarizeProgress(
        await store.getCached(showId, 'tv'),
        history.filter(entry => entry.mediaType === 'episode' && entry.showTmdbId == showId),
      );
      const season = progress.perSeason.get(item.seasonNumber);
      seen = item.mediaType === 'tv'
        ? progress.complete
        : Boolean(season?.aired) && season.watched >= season.aired;
    }

    if (seen) done.add(item._id);
  }

  return done;
}

async function runtimeOf(items) {
  let minutes = 0;

  for (const item of items) {
    if (item.mediaType === 'episode') {
      const cached = await store.getCached(item.showTmdbId || item.tmdbId, 'tv');
      minutes += cached?.episode_run_time?.[0] || 45;
    } else if (item.mediaType === 'season') {
      minutes += await store.getSeasonRuntimeMinutes(item.showTmdbId || item.tmdbId, item.seasonNumber);
    } else if (item.mediaType === 'tv') {
      minutes += await store.getTvTotalRuntimeMinutes(item.tmdbId);
    } else if (item.mediaType === 'movie') {
      minutes += (await store.getCached(item.tmdbId, 'movie'))?.runtime || 120;
    }
  }

  return minutes;
}

/* The runtime can require slow lookups, so the counts show first. */
async function paintSummary(items, watched, current) {
  const host = document.getElementById('list-summary');
  if (!host) return;

  const movies = items.filter(item => item.mediaType === 'movie').length;
  const shows = items.filter(item => item.mediaType === 'tv').length;
  const text = runtime => [
    plural(items.length, 'title'),
    isWatchlist ? plural(movies, 'movie') : '',
    isWatchlist ? plural(shows, 'show') : '',
    runtime ? `~${formatRuntimeSmart(runtime)}` : '',
    `${watched.size} watched`,
  ].filter(Boolean).join(' · ');

  if (!host.textContent) host.textContent = text(0);
  const runtime = await runtimeOf(items);
  if (current === paintToken) host.textContent = text(runtime);
}

/* ==================== filters ==================== */

async function paintFilters() {
  const list = await store.getList(listId);
  if (!list) return;

  const meta = filterMeta(await details(list.items));
  state.genres = new Set([...state.genres].filter(genre => meta.genres.includes(genre)));

  // Never leave every type switched off (e.g. after the last film is removed).
  if (meta.types.length && !isWatchlist && meta.types.every(type => state.hiddenTypes.has(type))) {
    state.hiddenTypes.clear();
  }

  const tabs = document.getElementById('media-tabs');
  if (tabs) {
    tabs.innerHTML = MEDIA_TABS
      .filter(tab => tab.key !== 'people' || meta.types.includes('person'))
      .map(tab => {
        const on = TYPES.every(type => tab.types.includes(type) !== state.hiddenTypes.has(type));
        return `<button type="button" class="tab ${on ? 'is-active' : ''}" data-tab="${tab.key}" aria-pressed="${on}">${tab.label}</button>`;
      }).join('');
  }

  const yearHost = document.getElementById('year-filter');
  const typeHost = document.getElementById('type-filters');
  const genreHost = document.getElementById('genre-filters');
  if (!yearHost || !typeHost || !genreHost) return;

  const range = yearRange(meta);

  yearHost.innerHTML = meta.minYear === null
    ? '<p class="help">No year data</p>'
    : `<div class="dual-range">
        <span class="dual-range__track"></span>
        <span class="dual-range__fill" id="year-fill"></span>
        <input type="range" id="year-min" aria-label="From year" min="${meta.minYear}" max="${meta.maxYear}" value="${range.min}">
        <input type="range" id="year-max" aria-label="To year" min="${meta.minYear}" max="${meta.maxYear}" value="${range.max}">
      </div>
      <div class="dual-range__ends">
        <span>${meta.minYear}</span>
        <span id="year-label">${range.min} – ${range.max}</span>
        <span>${meta.maxYear}</span>
      </div>`;

  typeHost.innerHTML = TYPES.map(type => {
    const available = meta.types.includes(type);
    const on = available && !state.hiddenTypes.has(type);
    return `<button type="button" class="chip ${on ? 'is-on' : ''}" aria-pressed="${on}"
                    data-type="${type}" ${available ? '' : 'disabled'}>${TYPE_LABELS[type]}</button>`;
  }).join('');

  genreHost.innerHTML = meta.genres.length
    ? `<button type="button" class="pill ${state.genres.size === 0 ? 'is-in' : ''}" data-genre-all>All</button>
       ${meta.genres.map(genre =>
        `<button type="button" class="pill ${state.genres.has(genre) ? 'is-in' : ''}"
                 data-genre="${escapeHtml(genre)}">${escapeHtml(genre)}</button>`).join('')}`
    : '<p class="help">No genre data</p>';

  paintYearFill(meta);

  const minInput = document.getElementById('year-min');
  const maxInput = document.getElementById('year-max');

  const applyYear = async source => {
    let min = parseInt(minInput.value, 10);
    let max = parseInt(maxInput.value, 10);

    if (source === 'min' && min > max) max = min;
    if (source === 'max' && max < min) min = max;

    minInput.value = String(min);
    maxInput.value = String(max);
    state.years = min === meta.minYear && max === meta.maxYear ? null : { min, max };

    document.getElementById('year-label').textContent = `${min} – ${max}`;
    paintYearFill(meta);
    await paintItems();
  };

  minInput?.addEventListener('input', () => applyYear('min'));
  maxInput?.addEventListener('input', () => applyYear('max'));
}

function bindFilters() {
  document.getElementById('type-filters').addEventListener('click', async event => {
    const button = event.target.closest('[data-type]');
    if (!button || button.disabled) return;

    const type = button.dataset.type;
    if (state.hiddenTypes.has(type)) {
      state.hiddenTypes.delete(type);
    } else {
      const onCount = document.querySelectorAll('#type-filters .is-on').length;
      if (onCount <= 1) return;
      state.hiddenTypes.add(type);
    }

    await repaint();
  });

  document.getElementById('genre-filters').addEventListener('click', async event => {
    if (event.target.closest('[data-genre-all]')) {
      state.genres.clear();
    } else {
      const button = event.target.closest('[data-genre]');
      if (!button) return;

      const genre = button.dataset.genre;
      state.genres.has(genre) ? state.genres.delete(genre) : state.genres.add(genre);
    }

    await repaint();
  });
}

function paintYearFill(meta) {
  const fill = document.getElementById('year-fill');
  if (!fill || meta.minYear === null) return;

  const range = yearRange(meta);
  const span = Math.max(meta.maxYear - meta.minYear, 1);
  const left = ((range.min - meta.minYear) / span) * 100;
  const right = ((range.max - meta.minYear) / span) * 100;

  fill.style.left = `${left}%`;
  fill.style.width = `${Math.max(0, right - left)}%`;
}

/* ==================== items ==================== */

const isFiltering = items => Boolean(
  state.query || state.genres.size || state.years
  || items.some(item => state.hiddenTypes.has(item.mediaType))
);

const canReorder = () => state.sort === 'custom' && !selecting && !filtering;

async function providerLabel(item, region) {
  if (item.mediaType === 'person') return '';
  const isMovie = item.mediaType === 'movie';
  const cached = await store.getCached(
    isMovie ? item.tmdbId : (item.showTmdbId || item.tmdbId),
    isMovie ? 'movie' : 'tv',
  );
  const names = (cached?.['watch/providers']?.results?.[region]?.flatrate || [])
    .map(provider => provider.provider_name);

  return names.length
    ? `On ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''} (${regionName(region)})`
    : '';
}

function quickActions(item) {
  return [
    { icon: 'more', label: `Actions for ${item.title}`, action: 'more' },
    { icon: 'trash', label: 'Remove from list', action: 'remove', danger: true },
    ...(item.noteText ? [{ icon: 'note', label: item.notes, action: 'note' }] : []),
  ];
}

function itemCard(item, { watched, provider }) {
  return card({
    href: `#${item.route}`,
    image: item.poster,
    title: item.title,
    sub: [getListItemMetaLabel(item), provider].filter(Boolean).map(escapeHtml).join('<br>'),
    rating: item.rating,
    badge: watched ? '✓ Watched' : '',
    rank: null,
    shape: item.mediaType === 'person' ? 'square' : item.isLandscape ? 'landscape' : 'portrait',
    id: item._id,
    className: 'lib-item',
    quick: quickActions(item),
    reveal: false,
  });
}

function itemRow(item, { watched, provider }) {
  const shape = item.mediaType === 'person' ? 'person' : item.isLandscape ? 'still' : 'poster';

  return `<li class="lib-item lib-row" data-card-id="${item._id}">
    <a class="lib-row__link" href="#${item.route}">
      <span class="lib-row__art lib-row__art--${shape}">
        ${item.poster ? `<img src="${item.poster}" alt="" loading="lazy">` : `<span class="noart">${escapeHtml(item.title.slice(0, 2))}</span>`}
      </span>
      <span class="lib-row__body">
        <span class="lib-row__title">${escapeHtml(item.title)}</span>
        <span class="lib-row__meta">${escapeHtml(getListItemMetaLabel(item))}${item.rating ? ` · ★ ${item.rating}` : ''}${watched ? ' · ✓ Watched' : ''}</span>
        ${provider ? `<span class="lib-row__meta">${escapeHtml(provider)}</span>` : ''}
        ${item.notes ? `<span class="lib-row__note clamp-2">${escapeHtml(item.notes)}</span>` : ''}
      </span>
    </a>
    <button type="button" class="icon-btn lib-row__more" data-card-action="more" data-card-id="${item._id}"
            aria-label="Actions for ${escapeHtml(item.title)}" aria-haspopup="menu">${icon('more')}</button>
  </li>`;
}

async function paintItems() {
  const list = await store.getList(listId);
  const container = document.getElementById('list-items');
  if (!list || !container) return;

  const current = ++paintToken;
  const items = await details(list.items);
  const watched = await watchedIds(list.items);
  const shown = sortItems(items.filter(matches));
  const region = isWatchlist && state.providers ? await getRegion() : '';
  const providers = await Promise.all(shown.map(item => (region ? providerLabel(item, region) : '')));
  if (current !== paintToken || !container.isConnected) return;

  visible = shown;
  filtering = isFiltering(items);
  paintSummary(list.items, watched, current);
  teardownSortable();

  if (shown.length === 0) {
    container.className = '';
    container.innerHTML = list.items.length === 0
      ? emptyState({
        title: 'Nothing here yet',
        text: 'Use “Add titles” to search TMDB and drop films, shows or people straight in.',
        iconName: 'lists',
      })
      : emptyState({ title: 'No matches', text: 'Loosen the filters or clear the search.', iconName: 'search' });
    return;
  }

  const asRows = state.layout === 'rows';
  const html = shown.map((item, index) => (asRows ? itemRow : itemCard)(item, {
    watched: watched.has(item._id),
    provider: providers[index],
  })).join('');

  container.className = `${asRows ? 'lib-rows' : 'grid lib-grid'} ${selecting ? 'is-selecting' : ''}`;
  container.innerHTML = asRows ? `<ul>${html}</ul>` : html;

  if (canReorder() && shown.length > 1) {
    const host = asRows ? container.firstElementChild : container;

    sortable = Sortable.create(host, {
      animation: 180,
      ghostClass: 'sortable-ghost',
      draggable: '.lib-item',
      delay: 180,
      delayOnTouchOnly: true,
      onEnd: async () => {
        const order = [...host.querySelectorAll('.lib-item')]
          .map(element => list.items.find(item => item._id === Number(element.dataset.cardId)))
          .filter(Boolean);

        await store.reorderList(listId, order);
        await paintItems();
      },
    });
  }

  if (selecting) {
    container.querySelectorAll('.lib-item').forEach(element => {
      const picked = selected.has(element.dataset.cardId);
      element.classList.toggle('is-picked', picked);
    });
  }

  enhance(container);
}

/* ==================== item actions ==================== */

async function onItemsClick(event) {
  if (selecting) {
    const element = event.target.closest('.lib-item');
    if (element) {
      event.preventDefault();
      toggleSelected(element);
    }
    return;
  }

  const button = event.target.closest('[data-card-action]');
  if (!button) return;
  event.preventDefault();

  const item = visible.find(entry => entry._id === Number(button.dataset.cardId));
  if (!item) return;

  if (button.dataset.cardAction === 'remove') await removeItem(item);
  else if (button.dataset.cardAction === 'note') openItemNote(item);
  else openItemMenu(button, item);
}

async function removeItem(item) {
  await store.removeListItemById(listId, item._id);
  showToast('Removed from list', 'info');
  await repaint();
}

async function markWatched(item) {
  const isEpisode = item.mediaType === 'episode';
  const showId = item.showTmdbId || item.tmdbId;
  const cached = await store.getCached(isEpisode ? showId : item.tmdbId, isEpisode ? 'tv' : 'movie');
  let episode = null;

  if (isEpisode) {
    try {
      const season = await tmdb.getSeason(showId, item.seasonNumber);
      episode = season?.episodes?.find(entry => entry.episode_number === item.episodeNumber);
    } catch { /* offline: log with the list's own title */ }
  }

  await recordWatch({
    mediaType: item.mediaType,
    tmdbId: isEpisode ? episode?.id || 0 : item.tmdbId,
    title: isEpisode ? episode?.name || item.title : item.title,
    posterPath: cached?.poster_path || item.posterPath || '',
    showTmdbId: showId,
    showTitle: cached?.name || '',
    seasonNumber: item.seasonNumber,
    episodeNumber: item.episodeNumber,
    stillPath: episode?.still_path || '',
  }, undefined, { onDone: paintItems });
}

/** Keyboard- and touch-friendly alternative to dragging. */
async function moveItem(item, by) {
  const index = visible.findIndex(entry => entry._id === item._id);
  const target = visible[index + by];
  if (!target) return;

  await store.moveListItemTo(listId, item._id, target.position);
  await paintItems();
  document.querySelector(`#list-items [data-card-action="more"][data-card-id="${item._id}"]`)?.focus();
}

function openItemMenu(anchor, item) {
  const index = visible.findIndex(entry => entry._id === item._id);
  const reorder = canReorder();

  openMenu(anchor, [
    (item.mediaType === 'movie' || item.mediaType === 'episode')
      && { label: 'Mark watched', icon: 'check', run: () => markWatched(item) },
    { label: 'Open', icon: 'arrowRight', run: () => navigate(item.route) },
    reorder && index > 0 && { label: 'Move earlier', icon: 'chevLeft', run: () => moveItem(item, -1) },
    reorder && index < visible.length - 1 && { label: 'Move later', icon: 'chevRight', run: () => moveItem(item, 1) },
    {
      label: 'Add to another list',
      icon: 'plus',
      run: () => openListPicker({
        tmdbId: item.tmdbId,
        mediaType: item.mediaType,
        title: item.title,
        posterPath: item.posterPath,
        profilePath: item.profilePath,
        seasonNumber: item.seasonNumber,
        episodeNumber: item.episodeNumber,
        showTmdbId: item.showTmdbId,
      }, { onDone: repaint }),
    },
    { label: item.notes ? 'Edit note' : 'Add a note', icon: 'note', run: () => openItemNote(item) },
    'separator',
    { label: 'Remove from list', icon: 'trash', danger: true, run: () => removeItem(item) },
  ], { label: item.title });
}

function openItemNote(item) {
  const overlay = showModal(
    'Note',
    `<textarea class="textarea" id="note-text" aria-label="Note" autofocus>${escapeHtml(item.notes || '')}</textarea>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-save-note>Save</button>`
  );

  overlay.querySelector('[data-save-note]').addEventListener('click', async () => {
    await store.updateListItemNoteById(item._id, overlay.querySelector('#note-text').value);
    hideModal();
    showToast('Note saved', 'success');
    await paintItems();
  });
}

/* ==================== list actions ==================== */

function openPageMenu(event) {
  openMenu(event.currentTarget, [
    { label: 'Edit details', icon: 'edit', run: openEditList },
    isWatchlist && {
      label: 'Show where to watch',
      icon: 'tv',
      checked: state.providers,
      run: async () => {
        state.providers = !state.providers;
        await paintItems();
        if (state.providers) showToast('Uses saved availability; open a title to refresh it', 'info');
      },
    },
    !isWatchlist && 'separator',
    !isWatchlist && { label: 'Delete list', icon: 'trash', danger: true, run: deleteThisList },
  ], { label: 'List actions' });
}

async function openEditList() {
  const list = await store.getList(listId);

  const overlay = showModal(
    'Edit list',
    `<div class="field">
       <label class="label" for="edit-name">Name</label>
       <input class="input" id="edit-name" value="${escapeHtml(list.name)}">
     </div>
     <div class="field" style="margin:0">
       <label class="label" for="edit-desc">Description</label>
       <textarea class="textarea" id="edit-desc">${escapeHtml(list.description || '')}</textarea>
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-save>Save</button>`
  );

  overlay.querySelector('[data-save]').addEventListener('click', async () => {
    const name = overlay.querySelector('#edit-name').value.trim();
    if (!name) { showToast('Give the list a name', 'error'); return; }

    await store.updateList(listId, { name, description: overlay.querySelector('#edit-desc').value.trim() });
    hideModal();
    showToast('List updated', 'success');
    await refreshRoute({ preserveScroll: true });
  });
}

async function deleteThisList() {
  const ok = await confirmModal({
    title: 'Delete this list?',
    message: 'The list goes away. The titles inside stay in your history and other lists.',
    confirmLabel: 'Delete list',
    danger: true,
  });

  if (!ok) return;

  exitSelectMode(false);
  teardownSortable();
  await store.deleteList(listId);
  saved.delete(listId);
  showToast('List deleted', 'info');
  navigate('/lists');
}

/* ==================== add items ==================== */

async function openAddItems() {
  const list = await store.getList(listId);
  const existing = new Set((list?.items || []).map(item => `${item.mediaType}_${item.tmdbId}`));

  const overlay = showModal(
    'Add to this list',
    `<div class="field">
       <input type="search" class="input" id="add-search" placeholder="Search films, shows and people…"
              aria-label="Search TMDB" autofocus>
     </div>
     <div id="add-results" style="min-height:220px">
       <p class="muted" style="text-align:center;padding:40px 0;font-size:var(--type-meta)">
         Type at least two characters. Every result comes straight from TMDB.
       </p>
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Done</button>`,
    { size: 'wide' }
  );

  const input = overlay.querySelector('#add-search');
  const results = overlay.querySelector('#add-results');
  const cache = new Map();
  let token = 0;

  const paint = (items, term) => {
    cache.clear();
    for (const item of items) cache.set(`${item.media_type}_${item.id}`, item);

    if (term.length < 2) return;

    if (items.length === 0) {
      results.innerHTML = `<p class="muted" style="text-align:center;padding:40px 0">No results for “${escapeHtml(term)}”.</p>`;
      return;
    }

    results.innerHTML = items.slice(0, 12).map(item => {
      const key = `${item.media_type}_${item.id}`;
      const isPerson = item.media_type === 'person';
      const title = item.title || item.name || 'Untitled';
      const year = getFilterYear(item.release_date || item.first_air_date);

      const art = isPerson
        ? (item.profile_path ? tmdb.IMG.profile(item.profile_path, 'w185') : null)
        : (item.poster_path ? tmdb.IMG.posterThumb(item.poster_path) : null);

      return `<button type="button" class="row" style="width:100%;text-align:left"
                      data-add="${key}" ${existing.has(key) ? 'disabled' : ''}>
        <span class="row__art ${isPerson ? 'row__art--round' : ''}">
          ${art ? `<img src="${art}" alt="" loading="lazy">` : '<span class="noart">?</span>'}
        </span>
        <span class="row__body">
          <span class="row__title">${escapeHtml(title)}</span>
          <span class="row__meta">
            <span class="badge badge--${item.media_type}">${item.media_type}</span>
            ${year || (isPerson ? escapeHtml(item.known_for_department || '') : '')}
            ${item.vote_average ? `· ★ ${item.vote_average.toFixed(1)}` : ''}
          </span>
        </span>
        <span class="badge ${existing.has(key) ? 'badge--watched' : ''}" data-add-state>
          ${existing.has(key) ? 'Added' : 'Add'}
        </span>
      </button>`;
    }).join('');

    results.querySelectorAll('[data-add]').forEach(button => {
      button.addEventListener('click', async () => {
        const key = button.dataset.add;
        const result = cache.get(key);
        if (!result) return;

        const mediaType = result.media_type;
        const tmdbId = Number(result.id);

        if (!await store.getCached(tmdbId, mediaType)) {
          await store.setCache(tmdbId, mediaType, result);
        }

        await store.addToList(listId, {
          tmdbId,
          mediaType,
          title: result.title || result.name || '',
        });

        existing.add(key);
        button.disabled = true;
        const badge = button.querySelector('[data-add-state]');
        badge.textContent = 'Added';
        badge.classList.add('badge--watched');

        showToast('Added to list', 'success', 1600);
        await repaint();
      });
    });
  };

  const search = debounce(async raw => {
    const term = raw.trim();
    token += 1;
    const current = token;

    if (term.length < 2) { paint([], term); return; }

    results.innerHTML = '<div class="loading"><span class="spinner"></span> Searching TMDB…</div>';

    try {
      const items = await tmdb.searchMulti(term);
      if (current !== token) return;
      paint(items, term);
    } catch {
      if (current !== token) return;
      results.innerHTML = '<p class="muted" style="text-align:center;padding:40px 0">Search failed. Try again.</p>';
    }
  }, 280);

  input?.addEventListener('input', () => search(input.value));
}

/* ==================== selection mode ==================== */

function toggleSelectMode() {
  if (selecting) exitSelectMode();
  else enterSelectMode();
}

async function enterSelectMode() {
  selecting = true;
  selected.clear();

  const button = document.getElementById('toggle-select');
  if (button) {
    button.innerHTML = `${icon('close')} Cancel`;
    button.classList.add('is-on');
  }

  await paintItems();
  paintSelectBar();
}

function removeSelectBar() {
  document.getElementById('select-bar')?.remove();
}

function exitSelectMode(repaintItems = true) {
  selecting = false;
  selected.clear();

  const button = document.getElementById('toggle-select');
  if (button) {
    button.innerHTML = `${icon('checkCircle')} Select`;
    button.classList.remove('is-on');
  }

  removeSelectBar();
  // Repainting restores drag-and-drop, which selection mode switches off.
  if (repaintItems) paintItems();
}

function toggleSelected(element) {
  const id = element.dataset.cardId;

  if (selected.has(id)) selected.delete(id);
  else selected.add(id);
  element.classList.toggle('is-picked', selected.has(id));

  paintSelectBar();
}

function paintSelectBar() {
  removeSelectBar();
  if (!selecting) return;

  const bar = document.createElement('div');
  bar.className = 'select-bar';
  bar.id = 'select-bar';
  const off = selected.size ? '' : 'disabled';
  bar.innerHTML = `
    <span class="select-bar__count" role="status">${plural(selected.size, 'item')} selected</span>
    <button type="button" class="btn btn--sm" data-select-all>Select all</button>
    <button type="button" class="btn btn--sm" data-bulk="copy" ${off}>Copy to…</button>
    <button type="button" class="btn btn--sm btn--primary" data-bulk="move" ${off}>Move to…</button>
    <button type="button" class="btn btn--sm btn--danger" data-bulk-remove ${off}>Remove</button>
    <button type="button" class="btn btn--sm btn--ghost" data-select-cancel aria-label="Cancel selection">${icon('close')}</button>`;

  document.body.appendChild(bar);

  bar.querySelector('[data-select-cancel]').addEventListener('click', () => exitSelectMode());

  bar.querySelector('[data-select-all]').addEventListener('click', () => {
    document.querySelectorAll('#list-items .lib-item').forEach(element => {
      selected.add(element.dataset.cardId);
      element.classList.add('is-picked');
    });

    paintSelectBar();
  });

  bar.querySelectorAll('[data-bulk]').forEach(button => {
    button.addEventListener('click', () => openBulkModal(button.dataset.bulk));
  });

  bar.querySelector('[data-bulk-remove]').addEventListener('click', async () => {
    const ok = await confirmModal({
      title: `Remove ${plural(selected.size, 'item')}?`,
      message: 'They leave this list only.',
      confirmLabel: 'Remove',
      danger: true,
    });

    if (!ok) return;

    for (const id of selected) await store.removeListItemById(listId, Number(id));

    showToast('Removed', 'info');
    exitSelectMode(false);
    await repaint();
  });
}

async function openBulkModal(mode) {
  const lists = await store.getLists();
  const others = lists.filter(list => list.id !== listId);

  if (others.length === 0) {
    showToast('Create another list first', 'info');
    return;
  }

  const verb = mode === 'move' ? 'Move' : 'Copy';

  const overlay = showModal(
    `${verb} ${plural(selected.size, 'item')} to…`,
    others.map(list => `<button type="button" class="row" style="width:100%;text-align:left" data-target="${list.id}">
      <span class="row__body">
        <span class="row__title">${escapeHtml(list.name)}</span>
        <span class="row__meta">${plural(list.items.length, 'item')}</span>
      </span>
      ${icon('arrowRight')}
    </button>`).join(''),
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>`
  );

  overlay.querySelectorAll('[data-target]').forEach(button => {
    button.addEventListener('click', async () => {
      const ids = [...selected];

      const moved = mode === 'move'
        ? await store.moveItemsToList(listId, ids, button.dataset.target)
        : await store.copyItemsToList(listId, ids, button.dataset.target);

      hideModal();
      showToast(`${mode === 'move' ? 'Moved' : 'Copied'} ${plural(moved, 'item')}`, 'success');
      exitSelectMode(false);
      await repaint();
    });
  });
}

/* ==================== plumbing ==================== */

function teardownSortable() {
  sortable?.destroy();
  sortable = null;
}
