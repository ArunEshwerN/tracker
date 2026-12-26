/* Lists — artwork-led covers, reorderable by drag or from each card's menu. */

import Sortable from 'sortablejs';
import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, plural } from '../core/utils.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { emptyState } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { openMenu } from '../ui/primitives/menu.js';
import { enhance } from '../ui/motion.js';

let suppressNavigationUntil = 0;

async function coverArt(list) {
  const art = [];

  for (const item of list.items.slice(0, 8)) {
    if (art.length === 4) break;

    if (item.mediaType === 'person') {
      const cached = await store.getCached(item.tmdbId, 'person');
      if (cached?.profile_path) art.push(tmdb.IMG.profile(cached.profile_path, 'w185'));
      continue;
    }

    const isPart = item.mediaType === 'episode' || item.mediaType === 'season';
    const cached = await store.getCached(
      isPart ? (item.showTmdbId || item.tmdbId) : item.tmdbId,
      isPart ? 'tv' : item.mediaType,
    );
    const season = item.mediaType === 'season'
      ? cached?.seasons?.find(entry => entry.season_number === item.seasonNumber)
      : null;
    const path = season?.poster_path || cached?.poster_path || item.posterPath;

    if (path) art.push(tmdb.IMG.poster(path, 'w342'));
  }

  return art;
}

async function listsHtml() {
  const lists = await store.getLists();

  if (!lists.length) {
    return emptyState({
      title: 'No lists yet',
      text: 'Lists are how you keep a marathon, a director run or a "someday" pile together.',
      iconName: 'lists',
    });
  }

  const covers = await Promise.all(lists.map(coverArt));

  return `<div class="lib-lists" id="lists-grid">
    ${lists.map((list, index) => `
      <article class="lib-list" data-id="${escapeHtml(String(list.id))}">
        <a class="lib-list__link" href="#/lists/${escapeHtml(String(list.id))}" draggable="false">
          <span class="lib-list__cover">
            ${covers[index].length
              ? covers[index].map(art => `<img src="${art}" alt="" loading="lazy" draggable="false">`).join('')
              : '<span class="noart">Empty list</span>'}
          </span>
          <span class="lib-list__name">${escapeHtml(list.name)}</span>
          <span class="lib-list__meta">${plural(list.items.length, 'item')}${list.isDefault ? ' · Watchlist' : ''}</span>
          ${list.description ? `<span class="lib-list__desc clamp-2">${escapeHtml(list.description)}</span>` : ''}
        </a>
        <button type="button" class="icon-btn lib-list__more" data-list-menu="${escapeHtml(String(list.id))}"
                aria-label="Actions for ${escapeHtml(list.name)}" aria-haspopup="menu">${icon('more')}</button>
      </article>`).join('')}
  </div>`;
}

export async function render() {
  const body = await listsHtml();

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Lists</h1>
        <p class="page-sub">Your collections, in your order.</p>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn--primary" id="create-list">${icon('plus')} New list</button>
      </div>
    </div>
    <div id="lists-host">${body}</div>
  </div>`;
}

export function init() {
  document.getElementById('create-list')?.addEventListener('click', () => openListForm());

  const host = document.getElementById('lists-host');

  host?.addEventListener('click', event => {
    const button = event.target.closest('[data-list-menu]');
    if (button) {
      openCardMenu(button, button.dataset.listMenu);
      return;
    }

    if (Date.now() < suppressNavigationUntil && event.target.closest('a')) event.preventDefault();
  });

  bindSortable();
}

async function repaint(focusId = null) {
  const host = document.getElementById('lists-host');
  if (!host) return;

  host.innerHTML = await listsHtml();
  bindSortable();
  enhance(host);
  if (focusId) host.querySelector(`[data-list-menu="${focusId}"]`)?.focus();
}

function bindSortable() {
  const grid = document.getElementById('lists-grid');
  if (!grid || grid.children.length < 2) return;

  Sortable.create(grid, {
    animation: 180,
    draggable: '.lib-list',
    filter: '.lib-list__more',
    preventOnFilter: false,
    ghostClass: 'sortable-ghost',
    // Touch scrolling must win over an accidental drag.
    delay: 180,
    delayOnTouchOnly: true,
    onEnd: async event => {
      if (event.oldIndex === event.newIndex) return;

      suppressNavigationUntil = Date.now() + 320;
      await store.reorderLists([...grid.querySelectorAll('.lib-list')].map(node => node.dataset.id));
      showToast('List order saved', 'success', 1600);
    },
  });
}

async function openCardMenu(anchor, id) {
  const lists = await store.getLists();
  const at = lists.findIndex(list => String(list.id) === id);
  const list = lists[at];
  if (!list) return;

  const move = async by => {
    const order = lists.map(entry => entry.id);
    [order[at], order[at + by]] = [order[at + by], order[at]];
    await store.reorderLists(order);
    await repaint(id);
  };

  openMenu(anchor, [
    at > 0 && { label: 'Move earlier', icon: 'chevLeft', run: () => move(-1) },
    at < lists.length - 1 && { label: 'Move later', icon: 'chevRight', run: () => move(1) },
    { label: 'Edit details', icon: 'edit', run: () => openListForm(list) },
    !list.isDefault && 'separator',
    !list.isDefault && {
      label: 'Delete list',
      icon: 'trash',
      danger: true,
      run: async () => {
        const ok = await confirmModal({
          title: 'Delete this list?',
          message: 'The list goes away. The titles inside stay in your history and other lists.',
          confirmLabel: 'Delete list',
          danger: true,
        });
        if (!ok) return;

        await store.deleteList(list.id);
        showToast('List deleted', 'info');
        await repaint();
      },
    },
  ], { label: list.name });
}

function openListForm(list = null) {
  const overlay = showModal(
    list ? 'Edit list' : 'Create a list',
    `<div class="field">
       <label class="label" for="list-name">Name</label>
       <input class="input" id="list-name" placeholder="Sunday noir marathon"
              value="${escapeHtml(list?.name || '')}" autofocus>
     </div>
     <div class="field" style="margin:0">
       <label class="label" for="list-desc">Description</label>
       <textarea class="textarea" id="list-desc"
                 placeholder="Optional — what ties these together?">${escapeHtml(list?.description || '')}</textarea>
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-list-save>${list ? 'Save' : 'Create list'}</button>`
  );

  overlay.querySelector('[data-list-save]').addEventListener('click', async () => {
    const name = overlay.querySelector('#list-name').value.trim();
    const description = overlay.querySelector('#list-desc').value.trim();
    if (!name) { showToast('Give the list a name', 'error'); return; }

    if (list) await store.updateList(list.id, { name, description });
    else await store.createList(name, description);

    hideModal();
    showToast(list ? 'List updated' : 'List created', 'success');
    await repaint();
  });
}
