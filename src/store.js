import Dexie from 'dexie';
import * as api from './api.js';

/* ===== DATABASE SETUP ===== */
const db = new Dexie('WatchHistoryUltimatum');
db.version(1).stores({
  history:     '++_id, id, tmdbId, mediaType, showTmdbId, watchedAt',
  lists:       'id, isDefault',
  listItems:   '++_id, listId, tmdbId, mediaType, [listId+tmdbId+mediaType]',
  ratings:     'key',
  cache:       'key, at',
  progress:    'showId, status',
  notes:       'key',
  customMedia: 'key',
});

export { db };

/* ===== AUTO-SAVE (debounced) ===== */
let saveTimer = null;
async function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const data = await exportAll();
      await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
    } catch { /* dev server not running, skip */ }
  }, 2000);
}

function getListPositionValue(list) {
  const position = Number(list?.position);
  return Number.isFinite(position) && position > 0 ? position : null;
}

function sortListsByPosition(lists) {
  return lists
    .map((list, index) => ({
      list,
      index,
      position: getListPositionValue(list) ?? Number.POSITIVE_INFINITY,
    }))
    .sort((a, b) => a.position - b.position || a.index - b.index)
    .map(({ list }, index) => ({ ...list, position: index + 1 }));
}

async function normalizeListPositions() {
  const currentLists = await db.lists.toArray();
  if (currentLists.length === 0) return { lists: [], changed: false };

  const normalizedLists = sortListsByPosition(currentLists);
  const currentById = new Map(currentLists.map(list => [list.id, list]));
  const updates = normalizedLists.filter(list => getListPositionValue(currentById.get(list.id)) !== list.position);

  if (updates.length > 0) {
    await db.transaction('rw', db.lists, async () => {
      for (const list of updates) {
        await db.lists.update(list.id, { position: list.position });
      }
    });
  }

  return { lists: normalizedLists, changed: updates.length > 0 };
}

/* ===== HISTORY ===== */
export async function getHistory() {
  return db.history.orderBy('watchedAt').reverse().toArray();
}

export async function addWatch(entry) {
  const record = {
    ...entry,
    id: entry.id || crypto.randomUUID(),
    watchedAt: entry.watchedAt || new Date().toISOString(),
  };
  await db.history.add(record);
  // Auto-track TV progress
  if (entry.mediaType === 'episode' && entry.showTmdbId) {
    const p = await getProgress(entry.showTmdbId);
    if (!p || p.status === 'watching') {
      await setProgress(entry.showTmdbId, 'watching', entry.showTitle || '');
    }
  }
  scheduleSave();
  return record;
}

export async function removeWatch(id) {
  await db.history.where('id').equals(id).delete();
  scheduleSave();
}

export async function nukeHistory() {
  await db.history.clear();
  scheduleSave();
}

export async function sortHistory() { /* no-op: Dexie always returns sorted via orderBy */ }

export async function updateWatchNote(id, notes) {
  const entry = await db.history.where('id').equals(id).first();
  if (entry) {
    await db.history.update(entry._id, { notes });
    scheduleSave();
  }
}

export async function getPlayCount(tmdbId, mediaType) {
  return db.history.where({ tmdbId: Number(tmdbId), mediaType }).count();
}

export async function getEpisodeWatched(showId, sn, en) {
  const match = await db.history.where({ showTmdbId: Number(showId) })
    .filter(e => e.seasonNumber === sn && e.episodeNumber === en)
    .first();
  return !!match;
}

export async function getShowWatchedEpisodes(showId) {
  return db.history.where({ showTmdbId: Number(showId) })
    .filter(e => e.mediaType === 'episode')
    .toArray();
}

function getHistoryYearLabel(cached) {
  if (!cached) return '';
  const isShow = !!cached.first_air_date || !!cached.last_air_date;
  if (isShow) {
    const startYear = cached.first_air_date?.slice(0, 4) || '';
    if (!startYear) return '';
    const endYear = cached.status === 'Ended' ? (cached.last_air_date?.slice(0, 4) || '') : '';
    return `${startYear}${endYear ? `–${endYear}` : '–'}`;
  }
  return cached.release_date?.slice(0, 4) || '';
}

