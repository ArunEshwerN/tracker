import * as store from '../store.js';
import * as api from '../api.js';
import { showToast } from '../components/toast.js';

export async function render() {
  return `<div class="page">
    <h1 class="page-title">Settings</h1>

    <div class="detail-section">
      <div class="detail-section__title">Export Data</div>
      <p style="font-size:13px;color:var(--text-sec);margin-bottom:12px">Download all your tracking data as a JSON file.</p>
      <button class="btn btn--primary" id="export-btn">📥 Export All Data</button>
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
        <p style="font-size:13px;color:var(--text-sec);margin-bottom:8px">Use a Trakt export tool to get your history as JSON.</p>
        <div class="import-zone" id="import-zone-trakt">
          <p>Click or drag your Trakt JSON export here</p>
          <input type="file" accept=".json" id="file-trakt">
        </div>
      </div>

      <div id="import-status" style="margin-top:12px;font-size:13px;color:var(--text-sec);display:none"></div>
      <div id="import-log" style="margin-top:8px;max-height:200px;overflow-y:auto;font-size:12px;font-family:var(--mono);color:var(--text-muted)"></div>
    </div>

    <div class="detail-section">
      <div class="detail-section__title" style="color:#ef5350">Danger Zone</div>
      <button class="btn btn--danger" id="clear-all">🗑 Clear All Data</button>
    </div>
  </div>`;
}

export function init() {
  // Export
  document.getElementById('export-btn')?.addEventListener('click', () => {
    const data = store.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `whu-export-${new Date().toISOString().slice(0,10)}.json`; a.click();
    URL.revokeObjectURL(url);
    showToast('Data exported!', 'success');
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

  // File zone clicks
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
      store.importAll(data);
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

  // Trakt JSON import
  document.getElementById('file-trakt')?.addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return;
    await importTrakt(await file.text());
  });

  // Clear all
  document.getElementById('clear-all')?.addEventListener('click', () => {
    if (confirm('This will permanently delete ALL your tracking data. Are you sure?')) {
      localStorage.clear();
      store.initStore();
      showToast('All data cleared', 'success');
      location.hash = '/';
    }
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
      store.addWatch({ tmdbId: item.id, mediaType: mediaType === 'tv' ? 'episode' : 'movie', title: item.title || item.name || '', watchedAt: row['Date Rated'] || new Date().toISOString() });
      if (rating) store.setRating(item.id, mediaType, rating);
      log(`✓ ${item.title || item.name}`);
      imported++;
      await new Promise(r => setTimeout(r, 260));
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
      store.addWatch({ tmdbId: match.id, mediaType: 'movie', title: match.title, watchedAt: row['Date'] || new Date().toISOString() });
      if (rating) store.setRating(match.id, 'movie', rating);
      log(`✓ ${match.title}`);
      imported++;
      await new Promise(r => setTimeout(r, 260));
    } catch(e) { log(`✗ ${title}: ${e.message}`); }
  }
  showStatus(`Done! Imported ${imported}/${rows.length} items.`);
  showToast(`Imported ${imported} items`, 'success');
}

async function importTrakt(text) {
  try {
    const data = JSON.parse(text);
    const items = Array.isArray(data) ? data : data.movies || data.shows || [];
    showStatus(`Found ${items.length} items. Importing...`);
    let imported = 0;
    for (const item of items) {
      const imdbId = item.movie?.ids?.imdb || item.show?.ids?.imdb;
      if (!imdbId) continue;
      try {
        const result = await api.findByImdb(imdbId);
        const movie = result.movie_results?.[0];
        const tv = result.tv_results?.[0];
        const found = movie || tv;
        if (!found) continue;
        store.addWatch({ tmdbId: found.id, mediaType: movie ? 'movie' : 'episode', title: found.title || found.name, watchedAt: item.watched_at || item.rated_at || new Date().toISOString() });
        if (item.rating) store.setRating(found.id, movie ? 'movie' : 'tv', item.rating);
        log(`✓ ${found.title || found.name}`);
        imported++;
        await new Promise(r => setTimeout(r, 260));
      } catch(e) { log(`✗ ${imdbId}: ${e.message}`); }
    }
    showStatus(`Done! Imported ${imported} items.`);
    showToast(`Imported ${imported} items`, 'success');
  } catch(e) { showToast('Invalid JSON: ' + e.message, 'error'); }
}
