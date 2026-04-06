import Sortable from 'sortablejs';
import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, escapeHtml, getYear } from '../utils.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { ratingDisplay } from '../components/rating.js';
import { navigate } from '../router.js';

let listId = null, searchQ = '';

export async function render(params) {
  listId = params.id;
  const list = store.getList(listId);
  if (!list) return `<div class="page"><div class="empty-state"><div class="empty-state__title">List not found</div><a href="#/lists" class="btn">← Back</a></div></div>`;
  const history = store.getHistory();
  let totalRuntime = 0, watchedCount = 0;
  for (const item of list.items) { const c = store.getCached(item.tmdbId, item.mediaType); if (c?.runtime) totalRuntime += c.runtime; else totalRuntime += item.mediaType === 'movie' ? 120 : 600; if (history.some(h => h.tmdbId == item.tmdbId)) watchedCount++; }
  const pctComplete = list.items.length > 0 ? Math.round((watchedCount / list.items.length) * 100) : 0;

  return `<div class="page">
    <div class="section__header" style="margin-bottom:4px">
      <h1 class="page-title"><a href="#/lists" style="color:var(--text-muted)">Lists</a> / ${escapeHtml(list.name)}</h1>
      <div class="btn-group">${!list.isDefault?`<button class="btn btn--sm btn--danger" id="delete-list">Delete</button>`:''}<button class="btn btn--sm" id="edit-list">Edit</button></div>
    </div>
    <div class="stats-row" style="margin-bottom:16px">
      <div class="stat-card"><div class="stat-card__label">Items</div><div class="stat-card__value">${list.items.length}</div></div>
      <div class="stat-card"><div class="stat-card__label">Runtime</div><div class="stat-card__value">${formatRuntime(totalRuntime)}</div></div>
      <div class="stat-card stat-card--green"><div class="stat-card__label">Completed</div><div class="stat-card__value">${pctComplete}%</div>
        <div class="progress-bar progress-bar--green" style="margin-top:6px"><div class="progress-bar__fill" style="width:${pctComplete}%"></div></div></div>
    </div>
    <div class="filters-bar"><input type="text" class="form-input" id="list-search" placeholder="Search in list…"></div>
    <div class="list-poster-grid" id="list-items"></div>
  </div>`;
}