function getEpisodeCode(seasonNumber, episodeNumber) {
  const safeSeason = Number.isFinite(Number(seasonNumber)) ? Number(seasonNumber) : 0;
  const safeEpisode = Number.isFinite(Number(episodeNumber)) ? Number(episodeNumber) : 0;
  return `${safeSeason}x${String(safeEpisode).padStart(2, '0')}`;
}

function isEpisodeCodeOnlyTitle(title, seasonNumber, episodeNumber) {
  const rawTitle = String(title || '').trim().toLowerCase();
  if (!rawTitle) return true;
  const code = getEpisodeCode(seasonNumber, episodeNumber).toLowerCase();
  const imdbStyleCode = `s${String(Number(seasonNumber) || 0).padStart(2, '0')}e${String(Number(episodeNumber) || 0).padStart(2, '0')}`.toLowerCase();
  return rawTitle === code || rawTitle === imdbStyleCode;
}

function getEpisodeTitleLabel(entry) {
  const rawTitle = String(entry?.title || '').trim();
  if (!isEpisodeCodeOnlyTitle(rawTitle, entry?.seasonNumber, entry?.episodeNumber)) return rawTitle;
  if (Number.isFinite(Number(entry?.episodeNumber))) return `Episode ${Number(entry.episodeNumber)}`;
  return 'Episode';
}

export async function getHistoryEntryDisplay(entry, cachedItem = undefined) {
  const whenText = entry?.watchedAt || '';
  const isEpisode = entry?.mediaType === 'episode';
  const cached = cachedItem === undefined
    ? await getCached(isEpisode ? entry?.showTmdbId : entry?.tmdbId, isEpisode ? 'tv' : 'movie')
    : cachedItem;

  if (isEpisode) {
    const showTitle = String(entry?.showTitle || cached?.name || 'Unknown Show').trim();
    const yearLabel = getHistoryYearLabel(cached);
    return {
      itemTitle: yearLabel ? `${showTitle} (${yearLabel})` : showTitle,
      detailLabel: `${getEpisodeCode(entry?.seasonNumber, entry?.episodeNumber)} ${getEpisodeTitleLabel(entry)}`.trim(),
      whenText,
    };
  }

  const movieTitle = String(entry?.title || cached?.title || 'Unknown').trim();
  const yearLabel = getHistoryYearLabel(cached);
  return {
    itemTitle: yearLabel ? `${movieTitle} (${yearLabel})` : movieTitle,
    detailLabel: '',
    whenText,
  };
}

/* ===== LISTS ===== */
export async function getLists() {
  const { lists, changed } = await normalizeListPositions();
  if (lists.length === 0) return [];
  if (changed) scheduleSave();
  for (const list of lists) {
    list.items = await db.listItems.where('listId').equals(list.id).sortBy('position');
  }
  return lists;
}

export async function getList(id) {
  const { changed } = await normalizeListPositions();
  if (changed) scheduleSave();
  const list = await db.lists.get(id);
  if (!list) return null;
  list.items = await db.listItems.where('listId').equals(list.id).sortBy('position');
  return list;
}

