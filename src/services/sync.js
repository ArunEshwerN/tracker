/* Background sync.

   Trakt is the only one of the three with a public write API, so it gets a
   real two-way sync. Letterboxd and IMDb only accept file uploads, so WHU
   keeps their import files continuously fresh on disk instead — the same
   trigger, a different last mile. */

import * as store from '../core/store.js';
import * as trakt from './trakt.js';
import { refreshExportFiles } from './exports.js';

const SETTING_AUTO = 'sync.auto';
const SETTING_INTERVAL = 'sync.intervalMinutes';
const SETTING_LAST = 'sync.lastRunAt';
const SETTING_PULL = 'sync.pullFromTrakt';
const SETTING_SUCCESS = 'sync.lastSuccessAt';
const SETTING_ERRORS = 'sync.lastErrors';

let running = false;
let timer = null;
let kickOffTimer = null;
let debounceTimer = null;
let listening = false;

/* ---------- status pill ---------- */

function setStatus(state, label) {
  const pill = document.getElementById('status-pill');
  const text = document.getElementById('status-label');
  if (!pill || !text) return;

  pill.classList.toggle('status-pill--syncing', state === 'syncing');
  pill.classList.toggle('status-pill--offline', state === 'offline');
  text.textContent = label;
}

/* ---------- dedupe keys ---------- */

function minuteKey(iso) {
  return typeof iso === 'string' ? iso.slice(0, 16) : '';
}

function historyKey(entry) {
  return entry.mediaType === 'episode'
    ? `e:${entry.showTmdbId}:${entry.seasonNumber}:${entry.episodeNumber}:${minuteKey(entry.watchedAt)}`
    : `m:${entry.tmdbId}:${minuteKey(entry.watchedAt)}`;
}

/* ---------- Trakt: push ---------- */

async function pushToTrakt(since) {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  const fresh = entry => !since || String(entry.watchedAt) > since;

  const movies = history
    .filter(entry => entry.mediaType === 'movie' && entry.tmdbId && fresh(entry))
    .map(entry => trakt.movieEntry(entry.tmdbId, { watched_at: entry.watchedAt }));

  const episodes = history.filter(entry =>
    entry.mediaType === 'episode' && entry.showTmdbId && fresh(entry)
  ).map(entry => ({
    showTmdbId: entry.showTmdbId,
    seasonNumber: entry.seasonNumber,
    episodeNumber: entry.episodeNumber,
    watched_at: entry.watchedAt,
  }));

  let pushed = 0;

  if (movies.length || episodes.length) {
    const result = await trakt.call('sync/history', {
      method: 'POST',
      body: { movies, shows: trakt.nestEpisodes(episodes) },
    });

    pushed += (result?.added?.movies || 0) + (result?.added?.episodes || 0);
  }

  /* ratings ------------------------------------------------------- */
  const ratedMovies = [];
  const ratedShows = [];
  const ratedEpisodes = [];

  for (const [key, value] of Object.entries(ratings)) {
    if (!value?.rating) continue;
    if (since && String(value.at) <= since) continue;

    const [type, id, seasonPart, episodePart] = key.split('_');

    if (type === 'movie') {
      ratedMovies.push(trakt.movieEntry(id, { rating: value.rating, rated_at: value.at }));
      continue;
    }

    if (type !== 'tv') continue;

    if (episodePart) {
      ratedEpisodes.push({
        showTmdbId: Number(id),
        seasonNumber: Number(seasonPart.slice(1)),
        episodeNumber: Number(episodePart.slice(1)),
        rating: value.rating,
        rated_at: value.at,
      });
    } else if (seasonPart) {
      // Season ratings ride along on the show payload.
      ratedShows.push({
        ids: { tmdb: Number(id) },
        seasons: [{ number: Number(seasonPart.slice(1)), rating: value.rating, rated_at: value.at }],
      });
    } else {
      ratedShows.push({ ids: { tmdb: Number(id) }, rating: value.rating, rated_at: value.at });
    }
  }

  if (ratedMovies.length || ratedShows.length || ratedEpisodes.length) {
    const result = await trakt.call('sync/ratings', {
      method: 'POST',
      body: {
        movies: ratedMovies,
        shows: [...ratedShows, ...trakt.nestEpisodes(ratedEpisodes)],
      },
    });

    pushed += (result?.added?.movies || 0)
      + (result?.added?.shows || 0)
      + (result?.added?.seasons || 0)
      + (result?.added?.episodes || 0);
  }

  /* watchlist ----------------------------------------------------- */
  const lists = await store.getLists();
  const watchlist = lists.find(list => list.isDefault);

  if (watchlist?.items?.length) {
    await trakt.call('sync/watchlist', {
      method: 'POST',
      body: {
        movies: watchlist.items
          .filter(item => item.mediaType === 'movie')
          .map(item => trakt.movieEntry(item.tmdbId)),
        shows: watchlist.items
          .filter(item => item.mediaType === 'tv')
          .map(item => trakt.movieEntry(item.tmdbId)),
      },
    });
  }

  return pushed;
}

/* ---------- Trakt: pull ---------- */

