import Sortable from 'sortablejs';
import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { formatRuntimeSmart, escapeHtml, debounce, plural } from '../core/utils.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { card, emptyState, stat } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { enhance } from '../ui/motion.js';
import { navigate } from '../core/router.js';
import { buildListItemDetail, getFilterYear, getListItemMetaLabel } from '../core/list-items.js';

const TYPES = ['movie', 'tv', 'season', 'episode', 'person'];
const TYPE_LABELS = {
  movie: 'Films', tv: 'Shows', season: 'Seasons', episode: 'Episodes', person: 'People',
};
const SORTS = [
  { value: 'custom', label: 'Custom order' },
  { value: 'rating', label: 'Rating, high to low' },
  { value: 'alpha', label: 'Title A–Z' },
  { value: 'year', label: 'Newest first' },
];

let listId = null;
let query = '';
let sortMode = 'custom';
let activeGenres = new Set();
let activeTypes = new Set(TYPES);
let yearRange = { min: null, max: null };
let yearBounds = { min: null, max: null };
let keepStateOnInit = false;
let sortable = null;
let selecting = false;
let selected = new Set();

export async function render(params) {
  const list = await store.getList(params.id);

  if (!list) {
    return `<div class="page">${emptyState({
      title: 'List not found',
      iconName: 'lists',
      action: '<a class="btn btn--primary" href="#/lists">Back to lists</a>',
    })}</div>`;
  }

  const summary = await summarise(list);

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <div class="hero__crumbs"><a href="#/lists">Lists</a><i>›</i></div>
        <h1 class="page-title">${escapeHtml(list.name)}</h1>
        ${list.description ? `<p class="page-sub">${escapeHtml(list.description)}</p>` : ''}
      </div>
      <div class="btn-row">
        <button class="btn btn--sm" id="toggle-select">${icon('checkCircle')} Select</button>
        <button class="btn btn--sm btn--primary" id="add-items">${icon('plus')} Add items</button>
        <button class="btn btn--sm" id="edit-list">${icon('edit')} Edit</button>
        ${list.isDefault ? '' : `<button class="btn btn--sm btn--danger" id="delete-list">${icon('trash')} Delete</button>`}
      </div>
    </div>

    <div class="stat-grid" data-reveal>
      ${stat({ label: 'Items', value: list.items.length, count: list.items.length, tone: 'accent' })}
      ${stat({ label: 'Runtime', value: formatRuntimeSmart(summary.runtime), sub: 'if you watched it all', tone: 'iris' })}
      ${stat({
        label: 'Completed',
        value: `${summary.percent}%`,
        sub: `${summary.watched} of ${summary.trackable} watched`,
        tone: 'mint',
      })}
    </div>

    <div class="toolbar" data-reveal>
      <input type="search" class="input toolbar__grow" id="list-search"
             placeholder="Search inside this list…" aria-label="Search list">
      <select class="select" id="list-sort" aria-label="Sort">
        ${SORTS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
      </select>
      <button class="btn btn--sm toolbar__spacer" id="toggle-filters">${icon('filter')} Filters</button>
    </div>

    <div class="panel" id="filter-panel" data-reveal hidden style="margin-bottom:22px">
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

    <div class="grid" id="list-items"></div>
  </div>`;
}

export async function init(params) {
  const sameList = params.id === listId;
  listId = params.id;

  if (!keepStateOnInit || !sameList) resetState();
  keepStateOnInit = false;

  await paintFilters();
  syncInputs();
  await paintItems();

  document.getElementById('list-search')?.addEventListener('input', debounce(async event => {
    query = event.target.value.trim().toLowerCase();
    await paintItems();
  }, 180));

  document.getElementById('list-sort')?.addEventListener('change', async event => {
    sortMode = event.target.value;
    await paintItems();
  });

  document.getElementById('toggle-filters')?.addEventListener('click', event => {
    const panel = document.getElementById('filter-panel');
    if (!panel) return;

    panel.hidden = !panel.hidden;
    event.currentTarget.classList.toggle('is-on', !panel.hidden);
  });

  document.getElementById('add-items')?.addEventListener('click', openAddItems);
  document.getElementById('toggle-select')?.addEventListener('click', toggleSelectMode);

  document.getElementById('delete-list')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: 'Delete this list?',
      message: 'The list goes away. The titles inside stay in your history and other lists.',
      confirmLabel: 'Delete list',
      danger: true,
    });

    if (!ok) return;

    exitSelectMode();
    teardownSortable();
    await store.deleteList(listId);
    showToast('List deleted', 'info');
    navigate('/lists');
  });

  document.getElementById('edit-list')?.addEventListener('click', async () => {
    const list = await store.getList(listId);

    showModal(
      'Edit list',
      `<div class="field">
         <label class="label" for="edit-name">Name</label>
         <input class="input" id="edit-name" value="${escapeHtml(list.name)}">
       </div>
       <div class="field" style="margin:0">
         <label class="label" for="edit-desc">Description</label>
         <textarea class="textarea" id="edit-desc">${escapeHtml(list.description)}</textarea>
       </div>`,
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-save>Save</button>`
    );

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-save]')?.addEventListener('click', async () => {
      await store.updateList(listId, {
        name: document.getElementById('edit-name').value.trim(),
        description: document.getElementById('edit-desc').value.trim(),
      });

      hideModal();
      showToast('List updated', 'success');
      await refreshPage();
    });
  });
}

