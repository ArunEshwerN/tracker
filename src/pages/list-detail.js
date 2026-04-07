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
  const list = await store.getList(listId);
  if (!list) return `<div class="page"><div class="empty-state"><div class="empty-state__title">List not found</div><a href="#/lists" class="btn">← Back</a></div></div>`;
  const history = await store.getHistory();
  let totalRuntime = 0, watchedCount = 0;
  for (const item of list.items) {
    if (item.mediaType === 'episode') { totalRuntime += 45; }
    else if (item.mediaType === 'season') { const c = await store.getCached(item.tmdbId || item.showTmdbId, 'tv'); const sCnt = c?.seasons?.find(s => s.season_number === item.seasonNumber)?.episode_count || 10; totalRuntime += sCnt * 45; }
    else { const c = await store.getCached(item.tmdbId, item.mediaType); if (c?.runtime) totalRuntime += c.runtime; else totalRuntime += item.mediaType === 'movie' ? 120 : 600; }
    if (item.mediaType === 'episode') { if (history.some(h => h.showTmdbId == item.tmdbId && h.seasonNumber === item.seasonNumber && h.episodeNumber === item.episodeNumber)) watchedCount++; }
    else { if (history.some(h => h.tmdbId == item.tmdbId)) watchedCount++; }
  }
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

