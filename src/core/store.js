import Dexie from 'dexie';
import * as api from '../services/tmdb.js';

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

// v2 adds app preferences (sync options, region, discover defaults).
db.version(2).stores({
  history:     '++_id, id, tmdbId, mediaType, showTmdbId, watchedAt',
  lists:       'id, isDefault',
  listItems:   '++_id, listId, tmdbId, mediaType, [listId+tmdbId+mediaType]',
  ratings:     'key',
  cache:       'key, at',
  progress:    'showId, status',
  notes:       'key',
  customMedia: 'key',
  settings:    'key',
});

export { db };

/* ===== SETTINGS ===== */
const settingsCache = new Map();

export async function getSetting(key, fallback = null) {
  if (settingsCache.has(key)) return settingsCache.get(key);

  const record = await db.settings.get(key);
  const value = record ? record.value : fallback;

  settingsCache.set(key, value);
  return value;
}

export async function setSetting(key, value) {
  settingsCache.set(key, value);
  await db.settings.put({ key, value });
  scheduleSave();
  return value;
}

export async function getAllSettings() {
  const all = await db.settings.toArray();
  return Object.fromEntries(all.map(row => [row.key, row.value]));
}

/* ===== AUTO-SAVE (debounced) ===== */
let saveTimer = null;

/**
 * Persists a full snapshot to data/tracker-data.json shortly after any
 * change, then tells the rest of the app so background sync can pick it up.
 */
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

      window.dispatchEvent(new CustomEvent('whu:data-saved'));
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

/** Watches without a date are absent from the watchedAt index. */
export async function getUndatedHistory() {
  return db.history.filter(entry => entry.watchedAt === undefined || entry.watchedAt === null).toArray();
}

