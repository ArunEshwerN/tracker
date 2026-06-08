import Sortable from 'sortablejs';
import * as store from '../store.js';
import * as api from '../api.js';
import { formatRuntimeSmart, escapeHtml, debounce } from '../utils.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { navigate } from '../router.js';
import { buildListItemDetail, getFilterYear } from '../list-items.js';

const MEDIA_TYPE_FILTERS = ['movie', 'tv', 'season', 'episode', 'person'];
const MEDIA_TYPE_LABELS = {
  movie: 'Movies',
  tv: 'TV Shows',
  season: 'TV Seasons',
  episode: 'TV Episodes',
  person: 'People',
};
const SORT_OPTIONS = [
  { value: 'custom', label: 'Custom Order' },
  { value: 'rating', label: 'Rating High-Low' },
  { value: 'alpha', label: 'Title A-Z' },
];

let listId = null;
let searchQ = '';
let sortMode = 'custom';
let activeGenres = new Set();
let activeTypes = new Set(MEDIA_TYPE_FILTERS);
let yearRange = { min: null, max: null };
let availableYearBounds = { min: null, max: null };
let preserveStateOnNextInit = false;
let listSortable = null;
let selectionMode = false;
let selectedItems = new Set();

export async function render(params) {
  const currentListId = params.id;
  const list = await store.getList(currentListId);
  if (!list) return `<div class="page"><div class="empty-state"><div class="empty-state__title">List not found</div><a href="#/lists" class="btn">← Back</a></div></div>`;

  const summary = await getListSummary(list);

  return `<div class="page">
    <div class="section__header" style="margin-bottom:4px">
      <h1 class="page-title"><a href="#/lists" style="color:var(--text-muted)">Lists</a> / ${escapeHtml(list.name)}</h1>
      <div class="btn-group"><button class="btn btn--sm btn--primary" id="add-list-item">+ Add Items</button><button class="btn btn--sm" id="toggle-select">${selectionMode ? '✓ Done' : '☐ Select'}</button><button class="btn btn--sm" id="edit-list">Edit</button>${!list.isDefault ? `<button class="btn btn--sm btn--danger" id="delete-list">Delete</button>` : ''}</div>
    </div>
    <div class="stats-row" style="margin-bottom:16px">
      <div class="stat-card"><div class="stat-card__label">Items</div><div class="stat-card__value">${list.items.length}</div></div>
      <div class="stat-card"><div class="stat-card__label">Runtime</div><div class="stat-card__value">${formatRuntimeSmart(summary.totalRuntime)}</div></div>
      <div class="stat-card stat-card--green"><div class="stat-card__label">Completed</div><div class="stat-card__value">${summary.pctComplete}%</div>
        <div class="progress-bar progress-bar--green" style="margin-top:6px"><div class="progress-bar__fill" style="width:${summary.pctComplete}%"></div></div></div>
    </div>
    <div class="filters-bar">
      <input type="text" class="form-input" id="list-search" placeholder="Search in list...">
      <select class="form-select" id="list-sort" style="width:180px">
        ${SORT_OPTIONS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
      </select>
    </div>
    <div class="list-filter-group">
      <div class="list-filter-group__label">Year Range</div>
      <div id="list-year-filter"></div>
    </div>
    <div class="list-filter-group">
      <div class="list-filter-group__label">Type</div>
      <div class="list-filter-chips" id="list-type-filters"></div>
    </div>
    <div class="list-filter-group">
      <div class="list-filter-group__label">Genres</div>
      <div class="list-filter-chips" id="list-genre-filters"></div>
    </div>
    <div class="list-poster-grid" id="list-items"></div>
    <div class="list-selection-bar" id="selection-bar" style="display:none"></div>
  </div>`;
}