async function pullFromTrakt() {
  const local = await store.getHistory();
  const known = new Set(local.map(historyKey));
  let added = 0;

  const movies = await trakt.callAll('sync/history/movies');

  for (const row of movies) {
    const tmdbId = row.movie?.ids?.tmdb;
    if (!tmdbId) continue;

    const entry = {
      tmdbId,
      mediaType: 'movie',
      title: row.movie?.title || '',
      watchedAt: row.watched_at,
    };

    if (known.has(historyKey(entry))) continue;

    known.add(historyKey(entry));
    await store.addWatch(entry);
    added++;
  }

  const episodes = await trakt.callAll('sync/history/episodes');

  for (const row of episodes) {
    const showId = row.show?.ids?.tmdb;
    if (!showId) continue;

    const entry = {
      tmdbId: row.episode?.ids?.tmdb || 0,
      mediaType: 'episode',
      showTmdbId: showId,
      showTitle: row.show?.title || '',
      seasonNumber: row.episode?.season,
      episodeNumber: row.episode?.number,
      title: row.episode?.title || '',
      watchedAt: row.watched_at,
    };

    if (known.has(historyKey(entry))) continue;

    known.add(historyKey(entry));
    await store.addWatch(entry);
    added++;
  }

  /* ratings we do not already hold locally */
  const existingRatings = await store.getRatings();

  const remoteMovieRatings = await trakt.callAll('sync/ratings/movies');
  for (const row of remoteMovieRatings) {
    const tmdbId = row.movie?.ids?.tmdb;
    if (!tmdbId || existingRatings[`movie_${tmdbId}`]) continue;
    await store.setRating(tmdbId, 'movie', row.rating);
    added++;
  }

  const remoteShowRatings = await trakt.callAll('sync/ratings/shows');
  for (const row of remoteShowRatings) {
    const tmdbId = row.show?.ids?.tmdb;
    if (!tmdbId || existingRatings[`tv_${tmdbId}`]) continue;
    await store.setRating(tmdbId, 'tv', row.rating);
    added++;
  }

  return added;
}

/* ---------- orchestration ---------- */

export async function syncNow({ manual = false } = {}) {
  if (running) return { skipped: true };
  running = true;
  setStatus('syncing', 'SYNCING');

  const report = { pushed: 0, pulled: 0, exports: null, errors: [] };

  try {
    const status = await trakt.getStatus();
    const since = await store.getSetting(SETTING_LAST, null);
    const shouldPull = await store.getSetting(SETTING_PULL, true);

    if (status.connected) {
      try {
        report.pushed = await pushToTrakt(manual ? null : since);
      } catch (error) {
        report.errors.push(`Trakt push: ${error.message}`);
      }

      if (shouldPull) {
        try {
          report.pulled = await pullFromTrakt();
        } catch (error) {
          report.errors.push(`Trakt pull: ${error.message}`);
        }
      }
    }

    try {
      report.exports = await refreshExportFiles();
    } catch (error) {
      report.errors.push(`Export files: ${error.message}`);
    }

    const now = new Date().toISOString();
    await store.setSetting(SETTING_LAST, now);
    await store.setSetting(SETTING_ERRORS, report.errors);
    if (!report.errors.length) await store.setSetting(SETTING_SUCCESS, now);
    if (status.configured) await trakt.saveConfig({ lastSyncAt: now }).catch(() => {});

    setStatus(report.errors.length ? 'offline' : 'live', report.errors.length ? 'SYNC ISSUE' : 'SYNCED');

    // Settle back to the resting state after a moment.
    setTimeout(() => setStatus('live', 'LOCAL'), 4000);
  } finally {
    running = false;
  }

  window.dispatchEvent(new CustomEvent('whu:sync-done', { detail: report }));
  return report;
}

/** Boots the scheduler: interval, change-triggered, and manual. */
function bindListeners() {
  if (listening) return;
  listening = true;

  window.addEventListener('whu:sync-now', () => syncNow({ manual: true }));

  window.addEventListener('whu:data-saved', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      // Export files should always mirror the library, even without Trakt.
      try {
        await refreshExportFiles();
      } catch { /* the local endpoint is simply unavailable */ }
    }, 8000);
  });
}

export async function startSync() {
  bindListeners();

  const auto = await store.getSetting(SETTING_AUTO, true);
  if (!auto) return;

  const minutes = Number(await store.getSetting(SETTING_INTERVAL, 30)) || 30;

  if (timer) clearInterval(timer);
  timer = setInterval(() => syncNow(), minutes * 60 * 1000);

  // The first run waits for the app to settle — a sync walks the whole
  // library and would otherwise fight the first page render for the
  // main thread.
  const kickOff = () => syncNow();
  clearTimeout(kickOffTimer);
  kickOffTimer = setTimeout(() => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(kickOff, { timeout: 20000 });
    } else {
      kickOff();
    }
  }, 25000);
}

export async function restartSchedule() {
  if (timer) clearInterval(timer);
  timer = null;
  clearTimeout(kickOffTimer);
  await startSync();
}

export const SYNC_SETTINGS = {
  AUTO: SETTING_AUTO,
  INTERVAL: SETTING_INTERVAL,
  LAST: SETTING_LAST,
  PULL: SETTING_PULL,
  SUCCESS: SETTING_SUCCESS,
  ERRORS: SETTING_ERRORS,
};