export async function init(params) {
  listId = params.id; searchQ = '';
  await renderItems();
  document.getElementById('list-search')?.addEventListener('input', e => { searchQ = e.target.value.trim().toLowerCase(); renderItems(); });
  document.getElementById('delete-list')?.addEventListener('click', async () => { if (confirm('Delete this list?')) { await store.deleteList(listId); showToast('Deleted', 'success'); navigate('/lists'); } });
  document.getElementById('edit-list')?.addEventListener('click', async () => {
    const list = await store.getList(listId);
    showModal('Edit List', `<div class="form-group"><label class="form-label">Name</label><input class="form-input" id="edit-name" value="${escapeHtml(list.name)}"></div><div class="form-group"><label class="form-label">Description</label><textarea class="form-textarea" id="edit-desc">${escapeHtml(list.description)}</textarea></div>`,
      `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => { await store.updateList(listId, { name: document.getElementById('edit-name').value.trim(), description: document.getElementById('edit-desc').value.trim() }); hideModal(); showToast('Updated', 'success'); navigate(`/lists/${listId}`); });
  });
}

async function renderItems() {
  const list = await store.getList(listId); if (!list) return;
  let items = list.items;
  if (searchQ) items = items.filter(i => (i.title || '').toLowerCase().includes(searchQ));
  const container = document.getElementById('list-items');

  if (items.length === 0) {
    container.innerHTML = '<div class="empty-state" style="width:100%"><div class="empty-state__icon">📋</div><div class="empty-state__title">Empty list</div><div class="empty-state__text">Search for items and add them from their detail page</div></div>';
    return;
  }

  const cards = [];
  for (const item of items) {
    const isEp = item.mediaType === 'episode';
    const isSeason = item.mediaType === 'season';
    const cacheId = isEp ? (item.showTmdbId||item.tmdbId) : (isSeason ? (item.showTmdbId||item.tmdbId) : item.tmdbId);
    const cacheType = (isEp || isSeason) ? 'tv' : item.mediaType;
    const cached = await store.getCached(cacheId, cacheType);
    let poster = null, isLandscape = false;
    if (isEp) {
      isLandscape = true;
      if (cached?.backdrop_path) poster = api.IMG.backdrop(cached.backdrop_path);
      else if (cached?.poster_path) { poster = api.IMG.poster(cached.poster_path, 'w342'); isLandscape = false; }
    } else if (isSeason) {
      const sMeta = cached?.seasons?.find(s => s.season_number === item.seasonNumber);
      poster = sMeta?.poster_path ? api.IMG.poster(sMeta.poster_path, 'w342') : (cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w342') : null);
    } else {
      poster = cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w342') : null;
    }
    const title = isEp ? (item.title || `${item.seasonNumber}x${String(item.episodeNumber||0).padStart(2,'0')}`) : (isSeason ? (item.title || `Season ${item.seasonNumber}`) : (cached?.title || cached?.name || item.title || '#' + item.tmdbId));
    const year = (isEp || isSeason) ? '' : getYear(cached?.release_date || cached?.first_air_date);
    const route = isEp ? `/episode/${item.showTmdbId||item.tmdbId}/${item.seasonNumber}/${item.episodeNumber}` : (isSeason ? `/show/${item.showTmdbId||item.tmdbId}/season/${item.seasonNumber}` : (item.mediaType === 'movie' ? `/movie/${item.tmdbId}` : `/show/${item.tmdbId}`));
    const rating = isEp ? await store.getRating(item.showTmdbId||item.tmdbId, 'tv', item.seasonNumber, item.episodeNumber) : (isSeason ? await store.getRating(item.showTmdbId||item.tmdbId, 'tv', item.seasonNumber) : await store.getRating(item.tmdbId, item.mediaType));
    const plays = (isEp || isSeason) ? 0 : await store.getPlayCount(item.tmdbId, item.mediaType === 'tv' ? 'movie' : item.mediaType);
    const noteText = item.notes ? item.notes.replace(/"/g, '&quot;').replace(/\n/g, ' ') : '';

    cards.push(`<div class="list-poster-item ${isLandscape?'list-poster-item--landscape':''}" data-tmdb="${item.tmdbId}" data-type="${item.mediaType}" ${isEp?`data-sn="${item.seasonNumber}" data-en="${item.episodeNumber}"`:''}>
      <input type="number" class="list-poster-item__pos" value="${item.position}" min="1" max="${list.items.length}" data-pos-input title="Change position">
      ${rating ? `<span class="list-poster-item__rating">\u2605${rating}</span>` : ''}
      <a href="#${route}">${poster ? `<img src="${poster}" alt="${escapeHtml(title)}" style="${isLandscape?'aspect-ratio:16/9':''}">` : `<div class="no-poster">${escapeHtml(title)}</div>`}</a>
      <div class="list-poster-item__actions">
        <button class="btn btn--sm btn--ghost ${noteText?'has-tooltip':''}" data-note="${item.tmdbId}|${item.mediaType}" title="Note" ${noteText?`data-tooltip="${noteText}"`:''}>📝</button>
        <button class="btn btn--sm btn--danger" data-rm="${item.tmdbId}|${item.mediaType}" title="Remove">\u2715</button>
      </div>
      <div class="list-poster-item__info">
        <div class="list-poster-item__title"><a href="#${route}" style="color:var(--text)">${escapeHtml(title)}</a></div>
        <div class="list-poster-item__sub">${year?year+' \u00b7 ':''}<span class="badge badge--${item.mediaType}">${item.mediaType}</span>${plays>0?' \u00b7 \u00d7'+plays:''}</div>
      </div>
    </div>`);
  }
  container.innerHTML = cards.join('');

  if (!searchQ) {
    Sortable.create(container, {
      animation: 150, ghostClass: 'sortable-ghost',
      onEnd: async () => {
        const newOrder = [...container.querySelectorAll('.list-poster-item')].map(el => {
          return list.items.find(i => i.tmdbId == el.dataset.tmdb && i.mediaType === el.dataset.type);
        }).filter(Boolean);
        await store.reorderList(listId, newOrder); await renderItems();
      }
    });
  }

  container.querySelectorAll('[data-pos-input]').forEach(inp => {
    inp.addEventListener('click', e => e.stopPropagation());
    inp.addEventListener('change', async () => {
      const row = inp.closest('.list-poster-item');
      await store.moveItemTo(listId, row.dataset.tmdb, row.dataset.type, parseInt(inp.value));
      await renderItems();
    });
  });

  container.querySelectorAll('[data-rm]').forEach(btn => {
    btn.addEventListener('click', async e => { e.preventDefault();
      const [tmdbId, mediaType] = btn.dataset.rm.split('|');
      await store.removeFromList(listId, tmdbId, mediaType); showToast('Removed', 'success'); await renderItems();
    });
  });

  container.querySelectorAll('[data-note]').forEach(btn => {
    btn.addEventListener('click', async e => { e.preventDefault();
      const [tmdbId, mediaType] = btn.dataset.note.split('|');
      const currentList = await store.getList(listId);
      const item = currentList.items.find(i => i.tmdbId == tmdbId && i.mediaType === mediaType);
      showModal('Note', `<textarea class="form-textarea" id="note-text">${escapeHtml(item?.notes || '')}</textarea>`, `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      document.getElementById('mc')?.addEventListener('click', hideModal);
      document.getElementById('ms')?.addEventListener('click', async () => { await store.updateListItemNote(listId, tmdbId, mediaType, document.getElementById('note-text').value); hideModal(); showToast('Saved', 'success'); await renderItems(); });
    });
  });
}
