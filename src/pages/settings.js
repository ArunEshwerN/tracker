import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import * as trakt from '../services/trakt.js';
import { refreshExportFiles, listExportFiles, downloadText } from '../services/exports.js';
import { syncNow, restartSchedule, SYNC_SETTINGS } from '../services/sync.js';
import { showToast } from '../ui/toast.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { icon } from '../ui/icons.js';
import {
  getThemePreference, applyTheme, getMotionPreference, applyMotion,
} from '../core/theme.js';
import { regionOptions, regionName, getRegion } from '../core/catalog.js';
import { onCleanup } from '../core/lifecycle.js';
import { refreshRoute, getCurrentPath } from '../core/router.js';
import { quitApp } from '../ui/shell.js';
import { escapeHtml, formatDate, formatTime, plural, relativeDay } from '../core/utils.js';

const SECTIONS = [
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
  { id: 'tracking', label: 'Tracking', icon: 'tv' },
  { id: 'services', label: 'Services', icon: 'refresh' },
  { id: 'data', label: 'Import & Export', icon: 'upload' },
  { id: 'storage', label: 'Storage', icon: 'layers' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'settings' },
  { id: 'about', label: 'About', icon: 'power' },
  { id: 'manage', label: 'Data management', icon: 'alert' },
];

/* The one long-running import or metadata fetch. It lives outside the page so
   leaving Settings neither loses its progress nor allows a second one. */
let job = null;

let activeSection = SECTIONS[0].id;

/* ==================== markup ==================== */

const segmented = (name, legend, options, current) => `
  <fieldset class="settings-field">
    <legend class="label">${legend}</legend>
    <div class="segmented settings-segmented">
      ${options.map(([value, label]) => `
        <label><input type="radio" name="${name}" value="${value}" ${current === value ? 'checked' : ''}><span>${label}</span></label>`).join('')}
    </div>
  </fieldset>`;

const switchRow = (id, checked, label) => `
  <label class="switch">
    <input type="checkbox" id="${id}" ${checked ? 'checked' : ''}>
    <span class="switch__track"></span>
    <span>${label}</span>
  </label>`;

const panel = (title, body) => `<div class="panel settings-panel">
  ${title ? `<h3 class="panel__title">${title}</h3>` : ''}
  ${body}
</div>`;

const dropzone = (id, title, hint, attrs) => `
  <label class="dropzone" data-drop="${id}">
    ${icon('upload')}
    <b>${title}</b>
    ${hint ? `<span>${hint}</span>` : ''}
    <input type="file" class="sr-only" id="${id}" ${attrs}>
  </label>`;

function paneSection(id, title, body) {
  return `<section class="settings-pane" id="s-${id}" aria-labelledby="h-${id}" ${id === activeSection ? '' : 'hidden'}>
    <h2 class="section__title" id="h-${id}">${title}</h2>
    ${body}
  </section>`;
}

async function syncStateHtml() {
  const lastRun = await store.getSetting(SYNC_SETTINGS.LAST, null);
  const success = await store.getSetting(SYNC_SETTINGS.SUCCESS, null);
  const errors = await store.getSetting(SYNC_SETTINGS.ERRORS, []);
  const when = iso => `${relativeDay(iso).toLowerCase()} at ${formatTime(iso)}`;

  return `<p class="help">
      ${lastRun ? `Last run ${when(lastRun)}.` : 'Has not run yet.'}
      ${success ? `Last successful sync ${when(success)}.` : ''}
    </p>
    ${errors?.length ? `<div class="settings-alert" role="alert">
      <b>The last sync had problems</b>
      <ul>${errors.map(error => `<li>${escapeHtml(error)}</li>`).join('')}</ul>
    </div>` : ''}`;
}

function traktCard(status, pull) {
  const badge = status.offline
    ? '<span class="badge badge--gold">offline — local server unreachable</span>'
    : status.connected
      ? `<span class="badge badge--watched">connected${status.username ? ` · ${escapeHtml(status.username)}` : ''}</span>`
      : '<span class="badge badge--archived">not connected</span>';

  return panel(`Trakt ${badge}`, `
    <p class="help">Two-way. WHU pushes your plays, ratings and watchlist, and can pull anything you scrobbled elsewhere.</p>
    <div class="btn-row">
      ${status.connected
        ? '<button type="button" class="btn btn--sm btn--danger" id="trakt-disconnect">Disconnect</button>'
        : `<button type="button" class="btn btn--sm btn--primary" id="trakt-connect">${icon('link')} Connect</button>`}
      <button type="button" class="btn btn--sm" id="trakt-keys">${icon('settings')} API keys</button>
    </div>
    ${status.connected ? switchRow('sync-pull', pull, 'Also pull history and ratings from Trakt into WHU') : ''}`);
}