export function init(params) {
  listId = params.id; searchQ = '';
  renderItems();
  document.getElementById('list-search')?.addEventListener('input', e => { searchQ = e.target.value.trim().toLowerCase(); renderItems(); });
  document.getElementById('delete-list')?.addEventListener('click', () => { if (confirm('Delete this list?')) { store.deleteList(listId); showToast('Deleted', 'success'); navigate('/lists'); } });
  document.getElementById('edit-list')?.addEventListener('click', () => {
    const list = store.getList(listId);
    showModal('Edit List', `<div class="form-group"><label class="form-label">Name</label><input class="form-input" id="edit-name" value="${escapeHtml(list.name)}"></div><div class="form-group"><label class="form-label">Description</label><textarea class="form-textarea" id="edit-desc">${escapeHtml(list.description)}</textarea></div>`,
      `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', () => { store.updateList(listId, { name: document.getElementById('edit-name').value.trim(), description: document.getElementById('edit-desc').value.trim() }); hideModal(); showToast('Updated', 'success'); navigate(`/lists/${listId}`); });
  });
}

function renderItems() {
  const list = store.getList(listId); if (!list) return;
  let items = list.items;
  if (searchQ) items = items.filter(i => (i.title || '').toLowerCase().includes(searchQ));
  const container = document.getElementById('list-items');

  if (items.length === 0) {
    container.innerHTML = '<div class="empty-state" style="width:100%"><div class="empty-state__icon">📋</div><div class="empty-state__title">Empty list</div><div class="empty-state__text">Search for items and add them from their detail page</div></div>';
    return;
  }

  container.innerHTML = items.map(item => {
    const cached = store.getCached(item.tmdbId, item.mediaType);
    const poster = cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w342') : null;
    const title = cached?.title || cached?.name || item.title || '#' + item.tmdbId;
    const year = getYear(cached?.release_date || cached?.first_air_date);
    const route = item.mediaType === 'movie' ? `/movie/${item.tmdbId}` : `/show/${item.tmdbId}`;
    const rating = store.getRating(item.tmdbId, item.mediaType);
    const plays = store.getPlayCount(item.tmdbId, item.mediaType === 'tv' ? 'movie' : item.mediaType);

    return `<div class="list-poster-item" data-tmdb="${item.tmdbId}" data-type="${item.mediaType}">
      <input type="number" class="list-poster-item__pos" value="${item.position}" min="1" max="${list.items.length}" data-pos-input title="Change position">
      ${rating ? `<span class="list-poster-item__rating">★${rating}</span>` : ''}
      <a href="#${route}">${poster ? `<img src="${poster}" alt="${escapeHtml(title)}">` : `<div class="no-poster">${escapeHtml(title)}</div>`}</a>
      <div class="list-poster-item__actions">
        <button class="btn btn--sm btn--ghost" data-note="${item.tmdbId}|${item.mediaType}" title="Note">📝</button>
        <button class="btn btn--sm btn--danger" data-rm="${item.tmdbId}|${item.mediaType}" title="Remove">✕</button>
      </div>
      <div class="list-poster-item__info">
        <div class="list-poster-item__title"><a href="#${route}" style="color:var(--text)">${escapeHtml(title)}</a></div>
        <div class="list-poster-item__sub">${year} · <span class="badge badge--${item.mediaType}">${item.mediaType}</span>${plays>0?' · ×'+plays:''}</div>
        ${item.notes?`<div class="list-poster-item__sub" style="font-style:italic;margin-top:2px">"${escapeHtml(item.notes).slice(0,40)}"</div>`:''}
      </div>
    </div>`;
  }).join('');

  // SortableJS for X-Y drag
  if (!searchQ) {
    Sortable.create(container, {
      animation: 150, ghostClass: 'sortable-ghost',
      onEnd: () => {
        const newOrder = [...container.querySelectorAll('.list-poster-item')].map(el => {
          return list.items.find(i => i.tmdbId == el.dataset.tmdb && i.mediaType === el.dataset.type);
        }).filter(Boolean);
        store.reorderList(listId, newOrder); renderItems();
      }
    });
  }

  // Position input
  container.querySelectorAll('[data-pos-input]').forEach(inp => {
    inp.addEventListener('click', e => e.stopPropagation());
    inp.addEventListener('change', () => {
      const row = inp.closest('.list-poster-item');
      store.moveItemTo(listId, row.dataset.tmdb, row.dataset.type, parseInt(inp.value));
      renderItems();
    });
  });

  // Remove
  container.querySelectorAll('[data-rm]').forEach(btn => {
    btn.addEventListener('click', e => { e.preventDefault();
      const [tmdbId, mediaType] = btn.dataset.rm.split('|');
      store.removeFromList(listId, tmdbId, mediaType); showToast('Removed', 'success'); renderItems();
    });
  });

  // Notes
  container.querySelectorAll('[data-note]').forEach(btn => {
    btn.addEventListener('click', e => { e.preventDefault();
      const [tmdbId, mediaType] = btn.dataset.note.split('|');
      const item = list.items.find(i => i.tmdbId == tmdbId && i.mediaType === mediaType);
      showModal('Note', `<textarea class="form-textarea" id="note-text">${escapeHtml(item?.notes || '')}</textarea>`, `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      document.getElementById('mc')?.addEventListener('click', hideModal);
      document.getElementById('ms')?.addEventListener('click', () => { store.updateListItemNote(listId, tmdbId, mediaType, document.getElementById('note-text').value); hideModal(); showToast('Saved', 'success'); renderItems(); });
    });
  });
}