/* ==================== state ==================== */

function resetState() {
  query = '';
  sortMode = 'custom';
  activeGenres = new Set();
  activeTypes = new Set(TYPES);
  yearRange = { min: null, max: null };
  exitSelectMode();
}

function syncInputs() {
  const search = document.getElementById('list-search');
  const sort = document.getElementById('list-sort');
  if (search) search.value = query;
  if (sort) sort.value = sortMode;
}

async function details(items) {
  const out = [];
  for (const item of items) out.push(await buildListItemDetail(item));
  return out;
}

function filterMeta(items) {
  const years = [...new Set(items.map(item => item.filterYearNumber).filter(Number.isFinite))]
    .sort((a, b) => a - b);

  return {
    types: [...new Set(items.map(item => item.mediaType))],
    genres: [...new Set(items.flatMap(item => item.filterGenres))].sort((a, b) => a.localeCompare(b)),
    minYear: years[0] ?? null,
    maxYear: years[years.length - 1] ?? null,
  };
}

function normalise(meta) {
  yearBounds = { min: meta.minYear, max: meta.maxYear };
  activeGenres = new Set([...activeGenres].filter(genre => meta.genres.includes(genre)));

  const chosen = meta.types.filter(type => activeTypes.has(type));
  activeTypes = new Set(meta.types.length ? (chosen.length ? chosen : meta.types) : []);

  if (meta.minYear === null) {
    yearRange = { min: null, max: null };
  } else if (yearRange.min === null) {
    yearRange = { min: meta.minYear, max: meta.maxYear };
  } else {
    const min = Math.max(meta.minYear, Math.min(yearRange.min, meta.maxYear));
    const max = Math.max(meta.minYear, Math.min(yearRange.max, meta.maxYear));
    yearRange = { min: Math.min(min, max), max: Math.max(min, max) };
  }
}

/* ==================== filters ==================== */