export async function render(params = {}) {
  activeSection = SECTIONS.some(s => s.id === params.section) ? params.section : SECTIONS[0].id;

  const status = await trakt.getStatus();
  const auto = await store.getSetting(SYNC_SETTINGS.AUTO, true);
  const interval = await store.getSetting(SYNC_SETTINGS.INTERVAL, 30);
  const pull = await store.getSetting(SYNC_SETTINGS.PULL, true);

  const appearance = panel('', `
    ${segmented('theme', 'Theme', [['dark', 'Dark'], ['light', 'Light'], ['system', 'System']], getThemePreference())}
    <p class="help">Press <kbd class="kbd">T</kbd> anywhere to flip between dark and light.</p>
    ${segmented('motion', 'Motion', [['system', 'Follow system'], ['reduced', 'Reduced']], getMotionPreference())}
    <p class="help">Reduced turns off animations and transitions.</p>`);

  const tracking = panel('', `
    <div class="field settings-narrow">
      <label class="label" for="pref-region">Streaming region</label>
      <select class="select" id="pref-region">${regionOptions(await getRegion())}</select>
    </div>
    <p class="help">Used for “Where to watch” and the Discover provider filter.</p>`);

  const services = `
    ${panel('Automatic sync', `
      ${switchRow('sync-auto', auto, 'Sync automatically in the background')}
      <div class="field settings-narrow">
        <label class="label" for="sync-interval">Every</label>
        <select class="select" id="sync-interval">
          ${[15, 30, 60, 120, 360, 720].map(minutes =>
            `<option value="${minutes}" ${Number(interval) === minutes ? 'selected' : ''}>${
              minutes < 60 ? `${minutes} minutes` : plural(minutes / 60, 'hour')}</option>`).join('')}
        </select>
      </div>
      <button type="button" class="btn btn--sm btn--primary" id="sync-now">${icon('refresh')} Sync now</button>
      <div id="sync-state" aria-live="polite">${await syncStateHtml()}</div>`)}
    ${traktCard(status, pull)}
    <p class="help">Letterboxd and IMDb only accept file uploads — their files are under
      <a href="#/settings?section=data" data-goto="data">Import &amp; Export</a>.</p>`;

  const data = `
    ${panel('Import', `
      <div class="tabs" id="import-tabs">
        <button type="button" class="tab is-active" data-tab="trakt" aria-pressed="true">Trakt export</button>
        <button type="button" class="tab" data-tab="imdb" aria-pressed="false">IMDb CSV</button>
        <button type="button" class="tab" data-tab="letterboxd" aria-pressed="false">Letterboxd CSV</button>
      </div>

      <div data-panel="trakt">
        <p class="help">Request an export from <b>Trakt → Settings → Data</b>, unzip it, then select
          <b>every</b> JSON file at once. History, ratings, watchlist, lists and favourites come across.</p>
        ${dropzone('file-trakt', 'Select or drop all Trakt JSON files', '', 'accept=".json" multiple')}
        ${switchRow('trakt-fetch-art', true, 'Fetch artwork and metadata from TMDB afterwards (slower, worth it)')}
      </div>
      <div data-panel="imdb" hidden>
        <p class="help">IMDb → Your Ratings → Export. Ratings become WHU ratings, and each film is
          logged as watched on the date you rated it.</p>
        ${dropzone('file-imdb', 'Select or drop your IMDb ratings CSV', '', 'accept=".csv"')}
      </div>
      <div data-panel="letterboxd" hidden>
        <p class="help">Letterboxd → Settings → Import &amp; Export → Export Your Data. Use
          <code>diary.csv</code> or <code>watched.csv</code>.</p>
        ${dropzone('file-lb', 'Select or drop your Letterboxd CSV', '', 'accept=".csv"')}
      </div>
      <p class="help">To restore a WHU backup, use
        <a href="#/settings?section=manage" data-goto="manage">Data management</a>.</p>
      <div id="import-job"></div>`)}

    ${panel('Letterboxd', `
      <p class="help">Letterboxd has no public write API, so WHU keeps a diary CSV up to date. Upload it
        and every film is matched by TMDB id.</p>
      <div class="btn-row">
        <a class="btn btn--sm" href="/api/exports/letterboxd-diary.csv" download>${icon('download')} Diary CSV</a>
        <a class="btn btn--sm" href="https://letterboxd.com/import/" target="_blank" rel="noopener">${icon('external')} Letterboxd import</a>
      </div>`)}

    ${panel('IMDb', `
      <p class="help">IMDb is read-only for other apps, so WHU maintains ratings and watchlist files.</p>
      <div class="btn-row">
        <a class="btn btn--sm" href="/api/exports/imdb-ratings.csv" download>${icon('download')} Ratings CSV</a>
        <a class="btn btn--sm" href="/api/exports/imdb-watchlist.csv" download>${icon('download')} Watchlist CSV</a>
        <a class="btn btn--sm" href="https://www.imdb.com/list/create/" target="_blank" rel="noopener">${icon('external')} IMDb import</a>
      </div>`)}

    ${panel('Exports', `
      <div class="btn-row">
        <button type="button" class="btn btn--sm" id="export-movies-txt">${icon('film')} Films as text</button>
        <button type="button" class="btn btn--sm" id="export-tv-txt">${icon('tv')} Shows as text</button>
        <button type="button" class="btn btn--sm" id="regen-exports">${icon('refresh')} Rebuild sync files</button>
      </div>
      <p class="help">Text exports are one title per line: <code>Title (Year) - Rating</code>. Sync files
        live in <code>data/exports/</code> and regenerate after changes and on every sync.</p>
      <div id="export-files"></div>`)}`;

  const storage = `
    ${panel('TMDB metadata', `
      <p class="help">Fills in posters, genres, runtimes and cast for everything in your history and lists.
        Run it after a big import.</p>
      <button type="button" class="btn btn--sm btn--primary" id="populate-cache">${icon('refresh')} Fetch missing metadata</button>
      <div id="metadata-job"></div>`)}
    ${panel('Artwork cache', `
      <p class="help" id="art-cache-info">Measuring…</p>
      <p class="help">Posters and backdrops are downloaded once and served from disk after that.</p>`)}`;

  const shortcuts = panel('', `
    <dl class="fact-list">
      ${[
        ['Command palette', '<kbd class="kbd">Ctrl K</kbd> or <kbd class="kbd">/</kbd>'],
        ['Toggle theme', '<kbd class="kbd">T</kbd>'],
        ['Home', '<kbd class="kbd">G</kbd>'],
        ['Discover', '<kbd class="kbd">D</kbd>'],
        ['Diary', '<kbd class="kbd">H</kbd>'],
        ['Lists', '<kbd class="kbd">L</kbd>'],
        ['Watching', '<kbd class="kbd">P</kbd>'],
        ['Statistics', '<kbd class="kbd">S</kbd>'],
        ['Close dialogs', '<kbd class="kbd">Esc</kbd>'],
      ].map(([name, keys]) => `<div class="fact"><dt>${name}</dt><dd>${keys}</dd></div>`).join('')}
    </dl>`);

  const about = `
    ${panel('WHU', `
      <p class="help">A personal watch tracker that runs on this machine. Everything it knows lives in
        <code>data/</code>; nothing is uploaded unless you connect a service.</p>
      <p class="help">This product uses the <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>
        API but is not endorsed or certified by TMDB. Sync is provided through
        <a href="https://trakt.tv/" target="_blank" rel="noopener">Trakt</a>. Where-to-watch data is provided by
        <a href="https://www.justwatch.com/" target="_blank" rel="noopener">JustWatch</a>.</p>`)}
    ${panel('Stop the app', `
      <p class="help">Shuts down the local server cleanly. Your data is already saved.</p>
      <button type="button" class="btn btn--sm btn--danger" id="quit-from-settings">${icon('power')} Quit WHU</button>`)}`;

  const manage = `
    ${panel('Back up', `
      <p class="help">One JSON file with everything, including custom artwork and notes.</p>
      <button type="button" class="btn btn--sm btn--primary" id="export-json">${icon('download')} Download full backup</button>`)}
    ${panel('Restore', `
      <p class="help">Replaces your library with the contents of a WHU backup. You see what will change first.</p>
      ${dropzone('file-json', 'Select or drop a WHU backup', '', 'accept=".json"')}`)}
    <div class="panel settings-panel settings-danger">
      <h3 class="panel__title">Erase</h3>
      <p class="help">Erasing history keeps your lists, ratings and notes. Erasing everything drops the local
        database entirely — download a backup first.</p>
      <div class="btn-row">
        <button type="button" class="btn btn--sm btn--danger" id="nuke-history">${icon('trash')} Erase watch history</button>
        <button type="button" class="btn btn--sm btn--danger" id="clear-all">${icon('alert')} Erase everything</button>
      </div>
    </div>`;

  const bodies = { appearance, tracking, services, data, storage, shortcuts, about, manage };

  return `<div class="page settings">
    <div class="page-head">
      <div><h1 class="page-title">Settings</h1></div>
    </div>

    <div class="settings-grid">
      <nav class="settings-menu" id="settings-menu" aria-label="Settings sections">
        ${SECTIONS.map(s => `
          <button type="button" data-section="${s.id}" ${s.id === activeSection ? 'aria-current="true"' : ''}>
            ${icon(s.icon)} <span>${s.label}</span>
          </button>`).join('')}
      </nav>
      <div>
        ${SECTIONS.map(s => paneSection(s.id, s.label, bodies[s.id])).join('')}
      </div>
    </div>
  </div>`;
}