export async function createList(name, desc = '', isDefault = false) {
  const { lists, changed } = await normalizeListPositions();
  if (changed) scheduleSave();
  const list = {
    id: crypto.randomUUID(),
    name,
    description: desc,
    isDefault,
    position: lists.length + 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await db.lists.add(list);
  list.items = [];
  scheduleSave();
  return list;
}

export async function updateList(id, updates) {
  await db.lists.update(id, { ...updates, updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(id);
}

export async function deleteList(id) {
  await db.lists.delete(id);
  await db.listItems.where('listId').equals(id).delete();
  await normalizeListPositions();
  scheduleSave();
}

export async function reorderLists(listIds) {
  const { lists: currentLists, changed } = await normalizeListPositions();
  if (changed) scheduleSave();
  const currentById = new Map(currentLists.map(list => [list.id, list]));
  const orderedIds = [];
  const seenIds = new Set();

  for (const id of listIds) {
    if (!currentById.has(id) || seenIds.has(id)) continue;
    orderedIds.push(id);
    seenIds.add(id);
  }

  for (const list of currentLists) {
    if (seenIds.has(list.id)) continue;
    orderedIds.push(list.id);
  }

  await db.transaction('rw', db.lists, async () => {
    for (let i = 0; i < orderedIds.length; i++) {
      await db.lists.update(orderedIds[i], { position: i + 1 });
    }
  });

  scheduleSave();
  return await getLists();
}

export async function addToList(listId, item) {
  const list = await db.lists.get(listId);
  if (!list) return null;
  // Uniqueness check
  const existing = await db.listItems.where({ listId, tmdbId: item.tmdbId, mediaType: item.mediaType }).toArray();
  const exists = existing.find(i => {
    if (item.mediaType === 'episode') return i.seasonNumber === item.seasonNumber && i.episodeNumber === item.episodeNumber;
    if (item.mediaType === 'season') return i.seasonNumber === item.seasonNumber;
    return true;
  });
  if (exists) return await getList(listId);
  const count = await db.listItems.where('listId').equals(listId).count();
  await db.listItems.add({ ...item, listId, position: count + 1, addedAt: new Date().toISOString(), notes: '' });
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function removeFromList(listId, tmdbId, mediaType) {
  const items = await db.listItems.where({ listId, tmdbId: Number(tmdbId), mediaType }).toArray();
  for (const item of items) await db.listItems.delete(item._id);
  // Reorder remaining
  const remaining = await db.listItems.where('listId').equals(listId).sortBy('position');
  for (let i = 0; i < remaining.length; i++) await db.listItems.update(remaining[i]._id, { position: i + 1 });
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function removeListItemById(listId, itemId) {
  await db.listItems.delete(Number(itemId));
  const remaining = await db.listItems.where('listId').equals(listId).sortBy('position');
  for (let i = 0; i < remaining.length; i++) await db.listItems.update(remaining[i]._id, { position: i + 1 });
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function reorderList(listId, newItems) {
  // Delete old items and re-add with new positions
  await db.listItems.where('listId').equals(listId).delete();
  for (let i = 0; i < newItems.length; i++) {
    await db.listItems.add({ ...newItems[i], listId, position: i + 1 });
  }
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function moveItemTo(listId, tmdbId, mediaType, newPos) {
  const items = await db.listItems.where('listId').equals(listId).sortBy('position');
  const idx = items.findIndex(i => i.tmdbId == tmdbId && i.mediaType === mediaType);
  if (idx === -1) return await getList(listId);
  const [item] = items.splice(idx, 1);
  const insertIdx = Math.max(0, Math.min(newPos - 1, items.length));
  items.splice(insertIdx, 0, item);
  for (let i = 0; i < items.length; i++) await db.listItems.update(items[i]._id, { position: i + 1 });
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function moveListItemTo(listId, itemId, newPos) {
  const items = await db.listItems.where('listId').equals(listId).sortBy('position');
  const idx = items.findIndex(i => i._id === Number(itemId));
  if (idx === -1) return await getList(listId);
  const [item] = items.splice(idx, 1);
  const insertIdx = Math.max(0, Math.min(newPos - 1, items.length));
  items.splice(insertIdx, 0, item);
  for (let i = 0; i < items.length; i++) await db.listItems.update(items[i]._id, { position: i + 1 });
  await db.lists.update(listId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return await getList(listId);
}

export async function updateListItemNote(listId, tmdbId, mediaType, notes) {
  const items = await db.listItems.where({ listId, tmdbId: Number(tmdbId), mediaType }).toArray();
  if (items.length > 0) {
    await db.listItems.update(items[0]._id, { notes });
    scheduleSave();
  }
}

export async function updateListItemNoteById(itemId, notes) {
  await db.listItems.update(Number(itemId), { notes });
  scheduleSave();
}

export async function moveItemToList(sourceListId, itemId, targetListId) {
  const item = await db.listItems.get(Number(itemId));
  if (!item) return null;

  // Check uniqueness in target list
  const existing = await db.listItems.where({ listId: targetListId, tmdbId: item.tmdbId, mediaType: item.mediaType }).toArray();
  const duplicate = existing.find(i => {
    if (item.mediaType === 'episode') return i.seasonNumber === item.seasonNumber && i.episodeNumber === item.episodeNumber;
    if (item.mediaType === 'season') return i.seasonNumber === item.seasonNumber;
    return true;
  });
  if (duplicate) return { error: 'duplicate' };

  // Add to target
  const targetCount = await db.listItems.where('listId').equals(targetListId).count();
  const { _id, listId: _oldListId, position: _oldPos, ...itemData } = item;
  await db.listItems.add({ ...itemData, listId: targetListId, position: targetCount + 1, addedAt: new Date().toISOString() });

  // Remove from source and reorder
  await db.listItems.delete(Number(itemId));
  const remaining = await db.listItems.where('listId').equals(sourceListId).sortBy('position');
  for (let i = 0; i < remaining.length; i++) await db.listItems.update(remaining[i]._id, { position: i + 1 });

  // Update timestamps
  await db.lists.update(sourceListId, { updatedAt: new Date().toISOString() });
  await db.lists.update(targetListId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return { ok: true };
}

export async function copyItemToList(itemId, targetListId) {
  const item = await db.listItems.get(Number(itemId));
  if (!item) return null;

  // Check uniqueness in target list
  const existing = await db.listItems.where({ listId: targetListId, tmdbId: item.tmdbId, mediaType: item.mediaType }).toArray();
  const duplicate = existing.find(i => {
    if (item.mediaType === 'episode') return i.seasonNumber === item.seasonNumber && i.episodeNumber === item.episodeNumber;
    if (item.mediaType === 'season') return i.seasonNumber === item.seasonNumber;
    return true;
  });
  if (duplicate) return { error: 'duplicate' };

  // Add to target
  const targetCount = await db.listItems.where('listId').equals(targetListId).count();
  const { _id, listId: _oldListId, position: _oldPos, ...itemData } = item;
  await db.listItems.add({ ...itemData, listId: targetListId, position: targetCount + 1, addedAt: new Date().toISOString() });

  await db.lists.update(targetListId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return { ok: true };
}

export async function bulkMoveItemsToList(sourceListId, itemIds, targetListId) {
  let moved = 0, skipped = 0;
  for (const id of itemIds) {
    const result = await moveItemToList(sourceListId, id, targetListId);
    if (result?.ok) moved++;
    else skipped++;
  }
  return { moved, skipped };
}

export async function bulkCopyItemsToList(itemIds, targetListId) {
  let copied = 0, skipped = 0;
  for (const id of itemIds) {
    const result = await copyItemToList(id, targetListId);
    if (result?.ok) copied++;
    else skipped++;
  }
  return { copied, skipped };
}

/* ===== RATINGS ===== */
export async function getRatings() {
  const all = await db.ratings.toArray();
  const obj = {};
  for (const r of all) obj[r.key] = { rating: r.rating, at: r.at };
  return obj;
}

export async function setRating(tmdbId, mediaType, rating, sn = null, en = null) {
  let key = `${mediaType}_${tmdbId}`;
  if (sn !== null) key += `_s${sn}`;
  if (en !== null) key += `_e${en}`;
  await db.ratings.put({ key, tmdbId, mediaType, rating, sn, en, at: new Date().toISOString() });
  scheduleSave();
}

export async function getRating(tmdbId, mediaType, sn = null, en = null) {
  let key = `${mediaType}_${tmdbId}`;
  if (sn !== null) key += `_s${sn}`;
  if (en !== null) key += `_e${en}`;
  const r = await db.ratings.get(key);
  return r?.rating || null;
}

/* ===== NOTES (global per item) ===== */
export async function getNotes(tmdbId, mediaType) {
  const r = await db.notes.get(`${mediaType}_${tmdbId}`);
  return r?.text || '';
}
export async function setNotes(tmdbId, mediaType, text) {
  await db.notes.put({ key: `${mediaType}_${tmdbId}`, text });
  scheduleSave();
}

/* ===== CUSTOM POSTER / BACKGROUND ===== */
export async function getCustomMedia(tmdbId, mediaType) {
  const r = await db.customMedia.get(`${mediaType}_${tmdbId}`);
  return r || {};
}
export async function setCustomMedia(tmdbId, mediaType, data) {
  const key = `${mediaType}_${tmdbId}`;
  const existing = await db.customMedia.get(key) || {};
  await db.customMedia.put({ key, ...existing, ...data });
  scheduleSave();
}
export async function clearCustomMedia(tmdbId, mediaType, field) {
  const key = `${mediaType}_${tmdbId}`;
  const existing = await db.customMedia.get(key);
  if (existing) {
    delete existing[field];
    await db.customMedia.put(existing);
    scheduleSave();
  }
}

/* ===== TV PROGRESS ===== */
export async function getAllProgress() {
  const all = await db.progress.toArray();
  const obj = {};
  for (const p of all) obj[p.showId] = p;
  return obj;
}

export async function getProgress(showId) {
  return await db.progress.get(String(showId)) || null;
}

export async function setProgress(showId, status, title = '') {
  const existing = await db.progress.get(String(showId));
  await db.progress.put({
    showId: String(showId),
    status,
    title: title || existing?.title || '',
    updatedAt: new Date().toISOString(),
    addedAt: existing?.addedAt || new Date().toISOString(),
  });
  scheduleSave();
}

/* ===== CACHE (not auto-saved to JSON) ===== */
const CACHE_TTL = 30 * 86400000;

export async function getCached(tmdbId, mediaType) {
  const key = `${mediaType}_${tmdbId}`;
  const e = await db.cache.get(key);
  if (!e) return null;
  if (Date.now() - new Date(e.at).getTime() > CACHE_TTL) return null;
  return e.data;
}

export async function setCache(tmdbId, mediaType, data) {
  const key = `${mediaType}_${tmdbId}`;
  await db.cache.put({ key, data, at: new Date().toISOString() });
}

export async function compactCache() { return 0; /* no-op: Dexie has no size issues */ }

function getTvEpisodeRuntimeHint(show) {
  const candidates = [
    ...(Array.isArray(show?.episode_run_time) ? show.episode_run_time : []),
    show?.last_episode_to_air?.runtime,
    show?.next_episode_to_air?.runtime,
  ]
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value > 0);

  return candidates.length > 0 ? Math.round(candidates.reduce((sum, value) => sum + value, 0) / candidates.length) : 0;
}

async function ensureTvRuntimeSource(showId, showData = undefined) {
  let show = showData || await getCached(showId, 'tv');
  if (!show) return null;

  const hasEpisodeCounts = Number.isFinite(Number(show.number_of_episodes)) && Number(show.number_of_episodes) > 0;
  const hasSeasonMeta = Array.isArray(show.seasons) && show.seasons.length > 0;
  const hasRuntimeHint = getTvEpisodeRuntimeHint(show) > 0;
  if (hasEpisodeCounts && (hasSeasonMeta || hasRuntimeHint)) return show;

  try {
    const fresh = await api.getTV(showId);
    show = {
      ...show,
      ...fresh,
      _runtimeMinutes: show?._runtimeMinutes,
      _seasonRuntimeMinutes: show?._seasonRuntimeMinutes,
    };
    await setCache(showId, 'tv', show);
  } catch {
    return show;
  }

  return show;
}

async function persistTvRuntimeCache(showId, show, updates) {
  const merged = {
    ...show,
    ...updates,
    _seasonRuntimeMinutes: {
      ...(show?._seasonRuntimeMinutes || {}),
      ...(updates?._seasonRuntimeMinutes || {}),
    },
  };
  await setCache(showId, 'tv', merged);
  return merged;
}

export async function getSeasonRuntimeMinutes(showId, seasonNumber, showData = undefined) {
  let show = await ensureTvRuntimeSource(showId, showData);
  if (!show) return 0;

  const cachedRuntime = Number(show?._seasonRuntimeMinutes?.[seasonNumber]);
  if (Number.isFinite(cachedRuntime) && cachedRuntime > 0) return cachedRuntime;

  const seasonMeta = show.seasons?.find(season => season.season_number === Number(seasonNumber));
  const hintedEpisodeRuntime = getTvEpisodeRuntimeHint(show);

  if (seasonMeta?.episode_count > 0 && hintedEpisodeRuntime > 0) {
    const estimatedRuntime = seasonMeta.episode_count * hintedEpisodeRuntime;
    show = await persistTvRuntimeCache(showId, show, {
      _seasonRuntimeMinutes: { [seasonNumber]: estimatedRuntime },
    });
    return estimatedRuntime;
  }

  const fallbackEpisodeRuntime = hintedEpisodeRuntime || 45;

  try {
    const season = await api.getSeason(showId, seasonNumber);
    const total = (season.episodes || []).reduce((sum, episode) => {
      const runtime = Number(episode?.runtime);
      return sum + (Number.isFinite(runtime) && runtime > 0 ? runtime : fallbackEpisodeRuntime);
    }, 0);
    if (total > 0) {
      await persistTvRuntimeCache(showId, show, {
        _seasonRuntimeMinutes: { [seasonNumber]: total },
      });
    }
    return total;
  } catch {
    return (seasonMeta?.episode_count || 0) * fallbackEpisodeRuntime;
  }
}

export async function getTvTotalRuntimeMinutes(showId, showData = undefined) {
  let show = await ensureTvRuntimeSource(showId, showData);
  if (!show) return 0;

  const cachedRuntime = Number(show?._runtimeMinutes);
  if (Number.isFinite(cachedRuntime) && cachedRuntime > 0) return cachedRuntime;

  const hintedEpisodeRuntime = getTvEpisodeRuntimeHint(show);
  const episodeCount = Number(show.number_of_episodes) || 0;

  if (episodeCount > 0 && hintedEpisodeRuntime > 0) {
    const estimatedRuntime = episodeCount * hintedEpisodeRuntime;
    await persistTvRuntimeCache(showId, show, { _runtimeMinutes: estimatedRuntime });
    return estimatedRuntime;
  }

  const seasons = (show.seasons || []).filter(season => season.season_number > 0 && (season.episode_count || 0) > 0);
  let total = 0;

  for (const season of seasons) {
    total += await getSeasonRuntimeMinutes(showId, season.season_number, show);
  }

  if (total <= 0 && episodeCount > 0) total = episodeCount * (hintedEpisodeRuntime || 45);
  if (total > 0) await persistTvRuntimeCache(showId, show, { _runtimeMinutes: total });
  return total;
}

/* ===== MOVE/COPY BETWEEN LISTS ===== */
export async function transferItemsBetweenLists(sourceListId, itemIds, targetListId, keepInSource = false) {
  const sourceItems = await db.listItems.where('listId').equals(sourceListId).toArray();
  const itemsToTransfer = sourceItems.filter(item => itemIds.includes(item._id));

  let added = 0;
  for (const item of itemsToTransfer) {
    const { _id, listId, position, addedAt, ...transferData } = item;
    const targetList = await getList(targetListId);
    const before = targetList?.items.length || 0;
    const result = await addToList(targetListId, transferData);
    if ((result?.items.length || 0) > before) added++;
  }

  if (!keepInSource) {
    for (const itemId of itemIds) {
      await db.listItems.delete(Number(itemId));
    }
    const remaining = await db.listItems.where('listId').equals(sourceListId).sortBy('position');
    for (let i = 0; i < remaining.length; i++) {
      await db.listItems.update(remaining[i]._id, { position: i + 1 });
    }
    await db.lists.update(sourceListId, { updatedAt: new Date().toISOString() });
    scheduleSave();
  }

  return { transferred: added, total: itemsToTransfer.length };
}

/* ===== EXPORT / IMPORT ===== */
export async function exportAll() {
  const { lists } = await normalizeListPositions();
  return {
    history: await db.history.toArray(),
    lists,
    listItems: await db.listItems.toArray(),
    ratings: await db.ratings.toArray(),
    progress: await db.progress.toArray(),
    notes: await db.notes.toArray(),
    customMedia: await db.customMedia.toArray(),
    version: 2,
    exportedAt: new Date().toISOString(),
  };
}

export async function importAll(data) {
  await db.transaction('rw', db.history, db.lists, db.listItems, db.ratings, db.progress, db.notes, db.customMedia, async () => {
    if (data.history) {
      await db.history.clear();
      // Strip auto-increment _id before bulk add
      await db.history.bulkAdd(data.history.map(h => { const { _id, ...rest } = h; return rest; }));
    }
    if (data.lists) {
      await db.lists.clear();
      await db.lists.bulkAdd(data.lists);
    }
    if (data.listItems) {
      await db.listItems.clear();
      await db.listItems.bulkAdd(data.listItems.map(i => { const { _id, ...rest } = i; return rest; }));
    }
    if (data.ratings) {
      await db.ratings.clear();
      await db.ratings.bulkAdd(data.ratings);
    }
    if (data.progress) {
      await db.progress.clear();
      // Handle both array format (v2) and object format (v1)
      if (Array.isArray(data.progress)) {
        await db.progress.bulkAdd(data.progress);
      } else {
        for (const [showId, p] of Object.entries(data.progress)) {
          await db.progress.add({ showId, ...p });
        }
      }
    }
    if (data.notes) {
      await db.notes.clear();
      if (Array.isArray(data.notes)) {
        await db.notes.bulkAdd(data.notes);
      } else {
        for (const [key, text] of Object.entries(data.notes)) {
          await db.notes.add({ key, text });
        }
      }
    }
    if (data.customMedia) {
      await db.customMedia.clear();
      if (Array.isArray(data.customMedia)) {
        await db.customMedia.bulkAdd(data.customMedia);
      }
    }
  });
  await normalizeListPositions();
}

/* ===== MIGRATE FROM LOCALSTORAGE ===== */
export async function migrateFromLocalStorage() {
  const g = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

  const history = g('whu_history');
  if (history && history.length > 0) {
    console.log(`[Migration] Migrating ${history.length} history entries...`);
    for (const h of history) {
      const { id: origId, ...rest } = h;
      await db.history.add({ ...rest, id: origId || crypto.randomUUID() });
    }
  }

  const lists = g('whu_lists');
  if (lists && lists.length > 0) {
    console.log(`[Migration] Migrating ${lists.length} lists...`);
    for (const list of lists) {
      const items = list.items || [];
      delete list.items;
      await db.lists.add(list);
      for (const item of items) {
        await db.listItems.add({ ...item, listId: list.id });
      }
    }
  }

  const ratings = g('whu_ratings');
  if (ratings) {
    console.log(`[Migration] Migrating ratings...`);
    for (const [key, val] of Object.entries(ratings)) {
      await db.ratings.add({ key, ...val });
    }
  }

  const progress = g('whu_progress');
  if (progress) {
    console.log(`[Migration] Migrating progress...`);
    for (const [showId, p] of Object.entries(progress)) {
      await db.progress.add({ showId, ...p });
    }
  }

  const notes = g('whu_notes');
  if (notes) {
    for (const [key, text] of Object.entries(notes)) {
      await db.notes.add({ key, text });
    }
  }

  const cache = g('whu_cache');
  if (cache) {
    console.log(`[Migration] Migrating ${Object.keys(cache).length} cache entries...`);
    for (const [key, val] of Object.entries(cache)) {
      await db.cache.put({ key, ...val });
    }
  }

  const customMedia = g('whu_custom_media');
  if (customMedia) {
    for (const [key, val] of Object.entries(customMedia)) {
      await db.customMedia.put({ key, ...val });
    }
  }

  // Clear localStorage after successful migration
  console.log('[Migration] Clearing localStorage...');
  localStorage.removeItem('whu_history');
  localStorage.removeItem('whu_lists');
  localStorage.removeItem('whu_ratings');
  localStorage.removeItem('whu_cache');
  localStorage.removeItem('whu_progress');
  localStorage.removeItem('whu_notes');
  localStorage.removeItem('whu_custom_media');

  console.log('[Migration] Complete!');
}

/* ===== INIT ===== */
export async function initStore() {
  const count = await db.history.count();

  if (count === 0) {
    // Check for saved JSON data file (cloned repo)
    try {
      const res = await fetch('/api/data');
      if (res.ok) {
        const data = await res.json();
        if (data && data.version) {
          console.log('[Init] Loading from tracker-data.json...');
          await importAll(data);
          const lists = await getLists();
          if (!lists.find(l => l.isDefault)) await createList('Watchlist', 'Default watchlist', true);
          return;
        }
      }
    } catch { /* no dev server endpoint, skip */ }

    // Check for localStorage data (migration)
    const legacyHistory = localStorage.getItem('whu_history');
    if (legacyHistory) {
      console.log('[Init] Found localStorage data, migrating...');
      await migrateFromLocalStorage();
      const lists = await getLists();
      if (!lists.find(l => l.isDefault)) await createList('Watchlist', 'Default watchlist', true);
      scheduleSave(); // Save migrated data to JSON
      return;
    }
  }

  // Ensure default watchlist exists
  const lists = await getLists();
  if (!lists.find(l => l.isDefault)) await createList('Watchlist', 'Default watchlist', true);
  await normalizeListPositions();
}
