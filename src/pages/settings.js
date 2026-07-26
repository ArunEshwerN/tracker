import * as store from '../core/store.js';
import { db } from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import * as trakt from '../services/trakt.js';
import { refreshExportFiles, listExportFiles, downloadText } from '../services/exports.js';
import { syncNow, restartSchedule, SYNC_SETTINGS } from '../services/sync.js';
import { showToast } from '../ui/toast.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { icon } from '../ui/icons.js';
import { getTheme, applyTheme } from '../core/theme.js';
import { quitApp } from '../ui/shell.js';
import { escapeHtml, formatDate, formatTime, plural, relativeDay } from '../core/utils.js';

const SECTIONS = [
  { id: 'sync', label: 'Sync', icon: 'refresh' },
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
  { id: 'import', label: 'Import', icon: 'upload' },
  { id: 'export', label: 'Export', icon: 'download' },
  { id: 'library', label: 'Library', icon: 'layers' },
  { id: 'app', label: 'Application', icon: 'power' },
  { id: 'danger', label: 'Danger zone', icon: 'alert' },
];

export async function render() {
  const status = await trakt.getStatus();
  const auto = await store.getSetting(SYNC_SETTINGS.AUTO, true);
  const interval = await store.getSetting(SYNC_SETTINGS.INTERVAL, 30);
  const pull = await store.getSetting(SYNC_SETTINGS.PULL, true);
  const lastRun = await store.getSetting(SYNC_SETTINGS.LAST, null);
  const files = await listExportFiles();
  const theme = getTheme();

  const fileFor = name => files.find(file => file.name === name);

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Settings</h1>
        <p class="page-sub">
          Everything WHU knows lives in <code>data/</code> on this machine.
          Nothing is uploaded unless you connect a service below.
        </p>
      </div>
    </div>

    <div class="settings-layout">
      <nav class="settings-nav" id="settings-nav">
        ${SECTIONS.map((item, index) => `
          <a href="#/settings" data-section="${item.id}" class="${index === 0 ? 'is-active' : ''}">
            ${icon(item.icon)} ${item.label}
          </a>`).join('')}
      </nav>

      <div>
        <!-- ============ SYNC ============ -->
        <section class="section" id="s-sync" data-reveal>
          <div class="section__head">
            <h2 class="section__title">Automatic sync</h2>
            <button class="btn btn--sm btn--primary" id="sync-now">${icon('refresh')} Sync now</button>
          </div>

          <div class="panel" style="margin-bottom:16px">
            <div class="field-row" style="align-items:center;gap:24px">
              <label class="switch">
                <input type="checkbox" id="sync-auto" ${auto ? 'checked' : ''}>
                <span class="switch__track"></span>
                <span>Sync automatically in the background</span>
              </label>
              <div class="field" style="margin:0;max-width:170px">
                <label class="label" for="sync-interval">Every</label>
                <select class="select" id="sync-interval">
                  ${[15, 30, 60, 120, 360, 720].map(minutes =>
                    `<option value="${minutes}" ${Number(interval) === minutes ? 'selected' : ''}>
                      ${minutes < 60 ? `${minutes} minutes` : `${minutes / 60} hours`}
                    </option>`).join('')}
                </select>
              </div>
            </div>
            <div class="help" id="sync-last">
              ${lastRun
                ? `Last run ${relativeDay(lastRun).toLowerCase()} at ${formatTime(lastRun)}.`
                : 'Has not run yet.'}
            </div>
          </div>

          <!-- Trakt -->
          <div class="sync-service">
            <div class="sync-service__logo sync-service__logo--trakt">T</div>
            <div class="sync-service__body">
              <div class="sync-service__name">
                Trakt
                <span class="badge ${status.connected ? 'badge--watched' : 'badge--archived'}">
                  ${status.connected ? `connected${status.username ? ` · ${escapeHtml(status.username)}` : ''}` : 'not connected'}
                </span>
              </div>
              <div class="sync-service__desc">
                Two-way. WHU pushes your plays, ratings and watchlist, and pulls anything
                you scrobbled elsewhere.
              </div>
            </div>
            <div class="btn-row">
              ${status.connected
                ? `<button class="btn btn--sm btn--danger" id="trakt-disconnect">Disconnect</button>`
                : `<button class="btn btn--sm btn--primary" id="trakt-connect">${icon('link')} Connect</button>`}
              <button class="btn btn--sm" id="trakt-keys">${icon('settings')} API keys</button>
            </div>
          </div>

          ${status.connected ? `<div class="panel" style="margin-top:12px">
            <label class="switch">
              <input type="checkbox" id="sync-pull" ${pull ? 'checked' : ''}>
              <span class="switch__track"></span>
              <span>Also pull history and ratings <em>from</em> Trakt into WHU</span>
            </label>
          </div>` : ''}

          <!-- Letterboxd -->
          <div class="sync-service">
            <div class="sync-service__logo sync-service__logo--letterboxd">L</div>
            <div class="sync-service__body">
              <div class="sync-service__name">
                Letterboxd
                <span class="badge badge--gold">file sync</span>
              </div>
              <div class="sync-service__desc">
                Letterboxd has no public write API, so WHU keeps a diary CSV continuously
                up to date at <code>data/exports/letterboxd-diary.csv</code>
                ${fileFor('letterboxd-diary.csv')
                  ? `— refreshed ${relativeDay(fileFor('letterboxd-diary.csv').updatedAt).toLowerCase()}.`
                  : '.'}
                Upload it and Letterboxd matches every film by TMDB id.
              </div>
            </div>
            <div class="btn-row">
              <a class="btn btn--sm" href="/api/exports/letterboxd-diary.csv" download>${icon('download')} CSV</a>
              <a class="btn btn--sm btn--primary" href="https://letterboxd.com/import/" target="_blank" rel="noopener">
                ${icon('external')} Import
              </a>
            </div>
          </div>

          <!-- IMDb -->
          <div class="sync-service">
            <div class="sync-service__logo sync-service__logo--imdb">i</div>
            <div class="sync-service__body">
              <div class="sync-service__name">
                IMDb
                <span class="badge badge--gold">file sync</span>
              </div>
              <div class="sync-service__desc">
                IMDb is read-only for third-party apps too, so WHU maintains
                <code>imdb-ratings.csv</code> and <code>imdb-watchlist.csv</code>
                ${fileFor('imdb-ratings.csv')
                  ? `— refreshed ${relativeDay(fileFor('imdb-ratings.csv').updatedAt).toLowerCase()}.`
                  : '.'}
              </div>
            </div>
            <div class="btn-row">
              <a class="btn btn--sm" href="/api/exports/imdb-ratings.csv" download>${icon('download')} Ratings</a>
              <a class="btn btn--sm" href="/api/exports/imdb-watchlist.csv" download>${icon('download')} Watchlist</a>
              <a class="btn btn--sm btn--primary" href="https://www.imdb.com/list/create/" target="_blank" rel="noopener">
                ${icon('external')} Import
              </a>
            </div>
          </div>

          <div class="help">
            Files regenerate a few seconds after any change, and on every sync run.
            They live in <code>data/exports/</code>.
          </div>
        </section>

        <!-- ============ APPEARANCE ============ -->
        <section class="section" id="s-appearance" data-reveal hidden>
          <div class="section__head"><h2 class="section__title">Appearance</h2></div>
          <div class="panel">
            <div class="field">
              <label class="label">Theme</label>
              <div class="chip-row">
                <button class="chip ${theme === 'dark' ? 'is-on' : ''}" data-theme-set="dark">
                  ${icon('moon')} Projection room
                </button>
                <button class="chip ${theme === 'light' ? 'is-on' : ''}" data-theme-set="light">
                  ${icon('sun')} Gallery
                </button>
              </div>
              <div class="help">
                Press <kbd class="kbd">T</kbd> anywhere to flip between them.
              </div>
            </div>

            <div class="field" style="margin-bottom:0">
              <label class="label" for="pref-region">Streaming region</label>
              <select class="select" id="pref-region" style="max-width:200px">
                ${['US', 'GB', 'IN', 'CA', 'AU', 'DE', 'FR', 'JP', 'BR', 'ES', 'IT', 'NL', 'SE', 'KR', 'MX']
                  .map(code => `<option value="${code}">${code}</option>`).join('')}
              </select>
              <div class="help">Used for “Where to watch” and the Discover provider filter.</div>
            </div>
          </div>
        </section>

        <!-- ============ IMPORT ============ -->
        <section class="section" id="s-import" data-reveal hidden>
          <div class="section__head"><h2 class="section__title">Bring your history in</h2></div>

          <div class="tabs" id="import-tabs">
            <button class="tab is-active" data-tab="json">WHU backup</button>
            <button class="tab" data-tab="trakt">Trakt export</button>
            <button class="tab" data-tab="imdb">IMDb CSV</button>
            <button class="tab" data-tab="letterboxd">Letterboxd CSV</button>
          </div>

          <div data-panel="json">
            <label class="dropzone">
              ${icon('upload')}
              <b>Drop a WHU export here</b>
              <span>Replaces everything with the contents of the file.</span>
              <input type="file" accept=".json" id="file-json">
            </label>
          </div>

          <div data-panel="trakt" hidden>
            <p class="help" style="margin-top:0">
              Request an export from <b>Trakt → Settings → Data</b>, unzip it, then select
              <b>every</b> JSON file at once. Watch history, ratings, watchlist, custom
              lists and favourites all come across.
            </p>
            <label class="dropzone">
              ${icon('upload')}
              <b>Select all Trakt JSON files</b>
              <input type="file" accept=".json" id="file-trakt" multiple>
            </label>
            <label class="switch" style="margin-top:14px">
              <input type="checkbox" id="trakt-fetch-art" checked>
              <span class="switch__track"></span>
              <span>Fetch artwork and metadata from TMDB afterwards (slower, worth it)</span>
            </label>
          </div>

          <div data-panel="imdb" hidden>
            <p class="help" style="margin-top:0">
              IMDb → Your Ratings → Export. Ratings become WHU ratings, and each title is
              logged as watched on the date you rated it.
            </p>
            <label class="dropzone">
              ${icon('upload')}
              <b>Drop your IMDb ratings CSV</b>
              <input type="file" accept=".csv" id="file-imdb">
            </label>
          </div>

          <div data-panel="letterboxd" hidden>
            <p class="help" style="margin-top:0">
              Letterboxd → Settings → Import &amp; Export → Export Your Data. Use
              <code>diary.csv</code> or <code>watched.csv</code>.
            </p>
            <label class="dropzone">
              ${icon('upload')}
              <b>Drop your Letterboxd CSV</b>
              <input type="file" accept=".csv" id="file-lb">
            </label>
          </div>

          <div id="import-status" class="help"></div>
          <div id="import-log" class="log"></div>
        </section>

        <!-- ============ EXPORT ============ -->
        <section class="section" id="s-export" data-reveal hidden>
          <div class="section__head"><h2 class="section__title">Take your data with you</h2></div>
          <div class="panel">
            <div class="btn-row">
              <button class="btn btn--primary" id="export-json">${icon('download')} Full JSON backup</button>
              <button class="btn" id="export-movies-txt">${icon('film')} Films as text</button>
              <button class="btn" id="export-tv-txt">${icon('tv')} Shows as text</button>
              <button class="btn" id="regen-exports">${icon('refresh')} Rebuild sync files</button>
            </div>
            <div class="help">
              Text exports are one title per line: <code>Title (Year) - Rating</code>.
              The JSON backup restores everything, including custom artwork and notes.
            </div>
            <div id="export-files" style="margin-top:18px"></div>
          </div>
        </section>

        <!-- ============ LIBRARY ============ -->
        <section class="section" id="s-library" data-reveal hidden>
          <div class="section__head"><h2 class="section__title">Library maintenance</h2></div>

          <div class="panel" style="margin-bottom:14px">
            <div class="panel__title">TMDB metadata</div>
            <p class="help" style="margin-top:0">
              Fills in posters, genres, runtimes and cast for everything in your history
              and lists. Run it after a big import.
            </p>
            <button class="btn btn--primary" id="populate-cache">${icon('refresh')} Fetch missing metadata</button>
          </div>

          <div class="panel">
            <div class="panel__title">Artwork cache</div>
            <p class="help" style="margin-top:0" id="art-cache-info">Measuring…</p>
            <p class="help">
              Every poster and backdrop is downloaded once at full resolution and served
              from disk after that, so the app stays sharp and fast offline.
            </p>
          </div>
        </section>

        <!-- ============ APP ============ -->
        <section class="section" id="s-app" data-reveal hidden>
          <div class="section__head"><h2 class="section__title">Application</h2></div>
          <div class="panel">
            <div class="panel__title">Shortcuts</div>
            <dl class="fact-list">
              <div class="fact"><dt>Command palette</dt><dd><kbd class="kbd">Ctrl K</kbd> or <kbd class="kbd">/</kbd></dd></div>
              <div class="fact"><dt>Toggle theme</dt><dd><kbd class="kbd">T</kbd></dd></div>
              <div class="fact"><dt>Home · Discover</dt><dd><kbd class="kbd">G</kbd> · <kbd class="kbd">D</kbd></dd></div>
              <div class="fact"><dt>History · Lists</dt><dd><kbd class="kbd">H</kbd> · <kbd class="kbd">L</kbd></dd></div>
              <div class="fact"><dt>Progress · Stats</dt><dd><kbd class="kbd">P</kbd> · <kbd class="kbd">S</kbd></dd></div>
            </dl>
          </div>

          <div class="panel" style="margin-top:14px">
            <div class="panel__title">Stop the app</div>
            <p class="help" style="margin-top:0">
              Shuts down the local server cleanly — the same thing the power button in the
              top bar does. Your data is already saved.
            </p>
            <button class="btn btn--danger" id="quit-from-settings">${icon('power')} Quit WHU</button>
          </div>
        </section>

        <!-- ============ DANGER ============ -->
        <section class="section" id="s-danger" data-reveal hidden>
          <div class="section__head">
            <h2 class="section__title" style="color:var(--danger)">Danger zone</h2>
          </div>
          <div class="panel" style="border-color:color-mix(in srgb,var(--danger) 30%,var(--border))">
            <div class="btn-row">
              <button class="btn btn--danger" id="nuke-history">${icon('trash')} Erase watch history</button>
              <button class="btn btn--danger" id="clear-all">${icon('alert')} Erase everything</button>
            </div>
            <div class="help">
              Erasing history keeps your lists, ratings and notes. Erasing everything drops
              the local database entirely — export a backup first.
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>`;
}

export async function init() {
  /* ---------- section navigation ---------- */
  document.getElementById('settings-nav')?.addEventListener('click', event => {
    const link = event.target.closest('[data-section]');
    if (!link) return;

    event.preventDefault();

    document.querySelectorAll('#settings-nav a').forEach(item =>
      item.classList.toggle('is-active', item === link));

    SECTIONS.forEach(item => {
      const element = document.getElementById(`s-${item.id}`);
      if (element) element.hidden = item.id !== link.dataset.section;
    });
  });

  /* ---------- sync ---------- */
  document.getElementById('sync-now')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" style="width:14px;height:14px"></span> Syncing…`;

    const report = await syncNow({ manual: true });

    button.disabled = false;
    button.innerHTML = `${icon('refresh')} Sync now`;

    if (report.errors?.length) {
      showToast(report.errors[0], 'error', 5000);
    } else {
      showToast(
        `Sync complete — ${report.pushed} pushed, ${report.pulled} pulled, export files rebuilt`,
        'success',
        4500
      );
    }

    const last = document.getElementById('sync-last');
    if (last) last.textContent = `Last run just now at ${formatTime(new Date().toISOString())}.`;
  });

  document.getElementById('sync-auto')?.addEventListener('change', async event => {
    await store.setSetting(SYNC_SETTINGS.AUTO, event.target.checked);
    await restartSchedule();
    showToast(event.target.checked ? 'Automatic sync on' : 'Automatic sync off', 'info');
  });

  document.getElementById('sync-interval')?.addEventListener('change', async event => {
    await store.setSetting(SYNC_SETTINGS.INTERVAL, Number(event.target.value));
    await restartSchedule();
    showToast('Sync interval updated', 'success');
  });

  document.getElementById('sync-pull')?.addEventListener('change', async event => {
    await store.setSetting(SYNC_SETTINGS.PULL, event.target.checked);
    showToast(event.target.checked ? 'Will pull from Trakt' : 'Push only', 'info');
  });

  document.getElementById('trakt-keys')?.addEventListener('click', openTraktKeys);
  document.getElementById('trakt-connect')?.addEventListener('click', connectTrakt);

  document.getElementById('trakt-disconnect')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: 'Disconnect Trakt?',
      message: 'WHU stops pushing and pulling. Nothing already synced is removed from Trakt.',
      confirmLabel: 'Disconnect',
      danger: true,
    });

    if (!ok) return;

    await trakt.disconnect();
    showToast('Trakt disconnected', 'info');
    location.reload();
  });

  /* ---------- appearance ---------- */
  document.querySelectorAll('[data-theme-set]').forEach(button => {
    button.addEventListener('click', () => {
      applyTheme(button.dataset.themeSet, { persist: true });

      document.querySelectorAll('[data-theme-set]').forEach(item =>
        item.classList.toggle('is-on', item === button));
    });
  });

  const regionSelect = document.getElementById('pref-region');
  if (regionSelect) {
    const fallback = (navigator.language?.split('-')[1] || 'US').toUpperCase();
    regionSelect.value = await store.getSetting('discover.region', fallback) || fallback;

    regionSelect.addEventListener('change', async () => {
      await store.setSetting('discover.region', regionSelect.value);
      showToast(`Region set to ${regionSelect.value}`, 'success');
    });
  }

  /* ---------- import ---------- */
  document.getElementById('import-tabs')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;

    document.querySelectorAll('#import-tabs .tab').forEach(item =>
      item.classList.toggle('is-active', item === tab));

    document.querySelectorAll('[data-panel]').forEach(panel => {
      panel.hidden = panel.dataset.panel !== tab.dataset.tab;
    });
  });

  document.getElementById('file-json')?.addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;

    try {
      const data = JSON.parse(await file.text());
      if (!data.version) throw new Error('That does not look like a WHU export');

      await store.importAll(data);
      showToast(`Imported ${plural(data.history?.length || 0, 'watch', 'watches')}`, 'success');
      setTimeout(() => location.reload(), 900);
    } catch (error) {
      showToast(`Import failed: ${error.message}`, 'error', 5000);
    }
  });

  document.getElementById('file-imdb')?.addEventListener('change', async event => {
    const file = event.target.files[0];
    if (file) await importImdb(await file.text());
  });

  document.getElementById('file-lb')?.addEventListener('change', async event => {
    const file = event.target.files[0];
    if (file) await importLetterboxd(await file.text());
  });

  document.getElementById('file-trakt')?.addEventListener('change', async event => {
    const files = [...event.target.files];
    if (files.length) {
      await importTrakt(files, document.getElementById('trakt-fetch-art')?.checked);
    }
  });

  /* ---------- export ---------- */
  document.getElementById('export-json')?.addEventListener('click', async () => {
    const data = await store.exportAll();
    downloadText(`whu-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
    showToast('Backup downloaded', 'success');
  });

  document.getElementById('export-movies-txt')?.addEventListener('click', () => exportText('movie'));
  document.getElementById('export-tv-txt')?.addEventListener('click', () => exportText('tv'));

  document.getElementById('regen-exports')?.addEventListener('click', async () => {
    const summary = await refreshExportFiles();
    showToast(`Rebuilt — ${summary.letterboxdRows} diary rows, ${summary.imdbRatingRows} IMDb ratings`, 'success');
    paintExportFiles();
  });

  paintExportFiles();

  /* ---------- library ---------- */
  document.getElementById('populate-cache')?.addEventListener('click', populateCache);
  paintArtworkCache();

  /* ---------- app ---------- */
  document.getElementById('quit-from-settings')?.addEventListener('click', () => quitApp());

  /* ---------- danger ---------- */
  document.getElementById('nuke-history')?.addEventListener('click', async () => {
    const history = await store.getHistory();

    const ok = await confirmModal({
      title: 'Erase your watch history?',
      message: `${plural(history.length, 'entry', 'entries')} will be deleted. Lists, ratings and notes survive.`,
      confirmLabel: 'Erase history',
      danger: true,
    });

    if (!ok) return;

    await store.nukeHistory();
    showToast(`Erased ${plural(history.length, 'entry', 'entries')}`, 'info');
  });

  document.getElementById('clear-all')?.addEventListener('click', async () => {
    const ok = await confirmModal({
      title: 'Erase absolutely everything?',
      message: 'The whole local database goes. This cannot be undone — export a backup first.',
      confirmLabel: 'Erase everything',
      danger: true,
    });

    if (!ok) return;

    await db.delete();
    location.reload();
  });
}

/* ==================== Trakt ==================== */

async function openTraktKeys() {
  const status = await trakt.getStatus();

  showModal(
    'Trakt API keys',
    `<p class="help" style="margin-top:0">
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
     <div class="field" style="margin:0">
       <label class="label" for="trakt-secret">Client secret</label>
       <input class="input" id="trakt-secret" type="password" placeholder="${status.configured ? '•••••• (saved)' : ''}">
     </div>`,
    `<button class="btn" data-modal-cancel>Cancel</button>
     <button class="btn btn--primary" data-save-keys>Save keys</button>`
  );

  document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());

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
      location.reload();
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
    `<p class="help" style="margin-top:0">
       Open <a href="${device.verification_url}" target="_blank" rel="noopener">
       ${escapeHtml(device.verification_url)}</a> and enter this code.
       This window updates itself the moment you approve.
     </p>
     <div class="device-code">${escapeHtml(device.user_code)}</div>
     <div class="loading" id="device-wait">
       <span class="spinner"></span> Waiting for approval…
     </div>`,
    `<button class="btn" data-modal-cancel>Cancel</button>
     <a class="btn btn--primary" href="${device.verification_url}" target="_blank" rel="noopener">
       ${icon('external')} Open Trakt
     </a>`,
    { locked: true }
  );

  const controller = new AbortController();
  document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => {
    controller.abort();
    hideModal();
  });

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
    await syncNow({ manual: true });
    location.reload();
  } catch (error) {
    if (error.message !== 'Cancelled') showToast(error.message, 'error', 5000);
    hideModal();
  }
}

/* ==================== exports ==================== */

async function paintExportFiles() {
  const host = document.getElementById('export-files');
  if (!host) return;

  const files = await listExportFiles();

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
      <a class="btn btn--sm" href="${file.url}" download>${icon('download')}</a>
    </div>`).join('');
}

async function exportText(mediaType) {
  const history = await store.getHistory();
  const isMovie = mediaType === 'movie';

  const relevant = history.filter(entry => isMovie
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

/* ==================== library ==================== */

async function paintArtworkCache() {
  const host = document.getElementById('art-cache-info');
  if (!host) return;

  try {
    const response = await fetch('/api/image/stats');
    const stats = await response.json();

    host.innerHTML = `<b>${stats.files.toLocaleString()}</b> images cached ·
      <b>${(stats.bytes / 1024 / 1024).toFixed(1)} MB</b> on disk in <code>data/tmdb-images/</code>.`;
  } catch {
    host.textContent = 'Artwork cache size is unavailable.';
  }
}

async function populateCache() {
  const button = document.getElementById('populate-cache');
  if (!button) return;

  button.disabled = true;
  button.innerHTML = `<span class="spinner" style="width:14px;height:14px"></span> Scanning…`;

  const keys = new Set();
  const history = await store.getHistory();

  for (const entry of history) {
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
    const id = parseInt(rawId, 10);
    const cached = await store.getCached(id, type);

    const thin = !cached
      || (type === 'movie' && (!Array.isArray(cached.genres) || !cached.images))
      || (type === 'tv' && (!Array.isArray(cached.seasons) || !cached.images))
      || (type === 'person' && !cached.combined_credits);

    if (thin) pending.push(key);
  }

  log(`Found ${pending.length} of ${keys.size} titles needing a refresh.`);

  let done = 0;

  for (const key of pending) {
    const [type, rawId] = key.split('_');
    const id = parseInt(rawId, 10);

    try {
      const data = type === 'movie' ? await tmdb.getMovie(id)
        : type === 'person' ? await tmdb.getPerson(id)
        : await tmdb.getTV(id);

      await store.setCache(id, type, data);
      done++;

      if (done % 5 === 0) {
        button.innerHTML = `<span class="spinner" style="width:14px;height:14px"></span> ${done}/${pending.length}`;
        status(`Fetching metadata: ${done} of ${pending.length}…`);
      }
    } catch { /* skip and keep going */ }

    await new Promise(resolve => setTimeout(resolve, 320));
  }

  log(`Refreshed ${done} titles.`);
  status(`Done — ${done} titles refreshed.`);

  button.disabled = false;
  button.innerHTML = `${icon('refresh')} Fetch missing metadata`;
  showToast(`Metadata refreshed for ${plural(done, 'title')}`, 'success');
  paintArtworkCache();
}

/* ==================== importers ==================== */

function status(message) {
  const element = document.getElementById('import-status');
  if (element) element.textContent = message;
}

function log(message) {
  const element = document.getElementById('import-log');
  if (element) {
    element.insertAdjacentHTML('beforeend', `${escapeHtml(message)}<br>`);
    element.scrollTop = element.scrollHeight;
  }
}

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

async function importImdb(text) {
  const rows = parseCsv(text);
  status(`Found ${rows.length} rows. Matching against TMDB…`);

  let imported = 0;

  for (const row of rows) {
    const imdbId = row.Const || row.const;
    if (!imdbId) continue;

    try {
      const result = await tmdb.findByImdb(imdbId);
      const movie = result.movie_results?.[0];
      const show = result.tv_results?.[0];
      const item = movie || show;

      if (!item) { log(`skipped ${row.Title || imdbId} — no TMDB match`); continue; }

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

      log(`imported ${item.title || item.name}`);
      imported++;
    } catch (error) {
      log(`failed ${row.Title || imdbId}: ${error.message}`);
    }

    await new Promise(resolve => setTimeout(resolve, 320));
  }

  status(`Imported ${imported} of ${rows.length} rows.`);
  showToast(`Imported ${plural(imported, 'title')} from IMDb`, 'success');
}

async function importLetterboxd(text) {
  const rows = parseCsv(text);
  status(`Found ${rows.length} rows. Matching against TMDB…`);

  let imported = 0;

  for (const row of rows) {
    const title = row.Name || row.name;
    const year = row.Year || row.year;
    if (!title) continue;

    try {
      let match = null;

      if (row.tmdbID) {
        match = { id: Number(row.tmdbID), title };
      } else {
        const results = await tmdb.searchMovies(title);
        match = results.find(item => item.title === title && item.release_date?.startsWith(year))
          || results[0];
      }

      if (!match) { log(`skipped ${title} — no match`); continue; }

      const rating = Math.round(parseFloat(row.Rating || '0') * 2) || null;
      const watchedAt = (row['Watched Date'] || row.Date)
        ? new Date(row['Watched Date'] || row.Date).toISOString()
        : undefined;

      await store.addWatch({ tmdbId: match.id, mediaType: 'movie', title: match.title || title, watchedAt });
      if (rating) await store.setRating(match.id, 'movie', rating);

      log(`imported ${match.title || title}`);
      imported++;
    } catch (error) {
      log(`failed ${title}: ${error.message}`);
    }

    await new Promise(resolve => setTimeout(resolve, 320));
  }

  status(`Imported ${imported} of ${rows.length} rows.`);
  showToast(`Imported ${plural(imported, 'film')} from Letterboxd`, 'success');
}

async function importTrakt(files, fetchArtwork = true) {
  const byName = {};

  for (const file of files) {
    try {
      byName[file.name] = JSON.parse(await file.text());
    } catch {
      log(`skipped ${file.name} — not valid JSON`);
    }
  }

  log(`Loaded ${Object.keys(byName).length} files.`);
  const totals = { history: 0, ratings: 0, lists: 0, items: 0 };

  /* history */
  for (const name of Object.keys(byName).filter(key => key.startsWith('watched-history-')).sort()) {
    const rows = byName[name];
    if (!Array.isArray(rows)) continue;

    status(`Importing ${name}…`);

    for (const row of rows) {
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
    }

    log(`${name}: ${rows.length} rows`);
  }

  /* ratings */
  const ratingFiles = {
    'ratings-movies.json': 'movie',
    'ratings-shows.json': 'show',
    'ratings-episodes.json': 'episode',
    'ratings-seasons.json': 'season',
  };

  for (const [name, kind] of Object.entries(ratingFiles)) {
    if (!Array.isArray(byName[name])) continue;
    status(`Importing ${kind} ratings…`);

    for (const row of byName[name]) {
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

    log(`${name}: ${byName[name].length} ratings`);
  }

  /* watchlist */
  if (Array.isArray(byName['lists-watchlist.json'])) {
    const lists = await store.getLists();
    const watchlist = lists.find(list => list.isDefault)
      || await store.createList('Watchlist', 'Default watchlist', true);

    for (const row of byName['lists-watchlist.json']) {
      if (row.type === 'movie' && row.movie?.ids?.tmdb) {
        await store.addToList(watchlist.id, {
          tmdbId: row.movie.ids.tmdb, mediaType: 'movie', title: row.movie.title || '',
        });
        totals.items++;
      } else if (row.type === 'show' && row.show?.ids?.tmdb) {
        await store.addToList(watchlist.id, {
          tmdbId: row.show.ids.tmdb, mediaType: 'tv', title: row.show.title || '',
        });
        totals.items++;
      }
    }

    log(`Watchlist: ${byName['lists-watchlist.json'].length} items`);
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

      if (Array.isArray(byName[dataFile])) {
        for (const row of byName[dataFile]) {
          if (row.type === 'movie' && row.movie?.ids?.tmdb) {
            await store.addToList(list.id, {
              tmdbId: row.movie.ids.tmdb, mediaType: 'movie', title: row.movie.title || '',
            });
            totals.items++;
          } else if (row.type === 'show' && row.show?.ids?.tmdb) {
            await store.addToList(list.id, {
              tmdbId: row.show.ids.tmdb, mediaType: 'tv', title: row.show.title || '',
            });
            totals.items++;
          }
        }
      }

      log(`List “${meta.name}” created`);
    }
  }

  /* favourites */
  if (Array.isArray(byName['lists-favorites.json']) && byName['lists-favorites.json'].length > 0) {
    const favourites = await store.createList('Favourites (Trakt)', 'Imported from Trakt favourites');
    totals.lists++;

    for (const row of byName['lists-favorites.json']) {
      if (row.type === 'movie' && row.movie?.ids?.tmdb) {
        await store.addToList(favourites.id, {
          tmdbId: row.movie.ids.tmdb, mediaType: 'movie', title: row.movie.title || '',
        });
        totals.items++;
      } else if (row.type === 'show' && row.show?.ids?.tmdb) {
        await store.addToList(favourites.id, {
          tmdbId: row.show.ids.tmdb, mediaType: 'tv', title: row.show.title || '',
        });
        totals.items++;
      }
    }
  }

  status(`Imported ${totals.history} watches, ${totals.ratings} ratings, ${totals.lists} lists.`);
  showToast('Trakt export imported', 'success');

  if (fetchArtwork) {
    log('Fetching artwork and metadata from TMDB…');
    await populateCache();
  }
}
