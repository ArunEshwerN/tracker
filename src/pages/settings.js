import * as store from '../store.js';
import { db } from '../store.js';
import * as api from '../api.js';
import { showToast } from '../components/toast.js';

export async function render() {
  return `<div class="page">
    <h1 class="page-title">Settings</h1>

    <div class="detail-section">
      <div class="detail-section__title">Export Data</div>
      <p style="font-size:13px;color:var(--text-sec);margin-bottom:12px">Download all your tracking data as a JSON file.</p>
      <div class="btn-group" style="flex-wrap:wrap">
        <button class="btn btn--primary" id="export-btn">📥 Export All Data</button>
        <button class="btn" id="export-history-movies">🎬 Export Movies TXT</button>
        <button class="btn" id="export-history-tv">📺 Export TV TXT</button>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin-top:8px">Text exports are one title per line in this format: <code>Title (Year) - Rating</code>.</p>
    </div>

    <div class="detail-section">
      <div class="detail-section__title">Import Data</div>
      <div class="tabs" id="import-tabs">
        <button class="tab active" data-tab="json">WHU JSON</button>
        <button class="tab" data-tab="imdb">IMDb CSV</button>
        <button class="tab" data-tab="letterboxd">Letterboxd CSV</button>
        <button class="tab" data-tab="trakt">Trakt JSON</button>
      </div>

      <div id="import-json" class="import-panel">
        <div class="import-zone" id="import-zone-json">
          <p>Click or drag a WHU JSON export file here</p>
          <input type="file" accept=".json" id="file-json">
        </div>
      </div>

      <div id="import-imdb" class="import-panel" style="display:none">
        <p style="font-size:13px;color:var(--text-sec);margin-bottom:8px">Export your ratings from IMDb → Your Ratings → Export. Upload the CSV file.</p>
        <div class="import-zone" id="import-zone-imdb">
          <p>Click or drag your IMDb ratings CSV here</p>
          <input type="file" accept=".csv" id="file-imdb">
        </div>
      </div>

      <div id="import-letterboxd" class="import-panel" style="display:none">
        <p style="font-size:13px;color:var(--text-sec);margin-bottom:8px">Export from Letterboxd → Settings → Import & Export → Export Your Data.</p>
        <div class="import-zone" id="import-zone-lb">
          <p>Click or drag your Letterboxd CSV here</p>
          <input type="file" accept=".csv" id="file-lb">
        </div>
      </div>

      <div id="import-trakt" class="import-panel" style="display:none">
        <p style="font-size:13px;color:var(--text-sec);margin-bottom:8px">Select <strong>all files</strong> from your Trakt export folder (Ctrl+A). Imports: watch history, ratings, watchlist, custom lists, favorites.</p>
        <div class="import-zone" id="import-zone-trakt">
          <p>Click or drag all Trakt export JSON files here</p>
          <input type="file" accept=".json" id="file-trakt" multiple>
        </div>
        <div style="margin-top:8px"><label style="font-size:12px;color:var(--text-muted)"><input type="checkbox" id="trakt-cache" checked> Fetch posters from TMDB after import (slow but recommended)</label></div>
      </div>

      <div id="import-status" style="margin-top:12px;font-size:13px;color:var(--text-sec);display:none"></div>
      <div id="import-log" style="margin-top:8px;max-height:200px;overflow-y:auto;font-size:12px;font-family:var(--mono);color:var(--text-muted)"></div>
    </div>

    <div class="detail-section">
      <div class="detail-section__title">TMDB Cache</div>
      <p style="font-size:13px;color:var(--text-sec);margin-bottom:8px">Fetch missing poster and metadata from TMDB for all your history and list items. Run this after import if posters aren't showing.</p>
      <button class="btn btn--primary" id="populate-cache">🔄 Populate TMDB Cache</button>
    </div>

    <div class="detail-section">
      <div class="detail-section__title" style="color:var(--danger)">Danger Zone</div>
      <div class="btn-group">
        <button class="btn btn--danger" id="nuke-history">💣 Nuke Watch History</button>
        <button class="btn btn--danger" id="clear-all">🗑 Clear All Data</button>
      </div>
      <p style="font-size:11px;color:var(--text-muted);margin-top:8px">💣 Nuke = clears only watch history. 🗑 Clear All = removes everything (history, lists, ratings, cache).</p>
    </div>
  </div>`;
}