async function paintFilters() {
  const list = await store.getList(listId);
  if (!list) return;

  const items = await details(list.items);
  const meta = filterMeta(items);
  normalise(meta);

  const yearHost = document.getElementById('year-filter');
  const typeHost = document.getElementById('type-filters');
  const genreHost = document.getElementById('genre-filters');
  if (!yearHost || !typeHost || !genreHost) return;

  yearHost.innerHTML = meta.minYear === null
    ? '<p class="muted" style="font-size:12.5px">No year data</p>'
    : `<div class="dual-range">
        <span class="dual-range__track"></span>
        <span class="dual-range__fill" id="year-fill"></span>
        <input type="range" id="year-min" min="${meta.minYear}" max="${meta.maxYear}" value="${yearRange.min}">
        <input type="range" id="year-max" min="${meta.minYear}" max="${meta.maxYear}" value="${yearRange.max}">
      </div>
      <div class="dual-range__ends">
        <span>${meta.minYear}</span>
        <span id="year-label">${yearRange.min} – ${yearRange.max}</span>
        <span>${meta.maxYear}</span>
      </div>`;

  typeHost.innerHTML = TYPES.map(type => {
    const available = meta.types.includes(type);
    return `<button type="button" class="chip ${available && activeTypes.has(type) ? 'is-on' : ''}"
                    data-type="${type}" ${available ? '' : 'disabled'}>${TYPE_LABELS[type]}</button>`;
  }).join('');

  genreHost.innerHTML = meta.genres.length
    ? `<button type="button" class="pill ${activeGenres.size === 0 ? 'is-in' : ''}" data-genre-all>All</button>
       ${meta.genres.map(genre =>
        `<button type="button" class="pill ${activeGenres.has(genre) ? 'is-in' : ''}"
                 data-genre="${escapeHtml(genre)}">${escapeHtml(genre)}</button>`).join('')}`
    : '<p class="muted" style="font-size:12.5px">No genre data</p>';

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
    yearRange = { min, max };

    document.getElementById('year-label').textContent = `${min} – ${max}`;
    paintYearFill(meta);
    await paintItems();
  };

  minInput?.addEventListener('input', () => applyYear('min'));
  maxInput?.addEventListener('input', () => applyYear('max'));

  // These two hosts survive re-renders, so delegate exactly once.
  if (!typeHost.dataset.bound) {
    typeHost.dataset.bound = '1';

    typeHost.addEventListener('click', async event => {
      const button = event.target.closest('[data-type]');
      if (!button || button.disabled) return;

      const type = button.dataset.type;
      const available = [...activeTypes];

      if (activeTypes.has(type)) {
        if (available.length === 1) return;
        activeTypes.delete(type);
      } else {
        activeTypes.add(type);
      }

      await paintFilters();
      await paintItems();
    });
  }

  if (!genreHost.dataset.bound) {
    genreHost.dataset.bound = '1';

    genreHost.addEventListener('click', async event => {
      if (event.target.closest('[data-genre-all]')) {
        activeGenres.clear();
      } else {
        const button = event.target.closest('[data-genre]');
        if (!button) return;

        const genre = button.dataset.genre;
        activeGenres.has(genre) ? activeGenres.delete(genre) : activeGenres.add(genre);
      }

      await paintFilters();
      await paintItems();
    });
  }
}

function paintYearFill(meta) {
  const fill = document.getElementById('year-fill');
  if (!fill || meta.minYear === null) return;

  const span = Math.max(meta.maxYear - meta.minYear, 1);
  const left = ((yearRange.min - meta.minYear) / span) * 100;
  const right = ((yearRange.max - meta.minYear) / span) * 100;

  fill.style.left = `${left}%`;
  fill.style.width = `${Math.max(0, right - left)}%`;
}

function matches(item) {
  if (query && !item.searchText.includes(query)) return false;
  if (!activeTypes.has(item.mediaType)) return false;
  if (activeGenres.size > 0 && !item.filterGenres.some(genre => activeGenres.has(genre))) return false;

  if (yearRange.min !== null) {
    const narrowed = yearBounds.min !== null
      && (yearRange.min !== yearBounds.min || yearRange.max !== yearBounds.max);

    if (item.filterYearNumber === null) return !narrowed;
    if (item.filterYearNumber < yearRange.min || item.filterYearNumber > yearRange.max) return false;
  }

  return true;
}

function sortItems(items) {
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  const sorted = [...items];

  if (sortMode === 'rating') {
    sorted.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b));
  } else if (sortMode === 'alpha') {
    sorted.sort((a, b) => byTitle(a, b) || a.position - b.position);
  } else if (sortMode === 'year') {
    sorted.sort((a, b) => (b.filterYearNumber ?? -1) - (a.filterYearNumber ?? -1) || byTitle(a, b));
  } else {
    sorted.sort((a, b) => a.position - b.position);
  }

  return sorted;
}

/* ==================== items ==================== */

