import Sortable from 'sortablejs';
import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, escapeHtml } from '../utils.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

let suppressCardNavigationUntil = 0;

export async function render() {
  const lists = await store.getLists();

  // Pre-resolve deck posters
  const deckData = [];
  for (const l of lists) {
    const deckItems = [];
    for (const item of l.items.slice(0, 4)) {
      if (item.mediaType === 'season') {
        const cached = await store.getCached(item.showTmdbId || item.tmdbId, 'tv');
        const sMeta = cached?.seasons?.find(s => s.season_number === item.seasonNumber);
        deckItems.push(sMeta?.poster_path ? api.IMG.poster(sMeta.poster_path, 'w185') : (cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w185') : null));
      } else if (item.mediaType === 'episode') {
        const cached = await store.getCached(item.showTmdbId || item.tmdbId, 'tv');
        deckItems.push(cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w185') : null);
      } else if (item.mediaType === 'person') {
        const cached = await store.getCached(item.tmdbId, 'person');
        deckItems.push(cached?.profile_path ? api.IMG.profile(cached.profile_path, 'w185') : null);
      } else {
        const cached = await store.getCached(item.tmdbId, item.mediaType);
        deckItems.push(cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w185') : null);
      }
    }
    deckData.push(deckItems.filter(Boolean));
  }

  return `<div class="page">
    <div class="section__header">
      <h1 class="page-title">Lists <small>${lists.length} lists</small></h1>
      <div class="btn-group">
        <button class="btn btn--primary" id="create-list-btn">+ New List</button>
        <button class="btn btn--sm" id="export-btn">📥 Export Data</button>
      </div>
    </div>
    <div class="list-grid" id="lists-grid">
      ${lists.map((l, idx) => {
        const deckItems = deckData[idx];
        return `<div class="list-card" data-id="${l.id}">
          ${deckItems.length > 0 ? `<div class="list-deck" style="margin-bottom:12px">
            ${deckItems.map(p => `<div class="list-deck__card"><img src="${p}" loading="lazy"></div>`).join('')}
          </div>` : ''}
          <div class="list-card__name">${escapeHtml(l.name)} ${l.isDefault ? '<span class="badge badge--watched">default</span>' : ''}</div>
          <div class="list-card__desc">${escapeHtml(l.description) || 'No description'}</div>
          <div class="list-card__meta">
            <span>${l.items.length} items</span>
            <span>Updated ${formatDate(l.updatedAt)}</span>
          </div>
        </div>`;
      }).join('')}
      ${lists.length === 0 ? '<div class="empty-state" style="grid-column:1/-1"><div class="empty-state__icon">📝</div><div class="empty-state__title">No lists yet</div></div>' : ''}
    </div>
  </div>`;
}

export function init() {
  document.getElementById('create-list-btn')?.addEventListener('click', () => {
    showModal('Create List',
      `<div class="form-group"><label class="form-label">Name</label><input class="form-input" id="new-list-name" placeholder="My List" autofocus></div>
       <div class="form-group"><label class="form-label">Description</label><textarea class="form-textarea" id="new-list-desc" placeholder="Optional description"></textarea></div>`,
      `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Create</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => {
      const name = document.getElementById('new-list-name')?.value.trim();
      if (!name) return showToast('Name required', 'error');
      await store.createList(name, document.getElementById('new-list-desc')?.value.trim());
      hideModal(); showToast('List created', 'success'); location.hash = '/lists';
    });
  });

  document.getElementById('export-btn')?.addEventListener('click', async () => {
    const data = await store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `whu-export-${new Date().toISOString().slice(0,10)}.json`; a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported!', 'success');
  });

  const grid = document.getElementById('lists-grid');
  if (grid && grid.querySelectorAll('.list-card[data-id]').length > 1) {
    Sortable.create(grid, {
      animation: 150,
      draggable: '.list-card[data-id]',
      ghostClass: 'sortable-ghost',
      onEnd: async (evt) => {
        if (evt.oldIndex === evt.newIndex) return;
        suppressCardNavigationUntil = Date.now() + 300;
        const orderedIds = [...grid.querySelectorAll('.list-card[data-id]')].map(card => card.dataset.id);
        await store.reorderLists(orderedIds);
      }
    });
  }

  document.querySelectorAll('.list-card[data-id]').forEach(card => {
    card.addEventListener('click', (event) => {
      if (Date.now() < suppressCardNavigationUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      location.hash = `/lists/${card.dataset.id}`;
    });
  });
}
