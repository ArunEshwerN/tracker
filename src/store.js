/* ===== localStorage helpers ===== */
const g = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const s = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const K = { H: 'whu_history', L: 'whu_lists', R: 'whu_ratings', C: 'whu_cache', P: 'whu_progress', N: 'whu_notes' };

/* ===== HISTORY ===== */
export function getHistory() { return g(K.H) || []; }

export function addWatch(entry) {
  const h = getHistory();
  h.unshift({ ...entry, id: crypto.randomUUID(), watchedAt: entry.watchedAt || new Date().toISOString() });
  s(K.H, h);
  // Auto-track TV progress
  if (entry.mediaType === 'episode' && entry.showTmdbId) {
    const p = getAllProgress();
    if (!p[entry.showTmdbId] || p[entry.showTmdbId].status === 'watching') {
      setProgress(entry.showTmdbId, 'watching', entry.showTitle || '');
    }
  }
  return h;
}

export function removeWatch(id) { const h = getHistory().filter(e => e.id !== id); s(K.H, h); return h; }

export function updateWatchNote(id, notes) {
  const h = getHistory(); const e = h.find(x => x.id === id);
  if (e) { e.notes = notes; s(K.H, h); }
}

export function getPlayCount(tmdbId, mediaType) {
  return getHistory().filter(e => e.tmdbId == tmdbId && e.mediaType === mediaType).length;
}

export function getEpisodeWatched(showId, sn, en) {
  return getHistory().some(e => e.showTmdbId == showId && e.seasonNumber === sn && e.episodeNumber === en);
}

export function getShowWatchedEpisodes(showId) {
  return getHistory().filter(e => e.showTmdbId == showId && e.mediaType === 'episode');
}

/* ===== LISTS ===== */
export function getLists() { return g(K.L) || []; }
export function getList(id) { return getLists().find(l => l.id === id); }