async function paintItems() {
  const list = await store.getList(listId);
  const container = document.getElementById('list-items');
  if (!list || !container) return;

  const items = await details(list.items);
  const meta = filterMeta(items);

  const filtering = Boolean(
    query
    || meta.types.some(type => !activeTypes.has(type))
    || activeGenres.size > 0
    || (meta.minYear !== null && (yearRange.min !== meta.minYear || yearRange.max !== meta.maxYear))
  );

  const visible = sortItems(items.filter(matches));
  const canReorder = sortMode === 'custom' && !filtering && !selecting;

  teardownSortable();

  if (visible.length === 0) {
    container.className = '';
    container.innerHTML = list.items.length === 0
      ? emptyState({
        title: 'Nothing here yet',
        text: 'Use “Add items” to search TMDB and drop films, shows or people straight in.',
        iconName: 'lists',
      })
      : emptyState({ title: 'No matches', text: 'Loosen the filters or clear the search.', iconName: 'search' });
    return;
  }

  container.className = `grid ${selecting ? 'is-selecting' : ''}`;
  container.innerHTML = visible.map(item => card({
    href: `#${item.route}`,
    image: item.poster,
    title: item.title,
    sub: escapeHtml(getListItemMetaLabel(item)),
    rating: item.rating,
    rank: canReorder ? item.position : null,
    shape: item.isLandscape ? 'landscape' : 'portrait',
    hover: true,
    id: item._id,
    tilt: !selecting,
    quick: [
      { icon: 'note', label: item.noteText || 'Add a note', action: 'note' },
      { icon: 'trash', label: 'Remove from list', action: 'remove', danger: true },
    ],
  })).join('');

  if (canReorder && visible.length > 1) {
    sortable = Sortable.create(container, {
      animation: 180,
      ghostClass: 'sortable-ghost',
      draggable: '.card',
      onEnd: async () => {
        const order = [...container.querySelectorAll('.card')]
          .map(element => list.items.find(item => item._id === Number(element.dataset.cardId)))
          .filter(Boolean);

        await store.reorderList(listId, order);
        await paintItems();
      },
    });
  }

  container.querySelectorAll('[data-card-action="remove"]').forEach(button => {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();

      await store.removeListItemById(listId, Number(button.dataset.cardId));
      showToast('Removed from list', 'info');
      await refreshPage();
    });
  });

  container.querySelectorAll('[data-card-action="note"]').forEach(button => {
    button.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();

      const itemId = Number(button.dataset.cardId);
      const current = await store.getList(listId);
      const item = current.items.find(row => row._id === itemId);

      showModal(
        'Note',
        `<textarea class="textarea" id="note-text" autofocus>${escapeHtml(item?.notes || '')}</textarea>`,
        `<button class="btn" data-modal-cancel>Cancel</button>
         <button class="btn btn--primary" data-save-note>Save</button>`
      );

      document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
      document.querySelector('[data-save-note]')?.addEventListener('click', async () => {
        await store.updateListItemNoteById(itemId, document.getElementById('note-text').value);
        hideModal();
        showToast('Note saved', 'success');
        await paintItems();
      });
    });
  });

  if (selecting) {
    container.querySelectorAll('.card').forEach(element => {
      if (selected.has(element.dataset.cardId)) element.classList.add('is-picked');
      element.addEventListener('click', onSelectClick);
    });
  }

  enhance(container);
}

async function summarise(list) {
  const history = await store.getHistory();
  let runtime = 0;
  let watched = 0;
  let trackable = 0;

  for (const item of list.items) {
    if (item.mediaType === 'person') continue;
    trackable++;

    if (item.mediaType === 'episode') {
      runtime += 45;
    } else if (item.mediaType === 'season') {
      runtime += await store.getSeasonRuntimeMinutes(item.showTmdbId || item.tmdbId, item.seasonNumber);
    } else if (item.mediaType === 'tv') {
      runtime += await store.getTvTotalRuntimeMinutes(item.tmdbId);
    } else {
      const cached = await store.getCached(item.tmdbId, item.mediaType);
      runtime += cached?.runtime || 120;
    }

    const seen = item.mediaType === 'episode'
      ? history.some(entry =>
        entry.showTmdbId == (item.showTmdbId || item.tmdbId)
        && entry.seasonNumber === item.seasonNumber
        && entry.episodeNumber === item.episodeNumber)
      : history.some(entry => entry.tmdbId == item.tmdbId);

    if (seen) watched++;
  }

  return {
    runtime,
    watched,
    trackable,
    percent: trackable > 0 ? Math.round((watched / trackable) * 100) : 0,
  };
}

/* ==================== add items ==================== */

async function openAddItems() {
  const list = await store.getList(listId);
  const existing = new Set((list?.items || []).map(item => `${item.mediaType}_${item.tmdbId}`));

  const overlay = showModal(
    'Add to this list',
    `<div class="field">
       <input class="input" id="add-search" placeholder="Search films, shows and people…" autofocus>
     </div>
     <div id="add-results" style="min-height:220px">
       <p class="muted" style="text-align:center;padding:40px 0;font-size:13px">
         Type at least two characters. Every result comes straight from TMDB.
       </p>
     </div>`,
    `<button class="btn" data-modal-cancel>Done</button>`,
    { size: 'wide' }
  );

  overlay.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());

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
        <span class="badge ${existing.has(key) ? 'badge--watched' : ''}">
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
        button.querySelector('.badge:last-child').textContent = 'Added';
        button.querySelector('.badge:last-child').classList.add('badge--watched');

        showToast('Added to list', 'success', 1600);
        keepStateOnInit = true;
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

  overlay.querySelector('[data-modal-close]')?.addEventListener('click', () => refreshPage());
  overlay.querySelector('[data-modal-cancel]')?.addEventListener('click', () => refreshPage());
}