export async function init(params) {
  const isSameList = params.id === listId;
  listId = params.id;

  if (!preserveStateOnNextInit || !isSameList) resetListState();
  preserveStateOnNextInit = false;

  await renderFilterControls();
  syncBasicInputs();
  await renderItems();

  document.getElementById('list-search')?.addEventListener('input', async event => {
    searchQ = event.target.value.trim().toLowerCase();
    await renderItems();
  });
  document.getElementById('list-sort')?.addEventListener('change', async event => {
    sortMode = event.target.value;
    await renderItems();
  });
  document.getElementById('add-list-item')?.addEventListener('click', openAddItemsModal);
  document.getElementById('toggle-select')?.addEventListener('click', () => {
    selectionMode = !selectionMode;
    selectedItems.clear();
    const btn = document.getElementById('toggle-select');
    if (btn) btn.textContent = selectionMode ? '✓ Done' : '☐ Select';
    renderItems();
  });
  document.getElementById('delete-list')?.addEventListener('click', async () => {
    if (confirm('Delete this list?')) {
      teardownSortable();
      await store.deleteList(listId);
      showToast('Deleted', 'success');
      navigate('/lists');
    }
  });
  document.getElementById('edit-list')?.addEventListener('click', async () => {
    const list = await store.getList(listId);
    showModal(
      'Edit List',
      `<div class="form-group"><label class="form-label">Name</label><input class="form-input" id="edit-name" value="${escapeHtml(list.name)}"></div><div class="form-group"><label class="form-label">Description</label><textarea class="form-textarea" id="edit-desc">${escapeHtml(list.description)}</textarea></div>`,
      `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`
    );
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => {
      await store.updateList(listId, {
        name: document.getElementById('edit-name').value.trim(),
        description: document.getElementById('edit-desc').value.trim(),
      });
      hideModal();
      showToast('Updated', 'success');
      navigate(`/lists/${listId}`);
    });
  });
}

function resetListState() {
  searchQ = '';
  sortMode = 'custom';
  activeGenres = new Set();
  activeTypes = new Set(MEDIA_TYPE_FILTERS);
  yearRange = { min: null, max: null };
  selectionMode = false;
  selectedItems = new Set();
}

function syncBasicInputs() {
  const searchInput = document.getElementById('list-search');
  const sortInput = document.getElementById('list-sort');
  if (searchInput) searchInput.value = searchQ;
  if (sortInput) sortInput.value = sortMode;
}

async function renderFilterControls() {
  const list = await store.getList(listId);
  if (!list) return;

  const itemDetails = await getListItemDetails(list.items);
  const meta = getFilterMeta(itemDetails);
  normalizeFilterState(meta);

  const yearContainer = document.getElementById('list-year-filter');
  const typeContainer = document.getElementById('list-type-filters');
  const genreContainer = document.getElementById('list-genre-filters');
  if (!yearContainer || !typeContainer || !genreContainer) return;

  yearContainer.innerHTML = renderYearRange(meta);
  typeContainer.innerHTML = MEDIA_TYPE_FILTERS.map(type => {
    const hasItems = meta.availableTypes.includes(type);
    const active = hasItems && activeTypes.has(type);
    return `<button type="button" class="filter-chip ${active ? 'active' : ''}" data-type-filter="${type}" ${hasItems ? '' : 'disabled'}>${MEDIA_TYPE_LABELS[type]}</button>`;
  }).join('');
  genreContainer.innerHTML = meta.genres.length > 0
    ? [
        `<button type="button" class="filter-chip ${activeGenres.size === 0 ? 'active' : ''}" data-genre-reset>All Genres</button>`,
        ...meta.genres.map(genre => `<button type="button" class="filter-chip ${activeGenres.has(genre) ? 'active' : ''}" data-genre-filter="${escapeHtml(genre)}">${escapeHtml(genre)}</button>`),
      ].join('')
    : '<span class="list-filter-empty">No genre data available</span>';

  bindYearRangeControls(meta);

  typeContainer.querySelectorAll('[data-type-filter]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const type = btn.dataset.typeFilter;
      if (!meta.availableTypes.includes(type)) return;

      const selectedAvailableTypes = meta.availableTypes.filter(value => activeTypes.has(value));
      if (activeTypes.has(type)) {
        if (selectedAvailableTypes.length === 1) return;
        activeTypes.delete(type);
      } else {
        activeTypes.add(type);
      }

      await renderFilterControls();
      await renderItems();
    });
  });

  genreContainer.querySelector('[data-genre-reset]')?.addEventListener('click', async () => {
    activeGenres.clear();
    await renderFilterControls();
    await renderItems();
  });
  genreContainer.querySelectorAll('[data-genre-filter]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const genre = btn.dataset.genreFilter;
      if (activeGenres.has(genre)) activeGenres.delete(genre);
      else activeGenres.add(genre);
      await renderFilterControls();
      await renderItems();
    });
  });
}