/* ==================== wiring ==================== */

const onSettings = () => getCurrentPath().startsWith('/settings');
const redraw = () => onSettings() && refreshRoute({ preserveScroll: true });

function showSection(id) {
  activeSection = id;
  SECTIONS.forEach(s => {
    const pane = document.getElementById(`s-${s.id}`);
    if (pane) pane.hidden = s.id !== id;
  });
  document.querySelectorAll('#settings-menu [data-section]').forEach(button => {
    if (button.dataset.section === id) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  });
  history.replaceState(history.state, '', `#/settings?section=${id}`);
}

/** Calls `handler(files)` for both the picker and a drop onto the zone. */
function bindFiles(id, handler) {
  const input = document.getElementById(id);
  const zone = document.querySelector(`[data-drop="${id}"]`);
  if (!input || !zone) return;

  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = ''; // so the same file can be chosen again
    if (files.length) await handler(files);
  });

  zone.addEventListener('dragover', event => {
    event.preventDefault();
    zone.classList.add('is-over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', async event => {
    event.preventDefault();
    zone.classList.remove('is-over');
    const files = [...event.dataTransfer.files];
    if (files.length) await handler(input.multiple ? files : files.slice(0, 1));
  });
}

export async function init() {
  const on = (id, type, handler) => document.getElementById(id)?.addEventListener(type, handler);

  document.getElementById('settings-menu')?.addEventListener('click', event => {
    const button = event.target.closest('[data-section]');
    if (button) showSection(button.dataset.section);
  });

  document.querySelectorAll('[data-goto]').forEach(link => {
    link.addEventListener('click', event => {
      event.preventDefault();
      showSection(link.dataset.goto);
    });
  });

  /* ---------- appearance ---------- */
  document.querySelectorAll('input[name="theme"]').forEach(input => {
    input.addEventListener('change', () => applyTheme(input.value, { persist: true }));
  });

  // The top bar and the T shortcut change the theme too.
  const syncThemeRadios = () => {
    const input = document.querySelector(`input[name="theme"][value="${getThemePreference()}"]`);
    if (input) input.checked = true;
  };
  window.addEventListener('whu:theme', syncThemeRadios);
  onCleanup(() => window.removeEventListener('whu:theme', syncThemeRadios));

  document.querySelectorAll('input[name="motion"]').forEach(input => {
    input.addEventListener('change', () => applyMotion(input.value, { persist: true }));
  });

  on('pref-region', 'change', async event => {
    await store.setSetting('discover.region', event.target.value);
    showToast(`Region set to ${regionName(event.target.value)}`, 'success');
  });

  /* ---------- services ---------- */
  const paintSyncState = async () => {
    const html = await syncStateHtml();
    const host = document.getElementById('sync-state');
    if (host) host.innerHTML = html;
  };
  window.addEventListener('whu:sync-done', paintSyncState);
  onCleanup(() => window.removeEventListener('whu:sync-done', paintSyncState));

  on('sync-now', 'click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    button.innerHTML = '<span class="spinner spinner--inline"></span> Syncing…';

    try {
      const report = await syncNow({ manual: true });

      if (report.skipped) showToast('A sync is already running', 'info');
      else if (report.errors.length) showToast(report.errors[0], 'error', 5000);
      else {
        showToast(`Sync complete — ${report.pushed} pushed, ${report.pulled} pulled, export files rebuilt`,
          'success', 4500);
      }
    } catch (error) {
      showToast(`Sync failed: ${error.message}`, 'error', 5000);
    }

    button.disabled = false;
    button.innerHTML = `${icon('refresh')} Sync now`;
  });

  on('sync-auto', 'change', async event => {
    await store.setSetting(SYNC_SETTINGS.AUTO, event.target.checked);
    await restartSchedule();
    showToast(event.target.checked ? 'Automatic sync on' : 'Automatic sync off', 'info');
  });

  on('sync-interval', 'change', async event => {
    await store.setSetting(SYNC_SETTINGS.INTERVAL, Number(event.target.value));
    await restartSchedule();
    showToast('Sync interval updated', 'success');
  });

  on('sync-pull', 'change', async event => {
    await store.setSetting(SYNC_SETTINGS.PULL, event.target.checked);
    showToast(event.target.checked ? 'Will pull from Trakt' : 'Push only', 'info');
  });

  on('trakt-keys', 'click', openTraktKeys);
  on('trakt-connect', 'click', connectTrakt);

  on('trakt-disconnect', 'click', async () => {
    const ok = await confirmModal({
      title: 'Disconnect Trakt?',
      message: 'WHU stops pushing and pulling. Nothing already synced is removed from Trakt.',
      confirmLabel: 'Disconnect',
      danger: true,
    });
    if (!ok) return;

    try {
      await trakt.disconnect();
      showToast('Trakt disconnected', 'info');
      await redraw();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  /* ---------- import ---------- */
  document.getElementById('import-tabs')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;

    document.querySelectorAll('#import-tabs .tab').forEach(item => {
      item.classList.toggle('is-active', item === tab);
      item.setAttribute('aria-pressed', String(item === tab));
    });
    document.querySelectorAll('[data-panel]').forEach(pane => {
      pane.hidden = pane.dataset.panel !== tab.dataset.tab;
    });
  });

  bindFiles('file-json', files => restoreBackup(files[0]));
  bindFiles('file-imdb', files => importImdb(files[0]));
  bindFiles('file-lb', files => importLetterboxd(files[0]));
  bindFiles('file-trakt', files =>
    importTrakt(files, document.getElementById('trakt-fetch-art')?.checked));
  paintJob();

  /* ---------- export ---------- */
  on('export-json', 'click', downloadBackup);
  on('export-movies-txt', 'click', () => exportText('movie'));
  on('export-tv-txt', 'click', () => exportText('tv'));

  on('regen-exports', 'click', async () => {
    try {
      const summary = await refreshExportFiles();
      showToast(`Rebuilt — ${summary.letterboxdRows} diary rows, ${summary.imdbRatingRows} IMDb ratings`, 'success');
      paintExportFiles();
    } catch (error) {
      showToast(`Rebuild failed: ${error.message}`, 'error', 5000);
    }
  });

  paintExportFiles();

  /* ---------- storage ---------- */
  on('populate-cache', 'click', () => runJob('Fetching metadata', fetchMetadata));
  paintArtworkCache();

  /* ---------- about ---------- */
  on('quit-from-settings', 'click', () => quitApp());

  /* ---------- data management ---------- */
  on('nuke-history', 'click', async () => {
    const entries = await store.getHistory();

    const ok = await confirmModal({
      title: 'Erase your watch history?',
      message: `${plural(entries.length, 'entry', 'entries')} will be deleted. Lists, ratings and notes survive. If Trakt sync is on, it may bring history back.`,
      confirmLabel: 'Erase history',
      danger: true,
    });
    if (!ok) return;

    await store.nukeHistory();
    showToast(`Erased ${plural(entries.length, 'entry', 'entries')}`, 'info');
  });

  on('clear-all', 'click', async () => {
    const ok = await confirmModal({
      title: 'Erase absolutely everything?',
      message: 'The whole local database goes. This cannot be undone — export a backup first.',
      confirmLabel: 'Erase everything',
      danger: true,
    });
    if (!ok) return;

    try {
      await store.eraseAll();
      location.reload();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}

/* ==================== Trakt ==================== */

async function openTraktKeys() {
  const status = await trakt.getStatus();

  showModal(
    'Trakt API keys',
    `<p class="help">
       Trakt requires every app to use its own credentials. Create one at
       <a href="https://trakt.tv/oauth/applications/new" target="_blank" rel="noopener">
         trakt.tv/oauth/applications/new</a>,
       set the redirect URI to <code>urn:ietf:wg:oauth:2.0:oob</code>, then paste the two
       values here. They are stored in <code>data/trakt-auth.json</code> and never leave
       this machine.
     </p>
     <div class="field">
       <label class="label" for="trakt-id">Client ID</label>
       <input class="input" id="trakt-id" placeholder="${status.configured ? '•••••• (saved)' : ''}" autofocus>
     </div>
     <div class="field">
       <label class="label" for="trakt-secret">Client secret</label>
       <input class="input" id="trakt-secret" type="password" placeholder="${status.configured ? '•••••• (saved)' : ''}">
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn btn--primary" data-save-keys>Save keys</button>`
  );

  document.querySelector('[data-save-keys]')?.addEventListener('click', async () => {
    const clientId = document.getElementById('trakt-id').value.trim();
    const clientSecret = document.getElementById('trakt-secret').value.trim();

    const patch = {};
    if (clientId) patch.clientId = clientId;
    if (clientSecret) patch.clientSecret = clientSecret;

    if (Object.keys(patch).length === 0) { hideModal(); return; }

    try {
      await trakt.saveConfig(patch);
      hideModal();
      showToast('Trakt keys saved — you can connect now', 'success');
      await redraw();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}

async function connectTrakt() {
  const status = await trakt.getStatus();

  if (!status.configured) {
    showToast('Add your Trakt client ID and secret first', 'info', 4000);
    openTraktKeys();
    return;
  }

  let device;

  try {
    device = await trakt.requestDeviceCode();
  } catch (error) {
    showToast(error.message, 'error');
    return;
  }

  showModal(
    'Connect to Trakt',
    `<p class="help">
       Open <a href="${device.verification_url}" target="_blank" rel="noopener">
       ${escapeHtml(device.verification_url)}</a> and enter this code.
       This window updates itself the moment you approve.
     </p>
     <div class="device-code">${escapeHtml(device.user_code)}</div>
     <div class="loading" id="device-wait">
       <span class="spinner"></span> Waiting for approval…
     </div>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <a class="btn btn--primary" href="${device.verification_url}" target="_blank" rel="noopener">
       ${icon('external')} Open Trakt
     </a>`,
    { locked: true }
  );

  const controller = new AbortController();
  document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => controller.abort());
  // Leaving the page closes the dialog, so stop polling with it.
  onCleanup(() => controller.abort());

  try {
    await trakt.awaitDeviceApproval(device, {
      signal: controller.signal,
      onTick: seconds => {
        const wait = document.getElementById('device-wait');
        if (wait) {
          wait.innerHTML = `<span class="spinner"></span> Waiting for approval… ${seconds}s left`;
        }
      },
    });

    hideModal();
    showToast('Trakt connected — running a first sync', 'success');
    await redraw();
    await syncNow({ manual: true });
  } catch (error) {
    if (error.message === 'Cancelled') return;
    showToast(error.message, 'error', 5000);
    hideModal();
  }
}

/* ==================== exports ==================== */

async function downloadBackup() {
  const data = await store.exportAll();
  downloadText(`whu-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
  showToast('Backup downloaded', 'success');
}

async function paintExportFiles() {
  const files = await listExportFiles();
  const host = document.getElementById('export-files');
  if (!host) return;

  if (files.length === 0) {
    host.innerHTML = '<p class="help">No sync files generated yet — run a sync or hit “Rebuild sync files”.</p>';
    return;
  }

  host.innerHTML = files.map(file => `
    <div class="row">
      <span class="row__body">
        <span class="row__title">${escapeHtml(file.name)}</span>
        <span class="row__meta">
          ${(file.bytes / 1024).toFixed(1)} KB · updated ${formatDate(file.updatedAt)} ${formatTime(file.updatedAt)}
        </span>
      </span>
      <a class="btn btn--sm" href="${file.url}" download aria-label="Download ${escapeHtml(file.name)}">${icon('download')}</a>
    </div>`).join('');
}

async function exportText(mediaType) {
  const entries = await store.getHistory();
  const isMovie = mediaType === 'movie';

  const relevant = entries.filter(entry => isMovie
    ? entry.mediaType === 'movie'
    : entry.mediaType === 'episode' && entry.showTmdbId);

  if (relevant.length === 0) {
    showToast(`No ${isMovie ? 'film' : 'show'} history to export`, 'info');
    return;
  }

  const unique = new Map();
  for (const entry of relevant) {
    const key = isMovie ? `movie_${entry.tmdbId}` : `tv_${entry.showTmdbId}`;
    if (!unique.has(key)) unique.set(key, entry);
  }

  const lines = [];

  for (const entry of unique.values()) {
    const id = isMovie ? entry.tmdbId : entry.showTmdbId;
    const cached = await store.getCached(id, mediaType);

    const title = isMovie
      ? (cached?.title || entry.title || 'Unknown film')
      : (cached?.name || entry.showTitle || 'Unknown show');

    const year = (isMovie ? cached?.release_date : cached?.first_air_date)?.slice(0, 4) || '';
    const rating = await store.getRating(id, mediaType);

    lines.push({
      sort: title.toLowerCase(),
      text: `${title}${year ? ` (${year})` : ''} - ${rating ?? 'Unrated'}`,
    });
  }

  lines.sort((a, b) => a.sort.localeCompare(b.sort, undefined, { sensitivity: 'base', numeric: true }));

  downloadText(
    `whu-${isMovie ? 'films' : 'shows'}-${new Date().toISOString().slice(0, 10)}.txt`,
    lines.map(line => line.text).join('\n')
  );

  showToast('Text export downloaded', 'success');
}

/* ==================== restore ==================== */

const BACKUP_TABLES = [
  ['history', 'Watches'],
  ['lists', 'Lists'],
  ['listItems', 'List items'],
  ['ratings', 'Ratings'],
  ['progress', 'Tracked shows'],
  ['notes', 'Notes'],
  ['customMedia', 'Custom artwork'],
  ['settings', 'Settings'],
];

// Older backups stored these three as objects rather than arrays.
const MAY_BE_OBJECT = new Set(['progress', 'notes', 'customMedia']);

const sizeOf = value => (Array.isArray(value) ? value.length : Object.keys(value || {}).length);

async function readBackup(file) {
  const data = JSON.parse(await file.text());
  if (!data?.version) throw new Error('That does not look like a WHU export');

  for (const [key, label] of BACKUP_TABLES) {
    const value = data[key];
    if (value === undefined || value === null) continue;
    const valid = Array.isArray(value)
      ? value.every(row => row && typeof row === 'object')
      : MAY_BE_OBJECT.has(key) && typeof value === 'object';
    if (!valid) throw new Error(`The backup’s ${label.toLowerCase()} section is damaged`);
  }

  return data;
}

async function restoreBackup(file) {
  if (job?.running) {
    showToast('Wait for the running import to finish first', 'info');
    return;
  }

  let data;
  try {
    data = await readBackup(file);
  } catch (error) {
    showToast(`Restore failed: ${error.message}`, 'error', 5000);
    return;
  }

  const current = await store.exportAll();

  showModal(
    'Restore this backup?',
    `<p class="help">${escapeHtml(file.name)}${
      data.exportedAt ? ` · made ${formatDate(data.exportedAt)}` : ''}</p>
     <table class="settings-table">
       <thead><tr><th scope="col">Data</th><th scope="col">Now</th><th scope="col">After restore</th></tr></thead>
       <tbody>${BACKUP_TABLES.map(([key, label]) => `<tr>
         <th scope="row">${label}</th>
         <td>${sizeOf(current[key]).toLocaleString()}</td>
         <td>${data[key] ? sizeOf(data[key]).toLocaleString() : 'kept'}</td>
       </tr>`).join('')}</tbody>
     </table>
     <p class="help">Everything marked with a number is replaced. Sections missing from the file are kept.</p>`,
    `<button type="button" class="btn" data-modal-cancel>Cancel</button>
     <button type="button" class="btn" data-backup-first>${icon('download')} Back up current first</button>
     <button type="button" class="btn btn--danger" data-restore>Restore</button>`
  );

  document.querySelector('[data-backup-first]')?.addEventListener('click', downloadBackup);

  document.querySelector('[data-restore]')?.addEventListener('click', async event => {
    event.currentTarget.disabled = true;

    try {
      // One transaction: if anything fails, the current library is untouched.
      await store.importAll(data);

      const lists = await store.getLists();
      if (!lists.some(list => list.isDefault)) {
        await store.createList('Watchlist', 'Default watchlist', true);
      }
      // importAll does not save to disk itself; a setting write does.
      await store.setSetting('import.restoredAt', new Date().toISOString());
      await restartSchedule();

      hideModal();
      showToast(`Restored ${plural(data.history?.length || 0, 'watch', 'watches')}`, 'success');
      await redraw();
    } catch (error) {
      hideModal();
      showToast(`Restore failed: ${error.message}`, 'error', 6000);
    }
  });
}

/* ==================== storage ==================== */

async function paintArtworkCache() {
  let html;

  try {
    const response = await fetch('/api/image/stats');
    const stats = await response.json();

    html = `<b>${stats.files.toLocaleString()}</b> images cached ·
      <b>${(stats.bytes / 1024 / 1024).toFixed(1)} MB</b> on disk in <code>data/tmdb-images/</code>.`;
  } catch {
    html = 'Artwork cache size is unavailable.';
  }

  const host = document.getElementById('art-cache-info');
  if (host) host.innerHTML = html;
}

/* ==================== jobs ==================== */

const warnOnLeave = event => {
  event.preventDefault();
  event.returnValue = '';
};

function jobHtml() {
  if (!job) return '';
  const { label, done, total, notes, failures, running } = job;

  return `<div class="settings-job">
    <p><b>${escapeHtml(label)}</b> — ${running ? (total ? `${done} of ${total}` : 'starting…') : 'finished'}</p>
    ${running ? `<progress ${total ? `value="${done}" max="${total}"` : ''} aria-label="${escapeHtml(label)}"></progress>` : ''}
    ${notes.length ? `<div class="log">${notes.slice(-200).map(escapeHtml).join('<br>')}</div>` : ''}
    ${failures.length ? `<details class="settings-alert" ${running ? '' : 'open'}>
      <summary>${plural(failures.length, 'problem')}</summary>
      <ul>${failures.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
    </details>` : ''}
  </div>`;
}

function paintJob() {
  const html = jobHtml();

  for (const id of ['import-job', 'metadata-job']) {
    const host = document.getElementById(id);
    if (!host) continue;
    const open = host.querySelector('details')?.open;
    host.innerHTML = html;
    if (open) host.querySelector('details')?.setAttribute('open', '');
    const scroller = host.querySelector('.log');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }

  const button = document.getElementById('populate-cache');
  if (button) button.disabled = !!job?.running;
}

function note(message) {
  job.notes.push(message);
  paintJob();
}

function fail(message) {
  job.failures.push(message);
  paintJob();
}

function step() {
  job.done += 1;
  paintJob();
}

async function runJob(label, work) {
  if (job?.running) {
    showToast(`${job.label} is still running`, 'info');
    return;
  }

  job = { label, done: 0, total: 0, notes: [], failures: [], running: true };
  window.addEventListener('beforeunload', warnOnLeave);
  paintJob();

  try {
    const summary = await work();
    if (summary) {
      note(summary);
      showToast(summary, job.failures.length ? 'info' : 'success', 4500);
    }
  } catch (error) {
    fail(`Stopped: ${error.message}`);
    showToast(`${label} failed: ${error.message}`, 'error', 6000);
  } finally {
    job.running = false;
    window.removeEventListener('beforeunload', warnOnLeave);
    paintJob();
  }
}

const pause = () => new Promise(resolve => setTimeout(resolve, 320));

async function fetchMetadata() {
  const keys = new Set();

  for (const entry of await store.getHistory()) {
    if (entry.mediaType === 'movie') keys.add(`movie_${entry.tmdbId}`);
    else if (entry.mediaType === 'episode' && entry.showTmdbId) keys.add(`tv_${entry.showTmdbId}`);
  }

  for (const list of await store.getLists()) {
    for (const item of list.items) {
      if (item.mediaType === 'movie' && item.tmdbId) keys.add(`movie_${item.tmdbId}`);
      else if (item.mediaType === 'person' && item.tmdbId) keys.add(`person_${item.tmdbId}`);
      else if (['tv', 'season', 'episode'].includes(item.mediaType)) {
        const showId = item.showTmdbId || item.tmdbId;
        if (showId) keys.add(`tv_${showId}`);
      }
    }
  }

  const pending = [];

  for (const key of keys) {
    const [type, rawId] = key.split('_');
    const cached = await store.getCached(parseInt(rawId, 10), type);

    const thin = !cached
      || (type === 'movie' && (!Array.isArray(cached.genres) || !cached.images))
      || (type === 'tv' && (!Array.isArray(cached.seasons) || !cached.images))
      || (type === 'person' && !cached.combined_credits);

    if (thin) pending.push(key);
  }

  note(`Found ${pending.length} of ${keys.size} titles needing a refresh.`);
  job.done = 0;
  job.total = pending.length;

  let refreshed = 0;

  for (const key of pending) {
    const [type, rawId] = key.split('_');
    const id = parseInt(rawId, 10);

    try {
      const data = type === 'movie' ? await tmdb.getMovie(id)
        : type === 'person' ? await tmdb.getPerson(id)
        : await tmdb.getTV(id);

      await store.setCache(id, type, data);
      refreshed++;
    } catch (error) {
      fail(`Metadata for ${type} ${id}: ${error.message}`);
    }

    step();
    await pause();
  }

  paintArtworkCache();
  return `Metadata refreshed for ${plural(refreshed, 'title')}`;
}

/* ==================== importers ==================== */

function parseCsv(text) {
  const lines = text.replace(/\r/g, '').trim().split('\n');
  const headers = parseCsvLine(lines[0]);

  return lines.slice(1).map(line => {
    const values = parseCsvLine(line);
    const row = {};
    headers.forEach((header, index) => { row[header.trim()] = (values[index] || '').trim(); });
    return row;
  });
}

function parseCsvLine(line) {
  const values = [];
  let current = '';
  let quoted = false;

  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { values.push(current); current = ''; }
    else current += char;
  }

  values.push(current);
  return values;
}

async function confirmImport(source, detail) {
  if (job?.running) {
    showToast(`${job.label} is still running`, 'info');
    return false;
  }

  return confirmModal({
    title: `Import from ${source}?`,
    message: `${detail} Imports add to your library: importing the same file twice logs duplicate watches, and imported ratings overwrite existing ones.`,
    confirmLabel: 'Import',
  });
}

async function readCsv(file, isRow) {
  try {
    const rows = parseCsv(await file.text()).filter(isRow);
    if (rows.length) return rows;
    showToast('No importable rows in that file — is it the right CSV?', 'error', 5000);
  } catch (error) {
    showToast(`Could not read the file: ${error.message}`, 'error', 5000);
  }
  return null;
}

async function importImdb(file) {
  const rows = await readCsv(file, row => row.Const || row.const);
  if (!rows) return;

  const ok = await confirmImport('IMDb',
    `${plural(rows.length, 'rated title')} found. Rated series are filed under Archived.`);
  if (!ok) return;

  await runJob('IMDb import', async () => {
    job.total = rows.length;
    let imported = 0;

    for (const row of rows) {
      const imdbId = row.Const || row.const;

      try {
        const result = await tmdb.findByImdb(imdbId);
        const movie = result.movie_results?.[0];
        const show = result.tv_results?.[0];
        const item = movie || show;

        if (!item) {
          fail(`Skipped ${row.Title || imdbId} — no TMDB match`);
        } else {
          const rating = parseInt(row['Your Rating'] || row.your_rating, 10) || null;
          const watchedAt = row['Date Rated'] ? new Date(row['Date Rated']).toISOString() : undefined;

          if (movie) {
            await store.addWatch({ tmdbId: item.id, mediaType: 'movie', title: item.title || '', watchedAt });
            if (rating) await store.setRating(item.id, 'movie', rating);
          } else {
            // A rated series becomes a rating plus a tracked show, not a fake episode.
            if (rating) await store.setRating(item.id, 'tv', rating);
            await store.setProgress(item.id, 'archived', item.name || '');
          }

          note(`Imported ${item.title || item.name}`);
          imported++;
        }
      } catch (error) {
        fail(`Failed ${row.Title || imdbId}: ${error.message}`);
      }

      step();
      await pause();
    }

    return `Imported ${imported} of ${rows.length} titles from IMDb`;
  });
}

async function importLetterboxd(file) {
  const rows = await readCsv(file, row => row.Name || row.name);
  if (!rows) return;

  const rated = rows.filter(row => parseFloat(row.Rating) > 0).length;
  const ok = await confirmImport('Letterboxd',
    `${plural(rows.length, 'film entry', 'film entries')} found, ${rated} with a rating.`);
  if (!ok) return;

  await runJob('Letterboxd import', async () => {
    job.total = rows.length;
    let imported = 0;

    for (const row of rows) {
      const title = row.Name || row.name;
      const year = row.Year || row.year;

      try {
        let match = null;

        if (row.tmdbID) {
          match = { id: Number(row.tmdbID), title };
        } else {
          const results = await tmdb.searchMovies(title);
          match = results.find(item => item.title === title && item.release_date?.startsWith(year))
            || results[0];
        }

        if (!match) {
          fail(`Skipped ${title} — no match`);
        } else {
          const rating = Math.round(parseFloat(row.Rating || '0') * 2) || null;
          const watchedAt = (row['Watched Date'] || row.Date)
            ? new Date(row['Watched Date'] || row.Date).toISOString()
            : undefined;

          await store.addWatch({ tmdbId: match.id, mediaType: 'movie', title: match.title || title, watchedAt });
          if (rating) await store.setRating(match.id, 'movie', rating);

          note(`Imported ${match.title || title}`);
          imported++;
        }
      } catch (error) {
        fail(`Failed ${title}: ${error.message}`);
      }

      step();
      await pause();
    }

    return `Imported ${imported} of ${rows.length} films from Letterboxd`;
  });
}

const RATING_FILES = {
  'ratings-movies.json': 'movie',
  'ratings-shows.json': 'show',
  'ratings-episodes.json': 'episode',
  'ratings-seasons.json': 'season',
};

/** A Trakt list row as a WHU list item, or null for kinds lists don't take. */
function traktItem(row) {
  if (row.type === 'movie' && row.movie?.ids?.tmdb) {
    return { tmdbId: row.movie.ids.tmdb, mediaType: 'movie', title: row.movie.title || '' };
  }
  if (row.type === 'show' && row.show?.ids?.tmdb) {
    return { tmdbId: row.show.ids.tmdb, mediaType: 'tv', title: row.show.title || '' };
  }
  return null;
}

async function addTraktItems(listId, rows, totals) {
  for (const row of rows) {
    const item = traktItem(row);
    if (!item) continue;
    await store.addToList(listId, item);
    totals.items++;
  }
}

async function importTrakt(files, fetchArtwork = true) {
  const byName = {};
  const invalid = [];

  for (const file of files) {
    try {
      byName[file.name] = JSON.parse(await file.text());
    } catch {
      invalid.push(`Skipped ${file.name} — not valid JSON`);
    }
  }

  const historyFiles = Object.keys(byName)
    .filter(key => key.startsWith('watched-history-') && Array.isArray(byName[key]))
    .sort();
  const rowsIn = name => (Array.isArray(byName[name]) ? byName[name].length : 0);

  const counts = {
    watches: historyFiles.reduce((sum, name) => sum + rowsIn(name), 0),
    ratings: Object.keys(RATING_FILES).reduce((sum, name) => sum + rowsIn(name), 0),
    watchlist: rowsIn('lists-watchlist.json'),
    lists: rowsIn('lists-lists.json') + (rowsIn('lists-favorites.json') ? 1 : 0),
  };

  if (!Object.values(counts).some(Boolean)) {
    showToast('No Trakt history, ratings or lists in those files', 'error', 5000);
    return;
  }

  const ok = await confirmImport('Trakt', `Found ${plural(counts.watches, 'watch', 'watches')}, ${
    plural(counts.ratings, 'rating')}, ${plural(counts.watchlist, 'watchlist item')} and ${
    plural(counts.lists, 'list')}.`);
  if (!ok) return;

  await runJob('Trakt import', async () => {
    job.total = counts.watches + counts.ratings;
    job.failures.push(...invalid);
    const totals = { history: 0, ratings: 0, lists: 0, items: 0 };

    /* history */
    for (const name of historyFiles) {
      for (const row of byName[name]) {
        if (row.type === 'movie' && row.movie?.ids?.tmdb) {
          await store.addWatch({
            tmdbId: row.movie.ids.tmdb,
            mediaType: 'movie',
            title: row.movie.title || '',
            watchedAt: row.watched_at,
          });
          totals.history++;
        } else if (row.type === 'episode' && row.show?.ids?.tmdb) {
          await store.addWatch({
            tmdbId: row.episode?.ids?.tmdb || 0,
            mediaType: 'episode',
            showTmdbId: row.show.ids.tmdb,
            showTitle: row.show.title || '',
            seasonNumber: row.episode?.season,
            episodeNumber: row.episode?.number,
            title: row.episode?.title || '',
            watchedAt: row.watched_at,
          });
          totals.history++;
        }
        job.done += 1;
        if (job.done % 25 === 0) paintJob();
      }

      note(`${name}: ${byName[name].length} rows`);
    }

    /* ratings */
    for (const [name, kind] of Object.entries(RATING_FILES)) {
      if (!Array.isArray(byName[name])) continue;

      for (const row of byName[name]) {
        job.done += 1;
        if (job.done % 25 === 0) paintJob();

        if (kind === 'movie' && row.movie?.ids?.tmdb) {
          await store.setRating(row.movie.ids.tmdb, 'movie', row.rating);
        } else if (kind === 'show' && row.show?.ids?.tmdb) {
          await store.setRating(row.show.ids.tmdb, 'tv', row.rating);
        } else if (kind === 'episode' && row.show?.ids?.tmdb) {
          await store.setRating(row.show.ids.tmdb, 'tv', row.rating, row.episode?.season, row.episode?.number);
        } else if (kind === 'season' && row.show?.ids?.tmdb) {
          await store.setRating(row.show.ids.tmdb, 'tv', row.rating, row.season?.number);
        } else {
          continue;
        }

        totals.ratings++;
      }

      note(`${name}: ${byName[name].length} ratings`);
    }

    /* watchlist */
    if (Array.isArray(byName['lists-watchlist.json'])) {
      const lists = await store.getLists();
      const watchlist = lists.find(list => list.isDefault)
        || await store.createList('Watchlist', 'Default watchlist', true);

      await addTraktItems(watchlist.id, byName['lists-watchlist.json'], totals);
      note(`Watchlist: ${byName['lists-watchlist.json'].length} items`);
    }

    /* custom lists */
    if (Array.isArray(byName['lists-lists.json'])) {
      for (const meta of byName['lists-lists.json']) {
        const slug = meta.ids?.slug || '';
        const traktId = meta.ids?.trakt || '';
        const dataFile = Object.keys(byName).find(name =>
          name.includes(`list-${traktId}-`) || (slug && name.includes(slug)));

        const list = await store.createList(meta.name, meta.description || '');
        totals.lists++;

        if (Array.isArray(byName[dataFile])) await addTraktItems(list.id, byName[dataFile], totals);
        note(`List “${meta.name}” created`);
      }
    }

    /* favourites */
    if (rowsIn('lists-favorites.json')) {
      const favourites = await store.createList('Favourites (Trakt)', 'Imported from Trakt favourites');
      totals.lists++;
      await addTraktItems(favourites.id, byName['lists-favorites.json'], totals);
    }

    const summary = `Imported ${totals.history} watches, ${totals.ratings} ratings, ${totals.lists} lists`;

    if (fetchArtwork) {
      note(`${summary}. Fetching artwork and metadata from TMDB…`);
      await fetchMetadata();
    }

    return summary;
  });
}