export function init() {
  // Export
  document.getElementById('export-btn')?.addEventListener('click', async () => {
    const data = await store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `whu-export-${new Date().toISOString().slice(0,10)}.json`; a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported!', 'success');
  });
  document.getElementById('export-history-movies')?.addEventListener('click', async () => {
    await exportHistoryText('movie');
  });
  document.getElementById('export-history-tv')?.addEventListener('click', async () => {
    await exportHistoryText('tv');
  });

  // Import tabs
  document.getElementById('import-tabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    document.querySelectorAll('#import-tabs .tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.import-panel').forEach(p => p.style.display = 'none');
    document.getElementById(`import-${tab.dataset.tab}`).style.display = 'block';
  });

  document.querySelectorAll('.import-zone').forEach(zone => {
    zone.addEventListener('click', () => zone.querySelector('input[type="file"]')?.click());
  });

  // WHU JSON import
  document.getElementById('file-json')?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data.version) throw new Error('Invalid WHU export');
      await store.importAll(data);
      showToast(`Imported! ${data.history?.length||0} history, ${data.lists?.length||0} lists`, 'success');
    } catch(err) { showToast('Import failed: ' + err.message, 'error'); }
  });

  // IMDb CSV import
  document.getElementById('file-imdb')?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    await importIMDb(await file.text());
  });

  // Letterboxd CSV import
  document.getElementById('file-lb')?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    await importLetterboxd(await file.text());
  });

  // Trakt multi-file import
  document.getElementById('file-trakt')?.addEventListener('change', async (e) => {
    const files = Array.from(e.target.files); if (!files.length) return;
    await importTraktFull(files, document.getElementById('trakt-cache')?.checked);
  });

  // Nuke history only
  document.getElementById('nuke-history')?.addEventListener('click', async () => {
    const history = await store.getHistory();
    const count = history.length;
    if (confirm(`This will permanently delete ${count} watch history entries. Lists, ratings, and other data will be preserved. Continue?`)) {
      await store.nukeHistory();
      showToast(`Nuked ${count} history entries`, 'success');
    }
  });

  // Clear all
  document.getElementById('clear-all')?.addEventListener('click', async () => {
    if (confirm('This will permanently delete ALL your tracking data. Are you sure?')) {
      await db.delete();
      location.reload();
    }
  });

  // Populate TMDB Cache
  document.getElementById('populate-cache')?.addEventListener('click', async () => {
    const btn = document.getElementById('populate-cache');
    btn.disabled = true; btn.textContent = '⏳ Scanning...';
    const tmdbIds = new Set();
    const history = await store.getHistory();
    for (const h of history) {
      if (h.mediaType === 'movie') tmdbIds.add(`movie_${h.tmdbId}`);
      else if (h.mediaType === 'episode' && h.showTmdbId) tmdbIds.add(`tv_${h.showTmdbId}`);
    }
    const lists = await store.getLists();

for (const list of lists) {
  for (const item of list.items) {
    if (item.mediaType === 'movie' && item.tmdbId) {
      tmdbIds.add(`movie_${item.tmdbId}`);
      continue;
    }

    if (item.mediaType === 'person' && item.tmdbId) {
      tmdbIds.add(`person_${item.tmdbId}`);
      continue;
    }

    if (['tv', 'season', 'episode'].includes(item.mediaType)) {
      const showId = item.showTmdbId || item.tmdbId;

      if (showId) {
        tmdbIds.add(`tv_${showId}`);
      }
    }
  }
}

    const toFetch = [];

for (const key of tmdbIds) {
  const [type, idText] = key.split('_');
  const id = parseInt(idText);
  const cached = await store.getCached(id, type);

  const incomplete =
    !cached ||
    (type === 'movie' && !Array.isArray(cached.genres)) ||
    (type === 'tv' && !Array.isArray(cached.seasons)) ||
    (type === 'person' && !cached.combined_credits);

  if (incomplete) {
    toFetch.push(key);
  }
}

    log(`📡 ${toFetch.length} items need TMDB data (${tmdbIds.size - toFetch.length} already cached)`);
    showStatus(`Fetching ${toFetch.length} items...`);
    let fetched = 0;
    for (const key of toFetch) {
      const [type, id] = key.split('_');
      try {
        let data;

if (type === 'movie') {
  data = await api.getMovie(parseInt(id));
} else if (type === 'person') {
  data = await api.getPerson(parseInt(id));
} else {
  data = await api.getTV(parseInt(id));
}

        await store.setCache(parseInt(id), type, data);
        fetched++;
        if (fetched % 10 === 0) { showStatus(`Caching: ${fetched}/${toFetch.length}...`); btn.textContent = `⏳ ${fetched}/${toFetch.length}`; }
      } catch {}
      await new Promise(r => setTimeout(r, 350));
    }
    log(`✅ Cached ${fetched}/${toFetch.length} items`);
    showStatus(`✅ Done! Cached ${fetched} items. Refresh to see changes.`);
    btn.disabled = false; btn.textContent = '🔄 Populate TMDB Cache';
    showToast(`Cached ${fetched} items!`, 'success');
  });
}