function normalizeFilterState(meta) {
  availableYearBounds = { min: meta.minYear, max: meta.maxYear };
  activeGenres = new Set([...activeGenres].filter(genre => meta.genres.includes(genre)));

  const selectedAvailableTypes = meta.availableTypes.filter(type => activeTypes.has(type));
  if (meta.availableTypes.length > 0) {
    activeTypes = new Set(selectedAvailableTypes.length > 0 ? selectedAvailableTypes : meta.availableTypes);
  } else {
    activeTypes = new Set();
  }

  if (meta.minYear === null || meta.maxYear === null) {
    yearRange = { min: null, max: null };
  } else if (yearRange.min === null || yearRange.max === null) {
    yearRange = { min: meta.minYear, max: meta.maxYear };
  } else {
    const min = Math.max(meta.minYear, Math.min(yearRange.min, meta.maxYear));
    const max = Math.max(meta.minYear, Math.min(yearRange.max, meta.maxYear));
    yearRange = { min: Math.min(min, max), max: Math.max(min, max) };
  }

  if (!SORT_OPTIONS.some(option => option.value === sortMode)) sortMode = 'custom';
}

function renderYearRange(meta) {
  if (meta.minYear === null || meta.maxYear === null) {
    return '<div class="list-year-range list-year-range--empty">No year data available</div>';
  }

  const fill = getYearRangeFill(meta.minYear, meta.maxYear, yearRange.min, yearRange.max);
  const isDefaultRange = yearRange.min === meta.minYear && yearRange.max === meta.maxYear;
  return `<div class="list-year-range">
    <div class="list-year-range__header">
      <span class="list-year-range__value" id="list-year-range-label">${yearRange.min} - ${yearRange.max}</span>
      <button type="button" class="list-year-range__reset" id="list-year-reset" ${isDefaultRange ? 'disabled' : ''} style="${isDefaultRange ? 'visibility:hidden' : ''}">Reset</button>
    </div>
    <div class="list-year-range__sliders">
      <div class="list-year-range__track"></div>
      <div class="list-year-range__fill" id="list-year-range-fill" style="left:${fill.left}%;width:${fill.width}%"></div>
      <input type="range" id="list-year-min" min="${meta.minYear}" max="${meta.maxYear}" value="${yearRange.min}" class="list-year-range__input">
      <input type="range" id="list-year-max" min="${meta.minYear}" max="${meta.maxYear}" value="${yearRange.max}" class="list-year-range__input">
    </div>
    <div class="list-year-range__ends"><span>${meta.minYear}</span><span>${meta.maxYear}</span></div>
  </div>`;
}

function bindYearRangeControls(meta) {
  const minInput = document.getElementById('list-year-min');
  const maxInput = document.getElementById('list-year-max');
  const resetBtn = document.getElementById('list-year-reset');

  if (minInput && maxInput) {
    const applyYearRange = async source => {
      let nextMin = parseInt(minInput.value, 10);
      let nextMax = parseInt(maxInput.value, 10);

      if (source === 'min' && nextMin > nextMax) nextMax = nextMin;
      if (source === 'max' && nextMax < nextMin) nextMin = nextMax;

      minInput.value = String(nextMin);
      maxInput.value = String(nextMax);
      yearRange = { min: nextMin, max: nextMax };
      updateYearRangeUi(meta.minYear, meta.maxYear, nextMin, nextMax);
      await renderItems();
    };

    minInput.addEventListener('input', async () => applyYearRange('min'));
    maxInput.addEventListener('input', async () => applyYearRange('max'));
  }

  resetBtn?.addEventListener('click', async () => {
    yearRange = { min: meta.minYear, max: meta.maxYear };
    updateYearRangeUi(meta.minYear, meta.maxYear, yearRange.min, yearRange.max);
    await renderFilterControls();
    await renderItems();
  });
}