/* ==================== selection mode ==================== */

function toggleSelectMode() {
  selecting ? exitSelectMode() : enterSelectMode();
}

function enterSelectMode() {
  selecting = true;
  selected.clear();

  const button = document.getElementById('toggle-select');
  if (button) {
    button.innerHTML = `${icon('close')} Cancel`;
    button.classList.add('is-on');
  }

  paintItems().then(paintSelectBar);
}

function exitSelectMode() {
  selecting = false;
  selected.clear();

  const button = document.getElementById('toggle-select');
  if (button) {
    button.innerHTML = `${icon('checkCircle')} Select`;
    button.classList.remove('is-on');
  }

  document.getElementById('select-bar')?.remove();
  document.getElementById('list-items')?.classList.remove('is-selecting');
  document.querySelectorAll('.card.is-picked').forEach(element => element.classList.remove('is-picked'));
}

function onSelectClick(event) {
  event.preventDefault();
  event.stopPropagation();

  const element = event.currentTarget;
  const id = element.dataset.cardId;

  if (selected.has(id)) {
    selected.delete(id);
    element.classList.remove('is-picked');
  } else {
    selected.add(id);
    element.classList.add('is-picked');
  }

  paintSelectBar();
}

function paintSelectBar() {
  document.getElementById('select-bar')?.remove();
  if (!selecting) return;

  const bar = document.createElement('div');
  bar.className = 'select-bar';
  bar.id = 'select-bar';
  bar.innerHTML = `
    <span class="select-bar__count">${plural(selected.size, 'item')} selected</span>
    <button class="btn btn--sm" data-select-all>Select all</button>
    <button class="btn btn--sm" data-bulk="copy" ${selected.size ? '' : 'disabled'}>Copy to…</button>
    <button class="btn btn--sm btn--primary" data-bulk="move" ${selected.size ? '' : 'disabled'}>Move to…</button>
    <button class="btn btn--sm btn--danger" data-bulk-remove ${selected.size ? '' : 'disabled'}>Remove</button>
    <button class="btn btn--sm btn--ghost" data-select-cancel>${icon('close')}</button>`;

  document.body.appendChild(bar);

  bar.querySelector('[data-select-cancel]')?.addEventListener('click', exitSelectMode);

  bar.querySelector('[data-select-all]')?.addEventListener('click', () => {
    document.querySelectorAll('#list-items .card').forEach(element => {
      selected.add(element.dataset.cardId);
      element.classList.add('is-picked');
    });

    paintSelectBar();
  });

  bar.querySelectorAll('[data-bulk]').forEach(button => {
    button.addEventListener('click', () => openBulkModal(button.dataset.bulk));
  });

  bar.querySelector('[data-bulk-remove]')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: `Remove ${plural(selected.size, 'item')}?`,
      message: 'They leave this list only.',
      confirmLabel: 'Remove',
      danger: true,
    });

    if (!ok) return;

    for (const id of selected) await store.removeListItemById(listId, Number(id));

    showToast('Removed', 'info');
    exitSelectMode();
    await refreshPage();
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
    `<button class="btn" data-modal-cancel>Cancel</button>`
  );

  overlay.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());

  overlay.querySelectorAll('[data-target]').forEach(button => {
    button.addEventListener('click', async () => {
      const ids = [...selected];

      const moved = mode === 'move'
        ? await store.moveItemsToList(listId, ids, button.dataset.target)
        : await store.copyItemsToList(listId, ids, button.dataset.target);

      hideModal();
      showToast(`${mode === 'move' ? 'Moved' : 'Copied'} ${plural(moved, 'item')}`, 'success');
      exitSelectMode();
      await refreshPage();
    });
  });
}

/* ==================== plumbing ==================== */

function teardownSortable() {
  sortable?.destroy();
  sortable = null;
}

async function refreshPage() {
  keepStateOnInit = true;
  teardownSortable();

  const main = document.querySelector('.main');
  if (!main) { keepStateOnInit = false; return; }

  main.innerHTML = await render({ id: listId });
  await init({ id: listId });
  enhance(main);
}