export async function updateWatchDate(id, watchedAt) {
  await db.history.where('id').equals(id).modify({ watchedAt });
  scheduleSave();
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

export async function copyItemsToList(sourceListId, itemIds, targetListId) {
  const sourceItems = await db.listItems.where('listId').equals(sourceListId).toArray();
  const targetCount = await db.listItems.where('listId').equals(targetListId).count();
  let added = 0;
  for (const _id of itemIds) {
    const item = sourceItems.find(i => i._id === Number(_id));
    if (!item) continue;
    const { _id: ignore, listId: ignoreList, position: ignorePos, ...rest } = item;
    await db.listItems.add({ ...rest, listId: targetListId, position: targetCount + added + 1, addedAt: new Date().toISOString() });
    added++;
  }
  if (added > 0) {
    await db.lists.update(targetListId, { updatedAt: new Date().toISOString() });
    scheduleSave();
  }
  return added;
}

export async function moveItemsToList(sourceListId, itemIds, targetListId) {
  const added = await copyItemsToList(sourceListId, itemIds, targetListId);
  // Remove originals from source
  for (const _id of itemIds) {
    await db.listItems.delete(Number(_id));
  }
  // Reorder remaining source items
  const remaining = await db.listItems.where('listId').equals(sourceListId).sortBy('position');
  for (let i = 0; i < remaining.length; i++) await db.listItems.update(remaining[i]._id, { position: i + 1 });
  await db.lists.update(sourceListId, { updatedAt: new Date().toISOString() });
  scheduleSave();
  return added;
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
/* ===== PERSISTENT LOCAL TMDB CACHE ===== */

const CACHE_REFRESH_AGE = 30 * 86400000;
const missingDiskCacheKeys = new Set();

/*
 * A page like the dashboard walks thousands of history rows and asks for the
 * same few hundred titles over and over. IndexedDB round-trips add up fast at
 * that volume, so resolved metadata is memoised for the session.
 */
const metadataMemo = new Map();

/** The set of keys the local server reported at startup; null until known. */
let knownDiskKeys = null;

function buildCacheKey(tmdbId, mediaType) {
  return `${mediaType}_${tmdbId}`;
}

async function persistCacheEntryToDisk(entry) {
  const response = await fetch(
    `/api/cache/${encodeURIComponent(entry.key)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(entry),
    }
  );

  if (!response.ok) {
    throw new Error(`Unable to persist metadata cache: ${response.status}`);
  }
}

/**
 * Copies old IndexedDB metadata into data/tmdb-metadata.
 *
 * The endpoint returns only its key index, so subsequent starts do not upload
 * the complete cache again.
 */
async function mirrorMetadataCacheToDisk() {
  try {
    const response = await fetch('/api/cache');
    if (!response.ok) return;

    const diskIndex = await response.json();
    const diskKeys = new Set(diskIndex.keys || []);

    // Knowing exactly what is on disk means a lookup for an uncached title
    // can answer instantly instead of waiting on a 404.
    knownDiskKeys = diskKeys;

    const localEntries = await db.cache.toArray();

    const missingEntries = localEntries.filter(entry =>
      entry?.key &&
      entry?.data &&
      !diskKeys.has(entry.key)
    );

    if (missingEntries.length === 0) return;

    await fetch('/api/cache', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(missingEntries),
    });

    console.log(
      `[Cache] Copied ${missingEntries.length} metadata records to disk`
    );
  } catch {
    // The application still works from IndexedDB if the local endpoint fails.
  }
}

/**
 * Returns cached metadata regardless of age.
 *
 * Age should decide whether information is refreshed, not whether existing
 * poster paths and titles suddenly become unavailable.
 */
export async function getCached(tmdbId, mediaType) {
  const key = buildCacheKey(tmdbId, mediaType);

  if (metadataMemo.has(key)) return metadataMemo.get(key);

  const localEntry = await db.cache.get(key);

  if (localEntry?.data) {
    metadataMemo.set(key, localEntry.data);
    return localEntry.data;
  }

  if (missingDiskCacheKeys.has(key) || (knownDiskKeys && !knownDiskKeys.has(key))) {
    metadataMemo.set(key, null);
    return null;
  }

  try {
    const response = await fetch(
      `/api/cache/${encodeURIComponent(key)}`,
      {
        headers: {
          Accept: 'application/json',
        },
      }
    );

    if (response.status === 404) {
      missingDiskCacheKeys.add(key);
      metadataMemo.set(key, null);
      return null;
    }

    if (!response.ok) return null;

    const diskEntry = await response.json();

    if (!diskEntry?.data) return null;

    await db.cache.put(diskEntry);
    metadataMemo.set(key, diskEntry.data);
    return diskEntry.data;
  } catch {
    return null;
  }
}

export async function isCacheStale(
  tmdbId,
  mediaType,
  maxAgeMs = CACHE_REFRESH_AGE
) {
  const key = buildCacheKey(tmdbId, mediaType);

  // This also restores the record from disk when using a new browser.
  const data = await getCached(tmdbId, mediaType);
  if (!data) return true;

  const entry = await db.cache.get(key);
  if (!entry?.at) return true;

  const cachedAt = Date.parse(entry.at);
  if (!Number.isFinite(cachedAt)) return true;

  return Date.now() - cachedAt > maxAgeMs;
}

export async function setCache(tmdbId, mediaType, data) {
  const key = buildCacheKey(tmdbId, mediaType);

  const entry = {
    key,
    data,
    at: new Date().toISOString(),
  };

  await db.cache.put(entry);
  missingDiskCacheKeys.delete(key);
  knownDiskKeys?.add(key);
  metadataMemo.set(key, data);

  try {
    await persistCacheEntryToDisk(entry);
  } catch {
    // IndexedDB remains the fallback if disk persistence is unavailable.
  }
}

export async function getAllCachedEntries() {
  return db.cache.toArray();
}

export async function compactCache() {
  // Metadata is intentionally retained. The user can delete
  // data/tmdb-metadata manually if a complete rebuild is ever wanted.
  return 0;
}

/* ===== TV RUNTIME CALCULATIONS ===== */

function getTvEpisodeRuntimeHint(show) {
  const candidates = [
    ...(Array.isArray(show?.episode_run_time)
      ? show.episode_run_time
      : []),
    show?.last_episode_to_air?.runtime,
    show?.next_episode_to_air?.runtime,
  ]
    .map(value => Number(value))
    .filter(value => Number.isFinite(value) && value > 0);

  if (candidates.length === 0) return 0;

  const total = candidates.reduce((sum, value) => sum + value, 0);
  return Math.round(total / candidates.length);
}

function getKnownSeasonEpisodeCount(show) {
  if (!Array.isArray(show?.seasons)) return 0;

  return show.seasons
    .filter(season => Number(season?.season_number) > 0)
    .reduce((sum, season) => {
      const count = Number(season?.episode_count);
      return sum + (
        Number.isFinite(count) && count > 0
          ? count
          : 0
      );
    }, 0);
}

async function ensureTvRuntimeSource(showId, showData = undefined) {
  const numericShowId = Number(showId);
  let show = showData || await getCached(numericShowId, 'tv');

  const totalEpisodeCount = Number(show?.number_of_episodes);
  const seasonEpisodeCount = getKnownSeasonEpisodeCount(show);

  const hasRuntimeSource = Boolean(
    show &&
    (
      (Number.isFinite(totalEpisodeCount) && totalEpisodeCount > 0) ||
      seasonEpisodeCount > 0
    )
  );

  if (hasRuntimeSource) {
    return show;
  }

  try {
    const fresh = await api.getTV(numericShowId);

    const merged = {
      ...(show || {}),
      ...fresh,

      // Preserve runtime values already calculated locally.
      _runtimeMinutes: show?._runtimeMinutes,
      _seasonRuntimeMinutes: show?._seasonRuntimeMinutes,
    };

    await setCache(numericShowId, 'tv', merged);
    return merged;
  } catch {
    // Existing partial metadata is still useful while offline.
    return show || null;
  }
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

  await setCache(Number(showId), 'tv', merged);
  return merged;
}

/**
 * Returns the estimated runtime for one season.
 *
 * TMDB does not always provide every individual episode runtime. When exact
 * values are unavailable, WHU uses the show's usual episode runtime or a
 * 45-minute fallback.
 */
export async function getSeasonRuntimeMinutes(
  showId,
  seasonNumber,
  showData = undefined
) {
  const numericShowId = Number(showId);
  const numericSeasonNumber = Number(seasonNumber);

  if (
    !Number.isFinite(numericShowId) ||
    !Number.isFinite(numericSeasonNumber)
  ) {
    return 0;
  }

  let show = await ensureTvRuntimeSource(
    numericShowId,
    showData
  );

  if (!show) return 0;

  const cachedRuntime = Number(
    show?._seasonRuntimeMinutes?.[numericSeasonNumber]
  );

  if (Number.isFinite(cachedRuntime) && cachedRuntime > 0) {
    return cachedRuntime;
  }

  const seasonMeta = show.seasons?.find(
    season =>
      Number(season?.season_number) === numericSeasonNumber
  );

  const episodeCount = Number(seasonMeta?.episode_count);
  const runtimePerEpisode = getTvEpisodeRuntimeHint(show) || 45;

  if (Number.isFinite(episodeCount) && episodeCount > 0) {
    const estimatedRuntime = episodeCount * runtimePerEpisode;

    show = await persistTvRuntimeCache(
      numericShowId,
      show,
      {
        _seasonRuntimeMinutes: {
          [numericSeasonNumber]: estimatedRuntime,
        },
      }
    );

    return estimatedRuntime;
  }

  /*
   * If the main TV record did not contain a season episode count, ask TMDB
   * for that season once. The resulting total is retained in the local
   * metadata cache.
   */
  try {
    const season = await api.getSeason(
      numericShowId,
      numericSeasonNumber
    );

    const total = (season.episodes || []).reduce(
      (sum, episode) => {
        const runtime = Number(episode?.runtime);

        return sum + (
          Number.isFinite(runtime) && runtime > 0
            ? runtime
            : runtimePerEpisode
        );
      },
      0
    );

    if (total > 0) {
      await persistTvRuntimeCache(
        numericShowId,
        show,
        {
          _seasonRuntimeMinutes: {
            [numericSeasonNumber]: total,
          },
        }
      );
    }

    return total;
  } catch {
    return 0;
  }
}

/**
 * Returns the estimated total runtime for a complete TV show.
 */
export async function getTvTotalRuntimeMinutes(
  showId,
  showData = undefined
) {
  const numericShowId = Number(showId);

  if (!Number.isFinite(numericShowId)) {
    return 0;
  }

  const show = await ensureTvRuntimeSource(
    numericShowId,
    showData
  );

  if (!show) return 0;

  const cachedRuntime = Number(show?._runtimeMinutes);

  if (Number.isFinite(cachedRuntime) && cachedRuntime > 0) {
    return cachedRuntime;
  }

  const declaredEpisodeCount = Number(show.number_of_episodes);

  const episodeCount =
    Number.isFinite(declaredEpisodeCount) &&
    declaredEpisodeCount > 0
      ? declaredEpisodeCount
      : getKnownSeasonEpisodeCount(show);

  if (episodeCount <= 0) {
    return 0;
  }

  const runtimePerEpisode = getTvEpisodeRuntimeHint(show) || 45;
  const estimatedRuntime = episodeCount * runtimePerEpisode;

  await persistTvRuntimeCache(
    numericShowId,
    show,
    {
      _runtimeMinutes: estimatedRuntime,
    }
  );

  return estimatedRuntime;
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
    settings: await db.settings.toArray(),
    version: 2,
    exportedAt: new Date().toISOString(),
  };
}

export async function importAll(data) {
  settingsCache.clear();
  metadataMemo.clear();

  await db.transaction('rw', db.history, db.lists, db.listItems, db.ratings, db.progress, db.notes, db.customMedia, db.settings, async () => {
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
    if (Array.isArray(data.settings)) {
      await db.settings.clear();
      await db.settings.bulkAdd(data.settings);
    }
  });
  await normalizeListPositions();
}

/** Also overwrites the saved file, otherwise the next boot would re-import it. */
export async function eraseAll() {
  clearTimeout(saveTimer);
  await db.delete();
  await db.open();
  settingsCache.clear();
  metadataMemo.clear();

  const res = await fetch('/api/data', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(await exportAll()),
  });
  if (!res.ok) throw new Error('Erased here, but the saved file was not updated');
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
  await mirrorMetadataCacheToDisk();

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