function showStatus(msg) {
  const el = document.getElementById('import-status');
  if (el) { el.textContent = msg; el.style.display = 'block'; }
}
function log(msg) {
  const el = document.getElementById('import-log');
  if (el) el.innerHTML += msg + '<br>';
}

function parseCSV(text) {
  const lines = text.trim().split('\n');
  const headers = parseCSVLine(lines[0]);
  return lines.slice(1).map(line => {
    const vals = parseCSVLine(line);
    const obj = {};
    headers.forEach((h, i) => obj[h.trim()] = (vals[i]||'').trim());
    return obj;
  });
}

function parseCSVLine(line) {
  const result = []; let current = ''; let inQuotes = false;
  for (const char of line) {
    if (char === '"') { inQuotes = !inQuotes; }
    else if (char === ',' && !inQuotes) { result.push(current); current = ''; }
    else { current += char; }
  }
  result.push(current);
  return result;
}

function downloadTextFile(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function resolveExportTitle(entry, mediaType) {
  const tmdbId = mediaType === 'movie' ? entry.tmdbId : entry.showTmdbId;
  let cached = await store.getCached(tmdbId, mediaType);

  if (!cached) {
    try {
      cached = mediaType === 'movie' ? await api.getMovie(tmdbId) : await api.getTV(tmdbId);
      await store.setCache(tmdbId, mediaType, cached);
    } catch {
      cached = null;
    }
  }

  const title = mediaType === 'movie'
    ? (cached?.title || entry.title || 'Unknown Movie')
    : (cached?.name || entry.showTitle || 'Unknown Show');
  const year = mediaType === 'movie'
    ? (cached?.release_date?.slice(0, 4) || '')
    : (cached?.first_air_date?.slice(0, 4) || '');

  return { tmdbId, title, year };
}

async function exportHistoryText(mediaType) {
  const history = await store.getHistory();
  const isMovieExport = mediaType === 'movie';
  const relevantHistory = history.filter(entry => isMovieExport
    ? entry.mediaType === 'movie'
    : entry.mediaType === 'episode' && entry.showTmdbId);

  if (relevantHistory.length === 0) {
    showToast(`No ${isMovieExport ? 'movie' : 'TV show'} history to export`, 'info');
    return;
  }

  const uniqueEntries = new Map();
  for (const entry of relevantHistory) {
    const key = isMovieExport ? `movie_${entry.tmdbId}` : `tv_${entry.showTmdbId}`;
    if (!uniqueEntries.has(key)) uniqueEntries.set(key, entry);
  }

  const lines = [];
  for (const entry of uniqueEntries.values()) {
    const { tmdbId, title, year } = await resolveExportTitle(entry, mediaType);
    const rating = await store.getRating(tmdbId, mediaType);
    lines.push({
      sortTitle: title.toLowerCase(),
      text: `${title}${year ? ` (${year})` : ''} - ${rating ?? 'Unrated'}`,
    });
  }

  lines.sort((a, b) => a.sortTitle.localeCompare(b.sortTitle, undefined, { sensitivity: 'base', numeric: true }));
  const dateLabel = new Date().toISOString().slice(0, 10);
  const filename = `whu-${isMovieExport ? 'movies' : 'tv'}-history-${dateLabel}.txt`;
  downloadTextFile(filename, lines.map(line => line.text).join('\n'));
  showToast(`${isMovieExport ? 'Movie' : 'TV'} history exported!`, 'success');
}

async function importIMDb(text) {
  const rows = parseCSV(text);
  showStatus(`Found ${rows.length} items. Importing...`);
  let imported = 0;
  for (const row of rows) {
    const imdbId = row['Const'] || row['const'];
    if (!imdbId) continue;
    try {
      const result = await api.findByImdb(imdbId);
      const movie = result.movie_results?.[0];
      const tv = result.tv_results?.[0];
      const item = movie || tv;
      if (!item) { log(`Skip: ${row['Title']} (not found)`); continue; }
      const mediaType = movie ? 'movie' : 'tv';
      const rating = parseInt(row['Your Rating'] || row['your_rating']) || null;
      await store.addWatch({ tmdbId: item.id, mediaType: mediaType === 'tv' ? 'episode' : 'movie', title: item.title || item.name || '', watchedAt: row['Date Rated'] || new Date().toISOString() });
      if (rating) await store.setRating(item.id, mediaType, rating);
      log(`✓ ${item.title || item.name}`);
      imported++;
      await new Promise(r => setTimeout(r, 350));
    } catch(e) { log(`✗ ${row['Title'] || imdbId}: ${e.message}`); }
  }
  showStatus(`Done! Imported ${imported}/${rows.length} items.`);
  showToast(`Imported ${imported} items`, 'success');
}

async function importLetterboxd(text) {
  const rows = parseCSV(text);
  showStatus(`Found ${rows.length} items. Importing...`);
  let imported = 0;
  for (const row of rows) {
    const title = row['Name'] || row['name'];
    const year = row['Year'] || row['year'];
    if (!title) continue;
    try {
      const results = await api.searchMovies(`${title}`);
      const match = results.find(r => r.title === title && r.release_date?.startsWith(year)) || results[0];
      if (!match) { log(`Skip: ${title} (not found)`); continue; }
      const rating = Math.round((parseFloat(row['Rating'] || '0') * 2)) || null;
      await store.addWatch({ tmdbId: match.id, mediaType: 'movie', title: match.title, watchedAt: row['Date'] || new Date().toISOString() });
      if (rating) await store.setRating(match.id, 'movie', rating);
      log(`✓ ${match.title}`);
      imported++;
      await new Promise(r => setTimeout(r, 350));
    } catch(e) { log(`✗ ${title}: ${e.message}`); }
  }
  showStatus(`Done! Imported ${imported}/${rows.length} items.`);
  showToast(`Imported ${imported} items`, 'success');
}

async function importTraktFull(files, fetchCache = true) {
  const fileMap = {};
  for (const f of files) {
    try { fileMap[f.name] = JSON.parse(await f.text()); } catch { log(`⚠ Skip ${f.name} (not valid JSON)`); }
  }
  log(`📂 Loaded ${Object.keys(fileMap).length} files`);
  let totalImported = { history: 0, ratings: 0, lists: 0, listItems: 0 };

  // 1. WATCH HISTORY
  const historyFiles = Object.keys(fileMap).filter(n => n.startsWith('watched-history-')).sort();
  if (historyFiles.length) {
    showStatus('Importing watch history...');
    for (const fname of historyFiles) {
      const items = fileMap[fname];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (item.type === 'movie' && item.movie?.ids?.tmdb) {
          await store.addWatch({ tmdbId: item.movie.ids.tmdb, mediaType: 'movie', title: item.movie.title || '', watchedAt: item.watched_at });
          totalImported.history++;
        } else if (item.type === 'episode' && item.show?.ids?.tmdb) {
          await store.addWatch({ tmdbId: item.episode?.ids?.tmdb || 0, mediaType: 'episode', showTmdbId: item.show.ids.tmdb, showTitle: item.show.title || '', seasonNumber: item.episode?.season, episodeNumber: item.episode?.number, title: item.episode?.title || '', watchedAt: item.watched_at });
          totalImported.history++;
        }
      }
      log(`✓ ${fname}: ${items.length} entries`);
    }
    log(`📺 History: ${totalImported.history} watches imported`);
  }

  // 2. RATINGS
  const ratingFiles = { 'ratings-movies.json': 'movie', 'ratings-shows.json': 'show', 'ratings-episodes.json': 'episode', 'ratings-seasons.json': 'season' };
  for (const [fname, type] of Object.entries(ratingFiles)) {
    if (!fileMap[fname] || !Array.isArray(fileMap[fname])) continue;
    showStatus(`Importing ${type} ratings...`);
    for (const r of fileMap[fname]) {
      if (type === 'movie' && r.movie?.ids?.tmdb) { await store.setRating(r.movie.ids.tmdb, 'movie', r.rating); totalImported.ratings++; }
      else if (type === 'show' && r.show?.ids?.tmdb) { await store.setRating(r.show.ids.tmdb, 'tv', r.rating); totalImported.ratings++; }
      else if (type === 'episode' && r.show?.ids?.tmdb) { await store.setRating(r.show.ids.tmdb, 'tv', r.rating, r.episode?.season, r.episode?.number); totalImported.ratings++; }
      else if (type === 'season' && r.show?.ids?.tmdb) { await store.setRating(r.show.ids.tmdb, 'tv', r.rating, r.season?.number); totalImported.ratings++; }
    }
    log(`✓ ${fname}: ${fileMap[fname].length} ratings`);
  }
  if (totalImported.ratings) log(`⭐ Ratings: ${totalImported.ratings} imported`);

  // 3. WATCHLIST
  if (fileMap['lists-watchlist.json'] && Array.isArray(fileMap['lists-watchlist.json'])) {
    showStatus('Importing watchlist...');
    const lists = await store.getLists();
    let wl = lists.find(l => l.isDefault);
    if (!wl) wl = await store.createList('Watchlist', 'Default watchlist', true);
    const items = fileMap['lists-watchlist.json'];
    for (const item of items) {
      if (item.type === 'movie' && item.movie?.ids?.tmdb) { await store.addToList(wl.id, { tmdbId: item.movie.ids.tmdb, mediaType: 'movie', title: item.movie?.title || '' }); totalImported.listItems++; }
      else if (item.type === 'show' && item.show?.ids?.tmdb) { await store.addToList(wl.id, { tmdbId: item.show.ids.tmdb, mediaType: 'tv', title: item.show?.title || '' }); totalImported.listItems++; }
      else if (item.type === 'season' && item.show?.ids?.tmdb) { await store.addToList(wl.id, { tmdbId: item.show.ids.tmdb, mediaType: 'season', title: `${item.show?.title || ''} Season ${item.season?.number || '?'}`, seasonNumber: item.season?.number, showTmdbId: item.show.ids.tmdb }); totalImported.listItems++; }
    }
    log(`✓ Watchlist: ${items.length} items → ${totalImported.listItems} added`);
  }

  // 4. CUSTOM LISTS
  if (fileMap['lists-lists.json'] && Array.isArray(fileMap['lists-lists.json'])) {
    showStatus('Importing custom lists...');
    for (const listMeta of fileMap['lists-lists.json']) {
      const listSlug = listMeta.ids?.slug || '';
      const listTraktId = listMeta.ids?.trakt || '';
      const dataFile = Object.keys(fileMap).find(n => n.includes(`list-${listTraktId}-`) || n.includes(listSlug));
      const newList = await store.createList(listMeta.name, listMeta.description || '');
      totalImported.lists++;
      if (dataFile && Array.isArray(fileMap[dataFile])) {
        for (const item of fileMap[dataFile]) {
          if (item.type === 'movie' && item.movie?.ids?.tmdb) { await store.addToList(newList.id, { tmdbId: item.movie.ids.tmdb, mediaType: 'movie', title: item.movie?.title || '' }); totalImported.listItems++; }
          else if (item.type === 'show' && item.show?.ids?.tmdb) { await store.addToList(newList.id, { tmdbId: item.show.ids.tmdb, mediaType: 'tv', title: item.show?.title || '' }); totalImported.listItems++; }
          else if (item.type === 'season' && item.show?.ids?.tmdb) { await store.addToList(newList.id, { tmdbId: item.show.ids.tmdb, mediaType: 'season', title: `${item.show?.title || ''} S${item.season?.number || '?'}`, seasonNumber: item.season?.number, showTmdbId: item.show.ids.tmdb }); totalImported.listItems++; }
        }
        log(`✓ List "${listMeta.name}": ${fileMap[dataFile].length} items`);
      } else { log(`✓ List "${listMeta.name}": created (no items file found)`); }
    }
  }

  // 5. FAVORITES
  if (fileMap['lists-favorites.json'] && Array.isArray(fileMap['lists-favorites.json']) && fileMap['lists-favorites.json'].length > 0) {
    const favList = await store.createList('Favorites (Trakt)', 'Imported from Trakt favorites');
    totalImported.lists++;
    for (const item of fileMap['lists-favorites.json']) {
      if (item.type === 'movie' && item.movie?.ids?.tmdb) { await store.addToList(favList.id, { tmdbId: item.movie.ids.tmdb, mediaType: 'movie', title: item.movie?.title || '' }); totalImported.listItems++; }
      else if (item.type === 'show' && item.show?.ids?.tmdb) { await store.addToList(favList.id, { tmdbId: item.show.ids.tmdb, mediaType: 'tv', title: item.show?.title || '' }); totalImported.listItems++; }
    }
    log(`✓ Favorites: ${fileMap['lists-favorites.json'].length} items`);
  }

  await store.sortHistory();
  showStatus(`✅ Import complete! ${totalImported.history} watches, ${totalImported.ratings} ratings, ${totalImported.lists} lists, ${totalImported.listItems} list items`);
  showToast(`Imported from Trakt!`, 'success');

  // 6. CACHE POPULATION
  if (fetchCache) {
    log('🔄 Fetching posters from TMDB (background)...');
    const tmdbIds = new Set();
    const history = await store.getHistory();
    for (const h of history) {
      if (h.mediaType === 'movie') tmdbIds.add(`movie_${h.tmdbId}`);
      else if (h.mediaType === 'episode' && h.showTmdbId) tmdbIds.add(`tv_${h.showTmdbId}`);
    }
    const lists = await store.getLists();

for (const list of lists) {
  for (const item of list.items) {
    if (item.mediaType === 'movie' && item.tmdbId) {
      tmdbIds.add(`movie_${item.tmdbId}`);
      continue;
    }

    if (item.mediaType === 'person' && item.tmdbId) {
      tmdbIds.add(`person_${item.tmdbId}`);
      continue;
    }

    if (['tv', 'season', 'episode'].includes(item.mediaType)) {
      const showId = item.showTmdbId || item.tmdbId;

      if (showId) {
        tmdbIds.add(`tv_${showId}`);
      }
    }
  }
}

    const toFetch = [];

for (const key of tmdbIds) {
  const [type, idText] = key.split('_');
  const id = parseInt(idText);
  const cached = await store.getCached(id, type);

  const incomplete =
    !cached ||
    (type === 'movie' && !Array.isArray(cached.genres)) ||
    (type === 'tv' && !Array.isArray(cached.seasons)) ||
    (type === 'person' && !cached.combined_credits);

  if (incomplete) {
    toFetch.push(key);
  }
}

    log(`📡 ${toFetch.length} items need TMDB data (${tmdbIds.size - toFetch.length} already cached)`);
    let fetched = 0;
    for (const key of toFetch) {
      const [type, id] = key.split('_');
      try {
        let data;

if (type === 'movie') {
  data = await api.getMovie(parseInt(id));
} else if (type === 'person') {
  data = await api.getPerson(parseInt(id));
} else {
  data = await api.getTV(parseInt(id));
}

        await store.setCache(parseInt(id), type, data);
        fetched++;
        if (fetched % 10 === 0) showStatus(`Caching posters: ${fetched}/${toFetch.length}...`);
      } catch {}
      await new Promise(r => setTimeout(r, 350));
    }
    log(`✅ Cached ${fetched}/${toFetch.length} items`);
    showStatus(`✅ All done! ${totalImported.history} watches, ${totalImported.ratings} ratings, ${fetched} items cached`);
  }
}