export function createList(name, desc = '', isDefault = false) {
  const lists = getLists();
  const list = { id: crypto.randomUUID(), name, description: desc, isDefault, items: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  lists.push(list);
  s(K.L, lists);
  return list;
}

export function updateList(id, updates) {
  const lists = getLists(); const i = lists.findIndex(l => l.id === id);
  if (i === -1) return null;
  lists[i] = { ...lists[i], ...updates, updatedAt: new Date().toISOString() };
  s(K.L, lists);
  return lists[i];
}

export function deleteList(id) { s(K.L, getLists().filter(l => l.id !== id)); }

export function addToList(listId, item) {
  const lists = getLists(); const list = lists.find(l => l.id === listId);
  if (!list) return null;
  if (list.items.find(i => i.tmdbId == item.tmdbId && i.mediaType === item.mediaType)) return list;
  list.items.push({ ...item, position: list.items.length + 1, addedAt: new Date().toISOString(), notes: '' });
  list.updatedAt = new Date().toISOString();
  s(K.L, lists);
  return list;
}

export function removeFromList(listId, tmdbId, mediaType) {
  const lists = getLists(); const list = lists.find(l => l.id === listId);
  if (!list) return null;
  list.items = list.items.filter(i => !(i.tmdbId == tmdbId && i.mediaType === mediaType));
  list.items.forEach((item, idx) => item.position = idx + 1);
  list.updatedAt = new Date().toISOString();
  s(K.L, lists);
  return list;
}

export function reorderList(listId, newItems) {
  const lists = getLists(); const list = lists.find(l => l.id === listId);
  if (!list) return null;
  list.items = newItems.map((item, idx) => ({ ...item, position: idx + 1 }));
  list.updatedAt = new Date().toISOString();
  s(K.L, lists);
  return list;
}

export function moveItemTo(listId, tmdbId, mediaType, newPos) {
  const lists = getLists(); const list = lists.find(l => l.id === listId);
  if (!list) return null;
  const idx = list.items.findIndex(i => i.tmdbId == tmdbId && i.mediaType === mediaType);
  if (idx === -1) return list;
  const [item] = list.items.splice(idx, 1);
  const insertIdx = Math.max(0, Math.min(newPos - 1, list.items.length));
  list.items.splice(insertIdx, 0, item);
  list.items.forEach((it, i) => it.position = i + 1);
  list.updatedAt = new Date().toISOString();
  s(K.L, lists);
  return list;
}

export function updateListItemNote(listId, tmdbId, mediaType, notes) {
  const lists = getLists(); const list = lists.find(l => l.id === listId);
  if (!list) return;
  const item = list.items.find(i => i.tmdbId == tmdbId && i.mediaType === mediaType);
  if (item) { item.notes = notes; s(K.L, lists); }
}

/* ===== RATINGS ===== */
export function getRatings() { return g(K.R) || {}; }

export function setRating(tmdbId, mediaType, rating, sn = null, en = null) {
  const r = getRatings();
  let key = `${mediaType}_${tmdbId}`;
  if (sn !== null) key += `_s${sn}`;
  if (en !== null) key += `_e${en}`;
  r[key] = { rating, at: new Date().toISOString() };
  s(K.R, r);
}

export function getRating(tmdbId, mediaType, sn = null, en = null) {
  let key = `${mediaType}_${tmdbId}`;
  if (sn !== null) key += `_s${sn}`;
  if (en !== null) key += `_e${en}`;
  return getRatings()[key]?.rating || null;
}

/* ===== NOTES (global per item) ===== */
export function getNotes(tmdbId, mediaType) { return (g(K.N) || {})[`${mediaType}_${tmdbId}`] || ''; }
export function setNotes(tmdbId, mediaType, text) { const n = g(K.N) || {}; n[`${mediaType}_${tmdbId}`] = text; s(K.N, n); }

/* ===== CUSTOM POSTER / BACKGROUND ===== */
export function getCustomMedia(tmdbId, mediaType) { return (g('whu_custom_media') || {})[`${mediaType}_${tmdbId}`] || {}; }
export function setCustomMedia(tmdbId, mediaType, data) {
  const m = g('whu_custom_media') || {};
  m[`${mediaType}_${tmdbId}`] = { ...(m[`${mediaType}_${tmdbId}`] || {}), ...data };
  s('whu_custom_media', m);
}
export function clearCustomMedia(tmdbId, mediaType, field) {
  const m = g('whu_custom_media') || {};
  const key = `${mediaType}_${tmdbId}`;
  if (m[key]) { delete m[key][field]; s('whu_custom_media', m); }
}

/* ===== TV PROGRESS ===== */
export function getAllProgress() { return g(K.P) || {}; }
export function getProgress(showId) { return (g(K.P) || {})[showId] || null; }

export function setProgress(showId, status, title = '') {
  const p = getAllProgress();
  p[showId] = { status, title: title || p[showId]?.title || '', updatedAt: new Date().toISOString(), addedAt: p[showId]?.addedAt || new Date().toISOString() };
  s(K.P, p);
}

/* ===== CACHE ===== */
export function getCached(tmdbId, mediaType) {
  const c = g(K.C) || {};
  const e = c[`${mediaType}_${tmdbId}`];
  if (!e) return null;
  if (Date.now() - new Date(e.at).getTime() > 86400000) return null;
  return e.data;
}

export function setCache(tmdbId, mediaType, data) {
  const c = g(K.C) || {};
  c[`${mediaType}_${tmdbId}`] = { data, at: new Date().toISOString() };
  s(K.C, c);
}

/* ===== EXPORT / IMPORT ===== */
export function exportAll() {
  return { history: getHistory(), lists: getLists(), ratings: getRatings(), progress: getAllProgress(), notes: g(K.N) || {}, version: 1, exportedAt: new Date().toISOString() };
}

export function importAll(data) {
  if (data.history) s(K.H, data.history);
  if (data.lists) s(K.L, data.lists);
  if (data.ratings) s(K.R, data.ratings);
  if (data.progress) s(K.P, data.progress);
  if (data.notes) s(K.N, data.notes);
}

/* ===== INIT ===== */
export function initStore() {
  if (!getLists().find(l => l.isDefault)) createList('Watchlist', 'Default watchlist', true);
}
