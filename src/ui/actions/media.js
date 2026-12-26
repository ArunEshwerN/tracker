/* The one implementation of each media action: log, rate, watchlist, lists,
   notes, and the context menu that groups them. */

import * as store from '../../core/store.js';
import { escapeHtml, plural } from '../../core/utils.js';
import { localDay } from '../../core/progress.js';
import { refreshRoute } from '../../core/router.js';
import { showModal, hideModal } from '../modal.js';
import { showToast } from '../toast.js';
import { renderRating, initRating, ratingCaption } from '../rating.js';
import { openMenu } from '../primitives/menu.js';

export const refresh = () => refreshRoute({ preserveScroll: true });

const ratingArgs = item => (item.mediaType === 'episode'
  ? [item.showTmdbId, 'tv', item.seasonNumber, item.episodeNumber]
  : item.mediaType === 'season'
    ? [item.showTmdbId || item.tmdbId, 'tv', item.seasonNumber, null]
    : [item.tmdbId, item.mediaType, null, null]);

export const getItemRating = item => store.getRating(...ratingArgs(item));

async function saveRating(item, value) {
  const [id, type, season, episode] = ratingArgs(item);
  await store.setRating(id, type, value, season, episode);
}

export async function openRate(item, { heading = '', onSaved = refresh } = {}) {
  const current = await getItemRating(item);

  const overlay = showModal(
    escapeHtml(heading || `Rate ${item.title || 'this title'}`),
    renderRating(current, { id: 'rate-control' }),
    `${current ? '<button type="button" class="btn btn--ghost modal__lead" data-rating-clear>Clear rating</button>' : ''}
     <button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-rating-save>Save</button>`
  );

  let selected = current;
  initRating('rate-control', value => { selected = value; });

  const commit = async value => {
    await saveRating(item, value);
    hideModal();
    showToast(value ? `Rated ${value} / 10, ${ratingCaption(value)}` : 'Rating cleared', 'success');
    await onSaved?.(value);
  };

  overlay.querySelector('[data-rating-save]').addEventListener('click', () => commit(selected));
  overlay.querySelector('[data-rating-clear]')?.addEventListener('click', () => commit(null));
}

const toLocalInput = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  .toISOString().slice(0, 16);

/** Records a watch and offers Undo. `item` carries the history fields. */
export async function recordWatch(item, watchedAt, { onDone = refresh } = {}) {
  const { mediaType, tmdbId, title = '', posterPath = '' } = item;
  const record = await store.addWatch(mediaType === 'episode'
    ? {
      tmdbId: tmdbId || 0,
      mediaType,
      showTmdbId: item.showTmdbId,
      showTitle: item.showTitle || '',
      seasonNumber: item.seasonNumber,
      episodeNumber: item.episodeNumber,
      title,
      posterPath,
      stillPath: item.stillPath || '',
      watchedAt,
    }
    : { tmdbId, mediaType, title, posterPath, watchedAt });

  showToast(
    mediaType === 'episode' ? 'Episode marked as watched' : `Logged “${title || 'film'}”`,
    'success', 3200,
    { label: 'Undo', run: async () => { await store.removeWatch(record.id); await onDone?.(); } }
  );

  await onDone?.();
  return record;
}

export async function openLog(item, { heading = '', onDone = refresh } = {}) {
  const current = await getItemRating(item);
  const now = new Date();

  const overlay = showModal(
    escapeHtml(heading || `Log ${item.title || 'a watch'}`),
    `<div class="field">
       <span class="label" id="log-when">When did you watch it?</span>
       <div class="segmented" role="radiogroup" aria-labelledby="log-when">
         <label><input type="radio" name="when" value="now" checked><span>Now</span></label>
         <label><input type="radio" name="when" value="today"><span>Earlier today</span></label>
         <label><input type="radio" name="when" value="custom"><span>Another time</span></label>
       </div>
     </div>
     <div class="field" data-when="today" hidden>
       <label class="label" for="log-time">Time</label>
       <input type="time" class="input" id="log-time" value="${toLocalInput(now).slice(11)}">
     </div>
     <div class="field" data-when="custom" hidden>
       <label class="label" for="log-date">Date and time</label>
       <input type="datetime-local" class="input" id="log-date"
              value="${toLocalInput(now)}" max="${toLocalInput(now)}">
     </div>
     <div class="field" style="margin:0">
       <span class="label">Your rating (optional)</span>
       ${renderRating(current, { id: 'log-rating' })}
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-log-save>Save</button>`
  );

  let rating = current;
  initRating('log-rating', value => { rating = value; });

  const mode = () => overlay.querySelector('[name="when"]:checked').value;

  overlay.querySelectorAll('[name="when"]').forEach(input => input.addEventListener('change', () => {
    overlay.querySelectorAll('[data-when]').forEach(field => { field.hidden = field.dataset.when !== mode(); });
  }));

  const save = overlay.querySelector('[data-log-save]');
  save.addEventListener('click', async () => {
    let watchedAt;

    if (mode() === 'today') {
      const time = overlay.querySelector('#log-time').value;
      watchedAt = time ? new Date(`${localDay()}T${time}`) : null;
    } else if (mode() === 'custom') {
      const value = overlay.querySelector('#log-date').value;
      watchedAt = value ? new Date(value) : null;
    }

    if (watchedAt === null || watchedAt > new Date()) {
      showToast('Pick a time that has already happened', 'error');
      return;
    }

    save.disabled = true;
    if (rating !== current) await saveRating(item, rating);
    hideModal();
    await recordWatch(item, watchedAt?.toISOString(), { onDone });
  });
}