function updateYearRangeUi(minYear, maxYear, selectedMin, selectedMax) {
  const label = document.getElementById('list-year-range-label');
  const fillEl = document.getElementById('list-year-range-fill');
  const resetBtn = document.getElementById('list-year-reset');
  if (label) label.textContent = `${selectedMin} - ${selectedMax}`;
  if (fillEl) {
    const fill = getYearRangeFill(minYear, maxYear, selectedMin, selectedMax);
    fillEl.style.left = `${fill.left}%`;
    fillEl.style.width = `${fill.width}%`;
  }
  if (resetBtn) {
    const isDefaultRange = selectedMin === minYear && selectedMax === maxYear;
    resetBtn.disabled = isDefaultRange;
    resetBtn.style.visibility = isDefaultRange ? 'hidden' : 'visible';
  }
}

function getYearRangeFill(minYear, maxYear, selectedMin, selectedMax) {
  const span = Math.max(maxYear - minYear, 1);
  const left = ((selectedMin - minYear) / span) * 100;
  const right = ((selectedMax - minYear) / span) * 100;
  return {
    left: Math.max(0, Math.min(left, 100)),
    width: Math.max(0, Math.min(right - left, 100)),
  };
}

async function renderItems() {
  const list = await store.getList(listId);
  if (!list) return;

  const container = document.getElementById('list-items');
  if (!container) return;

  const itemDetails = await getListItemDetails(list.items);
  const meta = getFilterMeta(itemDetails);
  const hasTypeFilter = meta.availableTypes.some(type => !activeTypes.has(type));
  const hasGenreFilter = activeGenres.size > 0;
  const hasYearFilter = meta.minYear !== null && (yearRange.min !== meta.minYear || yearRange.max !== meta.maxYear);
  const hasFiltering = Boolean(searchQ || hasTypeFilter || hasGenreFilter || hasYearFilter);
  const visibleItems = sortItemDetails(itemDetails.filter(matchesFilters));
  const canReorder = sortMode === 'custom' && !hasFiltering && !selectionMode;

  teardownSortable();

  if (visibleItems.length === 0) {
    container.innerHTML = list.items.length === 0
      ? `<div class="empty-state" style="width:100%"><div class="empty-state__icon">📋</div><div class="empty-state__title">Empty list</div><div class="empty-state__text">Use Add Items to search movies, shows, and people and drop them straight into this list.</div></div>`
      : `<div class="empty-state" style="width:100%"><div class="empty-state__icon">🔎</div><div class="empty-state__title">No matching items</div><div class="empty-state__text">Try a different search term or adjust the type, genre, year, or sort filters.</div></div>`;
    updateSelectionBar();
    return;
  }

  container.innerHTML = visibleItems.map(item => {
    const isSelected = selectedItems.has(item._id);
    return `<div class="list-poster-item ${item.isLandscape ? 'list-poster-item--landscape' : ''} ${selectionMode ? 'list-poster-item--selectable' : ''} ${isSelected ? 'list-poster-item--selected' : ''}" data-item-id="${item._id}">
      ${selectionMode ? `<div class="list-poster-item__select-check ${isSelected ? 'checked' : ''}" data-select-id="${item._id}"></div>` : ''}
      ${!selectionMode ? `<input type="number" class="list-poster-item__pos" value="${item.position}" min="1" max="${list.items.length}" data-pos-input title="${canReorder ? 'Change position' : 'Position editing is available only in Custom Order with no active filters'}" ${canReorder ? '' : 'disabled'}>` : ''}
      ${item.rating ? `<span class="list-poster-item__rating">★${item.rating}</span>` : ''}
      <a href="#${item.route}" ${selectionMode ? 'tabindex="-1"' : ''}>${item.poster ? `<img src="${item.poster}" alt="${escapeHtml(item.title)}" style="${item.isLandscape ? 'aspect-ratio:16/9' : ''}">` : `<div class="no-poster">${escapeHtml(item.title)}</div>`}</a>
      <div class="list-poster-item__actions">
        <button class="btn btn--sm btn--ghost" data-move-id="${item._id}" title="Move/Copy to another list">↗</button>
        <button class="btn btn--sm btn--ghost ${item.noteText ? 'has-tooltip' : ''}" data-note-id="${item._id}" title="Note" ${item.noteText ? `data-tooltip="${item.noteText}"` : ''}>📝</button>
        <button class="btn btn--sm btn--danger" data-remove-id="${item._id}" title="Remove">✕</button>
      </div>
      <div class="list-poster-item__info">
        <div class="list-poster-item__title"><a href="#${item.route}" style="color:var(--text)">${escapeHtml(item.title)}</a></div>
        <div class="list-poster-item__sub">${item.displayYear ? `${item.displayYear} · ` : ''}<span class="badge badge--${item.mediaType}">${item.mediaType}</span>${item.metaSuffix ? ` · ${escapeHtml(item.metaSuffix)}` : ''}${item.plays > 0 ? ` · ×${item.plays}` : ''}</div>
      </div>
    </div>`;
  }).join('');

  if (canReorder && visibleItems.length > 1) {
    listSortable = Sortable.create(container, {
      animation: 150,
      ghostClass: 'sortable-ghost',
      onEnd: async () => {
        const newOrder = [...container.querySelectorAll('.list-poster-item')].map(el => {
          return list.items.find(item => item._id === Number(el.dataset.itemId));
        }).filter(Boolean);
        await store.reorderList(listId, newOrder);
        await renderItems();
      }
    });
  }

  // Position inputs
  container.querySelectorAll('[data-pos-input]').forEach(inp => {
    inp.addEventListener('click', event => event.stopPropagation());
    inp.addEventListener('change', async () => {
      if (inp.disabled) return;
      const row = inp.closest('.list-poster-item');
      await store.moveListItemTo(listId, Number(row.dataset.itemId), parseInt(inp.value, 10));
      await renderItems();
    });
  });

  // Selection mode click handling
  if (selectionMode) {
    container.querySelectorAll('.list-poster-item--selectable').forEach(card => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-move-id]') || event.target.closest('[data-note-id]') || event.target.closest('[data-remove-id]')) return;
        event.preventDefault();
        const itemId = Number(card.dataset.itemId);
        if (selectedItems.has(itemId)) selectedItems.delete(itemId);
        else selectedItems.add(itemId);
        card.classList.toggle('list-poster-item--selected', selectedItems.has(itemId));
        const check = card.querySelector('.list-poster-item__select-check');
        if (check) check.classList.toggle('checked', selectedItems.has(itemId));
        updateSelectionBar();
      });
    });
  }

  // Individual move button
  container.querySelectorAll('[data-move-id]').forEach(btn => {
    btn.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      const itemId = Number(btn.dataset.moveId);
      await openTransferModal([itemId]);
    });
  });

  // Remove button
  container.querySelectorAll('[data-remove-id]').forEach(btn => {
    btn.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      await store.removeListItemById(listId, Number(btn.dataset.removeId));
      selectedItems.delete(Number(btn.dataset.removeId));
      showToast('Removed', 'success');
      await refreshListPage();
    });
  });

  // Note button
  container.querySelectorAll('[data-note-id]').forEach(btn => {
    btn.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      const itemId = Number(btn.dataset.noteId);
      const currentList = await store.getList(listId);
      const item = currentList.items.find(entry => entry._id === itemId);
      showModal('Note', `<textarea class="form-textarea" id="note-text">${escapeHtml(item?.notes || '')}</textarea>`, `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      document.getElementById('mc')?.addEventListener('click', hideModal);
      document.getElementById('ms')?.addEventListener('click', async () => {
        await store.updateListItemNoteById(itemId, document.getElementById('note-text').value);
        hideModal();
        showToast('Saved', 'success');
        await renderItems();
      });
    });
  });

  updateSelectionBar();
}

function updateSelectionBar() {
  const bar = document.getElementById('selection-bar');
  if (!bar) return;

  if (!selectionMode || selectedItems.size === 0) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'flex';
  bar.innerHTML = `
    <span class="list-selection-bar__count">${selectedItems.size} selected</span>
    <div class="list-selection-bar__actions">
      <button class="btn btn--sm" id="select-all-btn">Select All</button>
      <button class="btn btn--sm" id="deselect-all-btn">Deselect All</button>
      <button class="btn btn--sm btn--primary" id="bulk-move-btn">↗ Move to…</button>
      <button class="btn btn--sm btn--danger" id="bulk-remove-btn">✕ Remove</button>
    </div>
  `;

  bar.querySelector('#select-all-btn')?.addEventListener('click', () => {
    document.querySelectorAll('.list-poster-item[data-item-id]').forEach(card => {
      const id = Number(card.dataset.itemId);
      selectedItems.add(id);
      card.classList.add('list-poster-item--selected');
      const check = card.querySelector('.list-poster-item__select-check');
      if (check) check.classList.add('checked');
    });
    updateSelectionBar();
  });

  bar.querySelector('#deselect-all-btn')?.addEventListener('click', () => {
    selectedItems.clear();
    document.querySelectorAll('.list-poster-item--selected').forEach(card => {
      card.classList.remove('list-poster-item--selected');
      const check = card.querySelector('.list-poster-item__select-check');
      if (check) check.classList.remove('checked');
    });
    updateSelectionBar();
  });

  bar.querySelector('#bulk-move-btn')?.addEventListener('click', () => {
    openTransferModal([...selectedItems]);
  });

  bar.querySelector('#bulk-remove-btn')?.addEventListener('click', async () => {
    const count = selectedItems.size;
    if (!confirm(`Remove ${count} item${count > 1 ? 's' : ''} from this list?`)) return;
    for (const itemId of selectedItems) {
      await store.removeListItemById(listId, itemId);
    }
    selectedItems.clear();
    showToast(`Removed ${count} item${count > 1 ? 's' : ''}`, 'success');
    await refreshListPage();
  });
}

async function openTransferModal(itemIds) {
  const allLists = await store.getLists();
  const targetLists = allLists.filter(l => l.id !== listId);

  if (targetLists.length === 0) {
    showToast('No other lists to move to. Create a new list first.', 'info');
    return;
  }

  const count = itemIds.length;
  const noun = count === 1 ? 'item' : `${count} items`;

  showModal(
    `Move or Copy ${noun}`,
    `<p style="font-size:13px;color:var(--text-sec);margin-bottom:16px">Choose a destination list. <strong>Move</strong> removes from the current list. <strong>Copy</strong> keeps items in both.</p>
    <div class="transfer-list-targets">
      ${targetLists.map(l => `<div class="transfer-target" data-target-id="${l.id}">
        <div class="transfer-target__info">
          <div class="transfer-target__name">${escapeHtml(l.name)}${l.isDefault ? ' <span class="badge badge--watched">default</span>' : ''}</div>
          <div class="transfer-target__meta">${l.items.length} items</div>
        </div>
        <div class="transfer-target__actions">
          <button class="btn btn--sm btn--primary" data-transfer-move="${l.id}">Move</button>
          <button class="btn btn--sm" data-transfer-copy="${l.id}">Copy</button>
        </div>
      </div>`).join('')}
    </div>`,
    `<button class="btn" id="mc">Cancel</button>`
  );

  document.getElementById('mc')?.addEventListener('click', hideModal);

  document.querySelectorAll('[data-transfer-move]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.transferMove;
      hideModal();
      const result = await store.transferItemsBetweenLists(listId, itemIds, targetId, false);
      selectedItems.clear();
      const targetList = allLists.find(l => l.id === targetId);
      showToast(`Moved ${result.transferred} item${result.transferred > 1 ? 's' : ''} to ${targetList?.name || 'list'}`, 'success');
      await refreshListPage();
    });
  });

  document.querySelectorAll('[data-transfer-copy]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.transferCopy;
      hideModal();
      const result = await store.transferItemsBetweenLists(listId, itemIds, targetId, true);
      const targetList = allLists.find(l => l.id === targetId);
      const skipped = result.total - result.transferred;
      let msg = `Copied ${result.transferred} item${result.transferred > 1 ? 's' : ''} to ${targetList?.name || 'list'}`;
      if (skipped > 0) msg += ` (${skipped} already there)`;
      showToast(msg, 'success');
    });
  });
}

function matchesFilters(item) {
  if (searchQ && !item.searchText.includes(searchQ)) return false;
  if (!activeTypes.has(item.mediaType)) return false;
  if (activeGenres.size > 0 && !item.filterGenres.some(genre => activeGenres.has(genre))) return false;
  if (yearRange.min !== null) {
    const hasConstrainedYearRange = availableYearBounds.min !== null && availableYearBounds.max !== null &&
      (yearRange.min !== availableYearBounds.min || yearRange.max !== availableYearBounds.max);
    if (item.filterYearNumber === null) return !hasConstrainedYearRange;
    if (item.filterYearNumber < yearRange.min || item.filterYearNumber > yearRange.max) return false;
  }
  return true;
}

function sortItemDetails(items) {
  const sorted = [...items];
  if (sortMode === 'rating') {
    sorted.sort((a, b) => {
      const ratingA = a.rating ?? -1;
      const ratingB = b.rating ?? -1;
      return ratingB - ratingA || a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) || a.position - b.position;
    });
    return sorted;
  }
  if (sortMode === 'alpha') {
    sorted.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) || a.position - b.position);
    return sorted;
  }
  sorted.sort((a, b) => a.position - b.position);
  return sorted;
}

function getFilterMeta(itemDetails) {
  const years = [...new Set(itemDetails.map(item => item.filterYearNumber).filter(year => Number.isFinite(year)))].sort((a, b) => a - b);
  return {
    availableTypes: [...new Set(itemDetails.map(item => item.mediaType))],
    genres: [...new Set(itemDetails.flatMap(item => item.filterGenres))].sort((a, b) => a.localeCompare(b)),
    minYear: years.length > 0 ? years[0] : null,
    maxYear: years.length > 0 ? years[years.length - 1] : null,
  };
}

async function getListSummary(list) {
  const history = await store.getHistory();
  let totalRuntime = 0;
  let watchedCount = 0;
  let trackableCount = 0;

  for (const item of list.items) {
    if (item.mediaType === 'person') continue;
    trackableCount++;

    if (item.mediaType === 'episode') {
      totalRuntime += 45;
    } else if (item.mediaType === 'season') {
      totalRuntime += await store.getSeasonRuntimeMinutes(item.showTmdbId || item.tmdbId, item.seasonNumber);
    } else if (item.mediaType === 'tv') {
      totalRuntime += await store.getTvTotalRuntimeMinutes(item.tmdbId);
    } else {
      const cached = await store.getCached(item.tmdbId, item.mediaType);
      if (cached?.runtime) totalRuntime += cached.runtime;
      else totalRuntime += 120;
    }

    if (item.mediaType === 'episode') {
      if (history.some(entry => entry.showTmdbId == (item.showTmdbId || item.tmdbId) && entry.seasonNumber === item.seasonNumber && entry.episodeNumber === item.episodeNumber)) {
        watchedCount++;
      }
    } else if (history.some(entry => entry.tmdbId == item.tmdbId)) {
      watchedCount++;
    }
  }

  return {
    totalRuntime,
    watchedCount,
    pctComplete: trackableCount > 0 ? Math.round((watchedCount / trackableCount) * 100) : 0,
  };
}

async function getListItemDetails(items) {
  const details = [];
  for (const item of items) details.push(await buildListItemDetail(item));
  return details;
}

async function openAddItemsModal() {
  const currentList = await store.getList(listId);
  const existingKeys = new Set((currentList?.items || []).map(item => `${item.mediaType}_${item.tmdbId}`));
  const overlay = showModal(
    'Add Items',
    `<div class="form-group">
      <label class="form-label">Search movies, shows, and people</label>
      <input class="form-input" id="list-add-search" placeholder="Start typing a title or person..." autofocus>
    </div>
    <div class="list-add-search-results" id="list-add-results">
      <div class="list-add-search-hint">Type at least 2 characters. Click any result to add it to this list.</div>
    </div>`,
    `<button class="btn" id="mc">Close</button>`
  );
  document.getElementById('mc')?.addEventListener('click', hideModal);

  const input = overlay.querySelector('#list-add-search');
  const resultsEl = overlay.querySelector('#list-add-results');
  const latestResults = new Map();
  let searchToken = 0;

  const bindResultClicks = () => {
    resultsEl.querySelectorAll('[data-add-key]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.addKey;
        if (existingKeys.has(key)) {
          showToast('Already in this list', 'info');
          return;
        }

        const result = latestResults.get(key);
        if (!result) return;

        const mediaType = result.media_type;
        const tmdbId = Number(result.id);
        const title = result.title || result.name || '';
        const beforeCount = currentList?.items.length || 0;
        const cached = await store.getCached(tmdbId, mediaType);
        if (!cached) await store.setCache(tmdbId, mediaType, result);

        const updatedList = await store.addToList(listId, { tmdbId, mediaType, title });
        if ((updatedList?.items.length || 0) <= beforeCount) {
          existingKeys.add(key);
          btn.disabled = true;
          btn.querySelector('.list-add-search-result__state')?.replaceChildren(buildAddedBadge());
          showToast('Already in this list', 'info');
          return;
        }

        hideModal();
        showToast('Added!', 'success');
        await refreshListPage();
      });
    });
  };

  const renderResults = (items, query) => {
    latestResults.clear();
    for (const item of items) latestResults.set(`${item.media_type}_${item.id}`, item);

    if (query.length < 2) {
      resultsEl.innerHTML = '<div class="list-add-search-hint">Type at least 2 characters. Click any result to add it to this list.</div>';
      return;
    }

    if (items.length === 0) {
      resultsEl.innerHTML = `<div class="list-add-search-hint">No results found for "${escapeHtml(query)}".</div>`;
      return;
    }

    resultsEl.innerHTML = items.slice(0, 10).map(item => {
      const key = `${item.media_type}_${item.id}`;
      const title = item.title || item.name || 'Untitled';
      const year = getFilterYear(item.release_date || item.first_air_date);
      const poster = item.media_type === 'person'
        ? (item.profile_path ? api.IMG.profile(item.profile_path, 'w185') : '')
        : (item.poster_path ? api.IMG.poster(item.poster_path, 'w92') : '');
      const added = existingKeys.has(key);
      const metaSuffix = item.media_type === 'person' ? (item.known_for_department || '') : year;

      return `<button type="button" class="list-add-search-result" data-add-key="${key}" ${added ? 'disabled' : ''}>
        ${poster ? `<img src="${poster}" class="list-add-search-result__poster" loading="lazy" alt="${escapeHtml(title)}">` : '<div class="list-add-search-result__poster no-poster">?</div>'}
        <div class="list-add-search-result__body">
          <div class="list-add-search-result__title">${escapeHtml(title)}</div>
          <div class="list-add-search-result__meta"><span class="badge badge--${item.media_type}">${item.media_type}</span>${metaSuffix ? `<span>${escapeHtml(metaSuffix)}</span>` : ''}</div>
        </div>
        <div class="list-add-search-result__state">${added ? buildAddedBadge().outerHTML : '<span class="badge">Add</span>'}</div>
      </button>`;
    }).join('');

    bindResultClicks();
  };

  const runSearch = debounce(async rawQuery => {
    const query = rawQuery.trim();
    searchToken += 1;
    const token = searchToken;

    if (query.length < 2) {
      renderResults([], query);
      return;
    }

    resultsEl.innerHTML = '<div class="list-add-search-hint">Searching...</div>';

    try {
      const results = await api.searchMulti(query);
      if (token !== searchToken) return;
      renderResults(results, query);
    } catch {
      if (token !== searchToken) return;
      resultsEl.innerHTML = '<div class="list-add-search-hint">Search failed. Please try again.</div>';
    }
  }, 300);

  input?.addEventListener('input', () => runSearch(input.value));
  input?.focus();
}

function buildAddedBadge() {
  const badge = document.createElement('span');
  badge.className = 'badge badge--watched';
  badge.textContent = 'Added';
  return badge;
}

function teardownSortable() {
  if (!listSortable) return;
  listSortable.destroy();
  listSortable = null;
}

async function refreshListPage() {
  preserveStateOnNextInit = true;
  teardownSortable();
  const main = document.querySelector('.main-content');
  if (!main) {
    preserveStateOnNextInit = false;
    return;
  }
  main.innerHTML = await render({ id: listId });
  await init({ id: listId });
}