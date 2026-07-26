import Sortable from 'sortablejs';
import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { formatDate, escapeHtml, plural } from '../core/utils.js';
import { showModal, hideModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { emptyState } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { downloadText } from '../services/exports.js';

let suppressNavigationUntil = 0;

async function deckArt(list) {
  const art = [];

  for (const item of list.items.slice(0, 5)) {
    if (item.mediaType === 'person') {
      const cached = await store.getCached(item.tmdbId, 'person');
      art.push(cached?.profile_path ? tmdb.IMG.profile(cached.profile_path, 'w185') : null);
      continue;
    }

    if (item.mediaType === 'season') {
      const cached = await store.getCached(item.showTmdbId || item.tmdbId, 'tv');
      const seasonMeta = cached?.seasons?.find(season => season.season_number === item.seasonNumber);

      art.push(seasonMeta?.poster_path
        ? tmdb.IMG.poster(seasonMeta.poster_path, 'w342')
        : cached?.poster_path ? tmdb.IMG.poster(cached.poster_path, 'w342') : null);
      continue;
    }

    const cacheType = item.mediaType === 'episode' ? 'tv' : item.mediaType;
    const cacheId = item.mediaType === 'episode' ? (item.showTmdbId || item.tmdbId) : item.tmdbId;
    const cached = await store.getCached(cacheId, cacheType);

    art.push(cached?.poster_path ? tmdb.IMG.poster(cached.poster_path, 'w342') : null);
  }

  return art.filter(Boolean);
}

export async function render() {
  const lists = await store.getLists();
  const decks = [];

  for (const list of lists) decks.push(await deckArt(list));

  const totalItems = lists.reduce((sum, list) => sum + list.items.length, 0);

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Your <em>lists</em></h1>
        <p class="page-sub">
          ${plural(lists.length, 'list')} · ${plural(totalItems, 'item')}.
          Drag a card to reorder — the order is yours.
        </p>
      </div>
      <div class="btn-row">
        <button class="btn btn--primary" id="create-list">${icon('plus')} New list</button>
        <button class="btn" id="export-data">${icon('download')} Export data</button>
      </div>
    </div>

    ${lists.length === 0
      ? emptyState({
        title: 'No lists yet',
        text: 'Lists are how you keep a marathon, a director run or a "someday" pile together.',
        iconName: 'lists',
      })
      : `<div class="grid grid--wide" id="lists-grid">
        ${lists.map((list, index) => `
          <article class="list-card" data-id="${list.id}" data-reveal>
            ${decks[index].length > 0
              ? `<div class="deck">${decks[index].map(art =>
                `<div class="deck__c"><img src="${art}" alt="" loading="lazy"></div>`).join('')}</div>`
              : `<div class="deck"><div class="deck__c" style="flex:1 0 100%">
                   <div class="noart">Empty list</div>
                 </div></div>`}
            <div class="list-card__name">
              ${escapeHtml(list.name)}
              ${list.isDefault ? '<span class="badge badge--watched">watchlist</span>' : ''}
            </div>
            <div class="list-card__desc clamp-2">${escapeHtml(list.description) || 'No description'}</div>
            <div class="list-card__meta">
              <span>${plural(list.items.length, 'item')}</span>
              <span>Updated ${formatDate(list.updatedAt)}</span>
            </div>
          </article>`).join('')}
      </div>`}
  </div>`;
}

export function init() {
  document.getElementById('create-list')?.addEventListener('click', () => {
    showModal(
      'Create a list',
      `<div class="field">
         <label class="label" for="new-list-name">Name</label>
         <input class="input" id="new-list-name" placeholder="Sunday noir marathon" autofocus>
       </div>
       <div class="field" style="margin:0">
         <label class="label" for="new-list-desc">Description</label>
         <textarea class="textarea" id="new-list-desc" placeholder="Optional — what ties these together?"></textarea>
       </div>`,
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-create>Create list</button>`
    );

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-create]')?.addEventListener('click', async () => {
      const name = document.getElementById('new-list-name')?.value.trim();
      if (!name) { showToast('Give the list a name', 'error'); return; }

      await store.createList(name, document.getElementById('new-list-desc')?.value.trim());
      hideModal();
      showToast('List created', 'success');
      location.hash = '/lists';
      location.reload();
    });
  });

  document.getElementById('export-data')?.addEventListener('click', async () => {
    const data = await store.exportAll();
    downloadText(`whu-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
    showToast('Export downloaded', 'success');
  });

  const grid = document.getElementById('lists-grid');

  if (grid && grid.querySelectorAll('.list-card[data-id]').length > 1) {
    Sortable.create(grid, {
      animation: 180,
      draggable: '.list-card[data-id]',
      ghostClass: 'sortable-ghost',
      onEnd: async event => {
        if (event.oldIndex === event.newIndex) return;

        suppressNavigationUntil = Date.now() + 320;
        const order = [...grid.querySelectorAll('.list-card[data-id]')].map(card => card.dataset.id);

        await store.reorderLists(order);
        showToast('List order saved', 'success', 1600);
      },
    });
  }

  document.querySelectorAll('.list-card[data-id]').forEach(card => {
    card.addEventListener('click', event => {
      if (Date.now() < suppressNavigationUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      location.hash = `/lists/${card.dataset.id}`;
    });
  });
}