const sameListItem = (existing, item) =>
  existing.tmdbId == item.tmdbId
  && existing.mediaType === item.mediaType
  && existing.seasonNumber === item.seasonNumber
  && existing.episodeNumber === item.episodeNumber;

export async function isOnWatchlist(item) {
  const lists = await store.getLists();
  return Boolean(lists.find(list => list.isDefault)?.items.some(entry => sameListItem(entry, item)));
}

export async function toggleWatchlist(item, { onDone = refresh } = {}) {
  const watchlist = (await store.getLists()).find(list => list.isDefault);
  if (!watchlist) { showToast('No watchlist found', 'error'); return; }

  const existing = watchlist.items.find(entry => sameListItem(entry, item));

  if (existing) {
    await store.removeListItemById(watchlist.id, existing._id);
    showToast('Removed from watchlist', 'info');
  } else {
    await store.addToList(watchlist.id, item);
    showToast('Added to watchlist', 'success');
  }

  await onDone?.();
}

export async function openListPicker(item, { onDone = null } = {}) {
  const overlay = showModal(
    'Add to lists',
    `<div class="check-list" data-lists></div>
     <form class="field-row" data-new-list style="margin-top:16px">
       <input class="input" name="name" placeholder="New list name" aria-label="New list name" maxlength="80">
       <button type="submit" class="btn" style="flex:0 0 auto">Create and add</button>
     </form>`,
    `<button type="button" class="btn btn--primary" data-modal-cancel>Done</button>`
  );

  const host = overlay.querySelector('[data-lists]');

  const paint = async () => {
    const lists = await store.getLists();
    host.innerHTML = lists.length
      ? lists.map(list => `
        <label class="check-row">
          <input type="checkbox" class="check" data-list="${list.id}"
                 ${list.items.some(entry => sameListItem(entry, item)) ? 'checked' : ''}>
          <span>${escapeHtml(list.name)}</span>
          <small>${plural(list.items.length, 'item')}</small>
        </label>`).join('')
      : '<p class="muted">You have no lists yet.</p>';
  };

  host.addEventListener('change', async event => {
    const box = event.target.closest('[data-list]');
    if (!box) return;

    const id = box.dataset.list;
    if (box.checked) {
      await store.addToList(id, item);
    } else {
      const list = await store.getList(id);
      const entry = list.items.find(existing => sameListItem(existing, item));
      if (entry) await store.removeListItemById(id, entry._id);
    }

    await paint();
    host.querySelector(`[data-list="${id}"]`)?.focus();
    await onDone?.();
  });

  overlay.querySelector('[data-new-list]').addEventListener('submit', async event => {
    event.preventDefault();
    const input = event.target.elements.name;
    const name = input.value.trim();
    if (!name) return;

    const list = await store.createList(name);
    await store.addToList(list.id, item);
    input.value = '';
    await paint();
    await onDone?.();
  });

  await paint();
}

export async function openNote(mediaKey, mediaType, title, { onSaved = refresh } = {}) {
  const current = await store.getNotes(mediaKey, mediaType);

  const overlay = showModal(
    escapeHtml(title ? `Note on ${title}` : 'Your note'),
    `<textarea class="textarea" id="note-text" rows="6" aria-label="Your note"
               placeholder="What did you think?" autofocus>${escapeHtml(current)}</textarea>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-note-save>Save note</button>`
  );

  overlay.querySelector('[data-note-save]').addEventListener('click', async () => {
    await store.setNotes(mediaKey, mediaType, overlay.querySelector('#note-text').value.trim());
    hideModal();
    showToast('Note saved', 'success');
    await onSaved?.();
  });
}

/**
 * Context menu for a title. Only the actions that are passed appear.
 *   item      — list/history descriptor ({ tmdbId, mediaType, title, … })
 *   note      — { key, type }
 *   artwork   — [{ label, run }]
 *   links     — [{ label, href }]
 */
export async function openMediaMenu(anchor, {
  item, log = true, rate = true, watchlist = true, note = null, artwork = [], links = [], extra = [],
} = {}) {
  const listed = watchlist && item ? await isOnWatchlist(item) : false;
  const external = links.filter(link => link.href);

  openMenu(anchor, [
    ...extra,
    item && log && { label: 'Log a watch', icon: 'check', run: () => openLog(item) },
    item && rate && { label: 'Rate', icon: 'star', run: () => openRate(item) },
    item && watchlist && {
      label: listed ? 'Remove from watchlist' : 'Add to watchlist',
      icon: 'bookmark',
      run: () => toggleWatchlist(item),
    },
    item && { label: 'Add to list', icon: 'plus', run: () => openListPicker(item) },
    note && { label: 'Add a note', icon: 'note', run: () => openNote(note.key, note.type, item?.title) },
    artwork.length && 'separator',
    ...artwork.map(entry => ({ icon: 'image', ...entry })),
    external.length && 'separator',
    external.length && { heading: 'Open externally' },
    ...external.map(link => ({ label: link.label, href: link.href, icon: 'link' })),
  ], { label: item?.title || 'Actions' });
}
