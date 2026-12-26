/* Ready-to-upload files for the services that have no public write API.

   Letterboxd and IMDb both import CSV but neither lets an app push watches,
   so WHU keeps the files continuously up to date in data/exports and links
   straight to each site's importer. */

import * as store from '../core/store.js';

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

/**
 * Rows stamped with the Unix epoch came from imports with no real watch
 * date. Sending 1970-01-01 to Letterboxd or IMDb would plant a fake diary
 * entry, so those are exported without a date instead.
 */
function dateOnly(iso) {
  if (typeof iso !== 'string') return '';
  const day = iso.slice(0, 10);
  return day === '1970-01-01' ? '' : day;
}

/** Collects the movie side of the library once, for both exporters. */
async function collectMovies() {
  const history = await store.getHistory();
  const ratings = await store.getRatings();
  const rows = [];

  for (const entry of history) {
    if (entry.mediaType !== 'movie' || !entry.tmdbId) continue;

    const cached = await store.getCached(entry.tmdbId, 'movie');

    rows.push({
      tmdbId: entry.tmdbId,
      imdbId: cached?.imdb_id || '',
      title: cached?.title || entry.title || '',
      year: cached?.release_date?.slice(0, 4) || '',
      watchedAt: entry.watchedAt,
      rating: ratings[`movie_${entry.tmdbId}`]?.rating || '',
    });
  }

  // Oldest first reads better in both importers.
  rows.sort((a, b) => String(a.watchedAt).localeCompare(String(b.watchedAt)));

  const seen = new Set();
  for (const row of rows) {
    row.rewatch = seen.has(row.tmdbId) ? 'true' : 'false';
    seen.add(row.tmdbId);
  }

  return rows;
}

async function collectShows() {
  const history = await store.getHistory();
  const ratings = await store.getRatings();
  const shows = new Map();

  for (const entry of history) {
    if (entry.mediaType !== 'episode' || !entry.showTmdbId) continue;

    if (!shows.has(entry.showTmdbId)) {
      const cached = await store.getCached(entry.showTmdbId, 'tv');

      shows.set(entry.showTmdbId, {
        tmdbId: entry.showTmdbId,
        imdbId: cached?.external_ids?.imdb_id || '',
        title: cached?.name || entry.showTitle || '',
        year: cached?.first_air_date?.slice(0, 4) || '',
        episodes: 0,
        lastWatched: entry.watchedAt,
        rating: ratings[`tv_${entry.showTmdbId}`]?.rating || '',
      });
    }

    const show = shows.get(entry.showTmdbId);
    show.episodes += 1;
    if (String(entry.watchedAt) > String(show.lastWatched)) show.lastWatched = entry.watchedAt;
  }

  return [...shows.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Letterboxd's diary importer. It matches on tmdbID first, so every row
 * lands on the right film even when titles collide.
 */
export function letterboxdCsv(movies) {
  return csv(
    ['tmdbID', 'imdbID', 'Title', 'Year', 'WatchedDate', 'Rating10', 'Rewatch'],
    movies.map(movie => [
      movie.tmdbId,
      movie.imdbId,
      movie.title,
      movie.year,
      dateOnly(movie.watchedAt),
      movie.rating || '',
      movie.rewatch,
    ])
  );
}

/** IMDb list/ratings importer keys on the `Const` (tt…) column. */
export function imdbRatingsCsv(movies, shows) {
  const rows = [];
  const seen = new Set();

  for (const movie of movies) {
    if (!movie.imdbId || !movie.rating || seen.has(movie.imdbId)) continue;
    seen.add(movie.imdbId);
    rows.push([movie.imdbId, movie.rating, dateOnly(movie.watchedAt), movie.title, movie.year, 'movie']);
  }

  for (const show of shows) {
    if (!show.imdbId || !show.rating || seen.has(show.imdbId)) continue;
    seen.add(show.imdbId);
    rows.push([show.imdbId, show.rating, dateOnly(show.lastWatched), show.title, show.year, 'tvSeries']);
  }

  return csv(['Const', 'Your Rating', 'Date Rated', 'Title', 'Year', 'Title Type'], rows);
}

/** A plain watchlist file IMDb accepts for list creation. */
export function imdbWatchlistCsv(items) {
  return csv(
    ['Const', 'Title', 'Year', 'Title Type'],
    items.map(item => [item.imdbId, item.title, item.year, item.type])
  );
}

async function collectWatchlist() {
  const lists = await store.getLists();
  const watchlist = lists.find(list => list.isDefault);
  if (!watchlist) return [];

  const out = [];

  for (const item of watchlist.items) {
    if (item.mediaType === 'movie') {
      const cached = await store.getCached(item.tmdbId, 'movie');
      if (cached?.imdb_id) {
        out.push({
          imdbId: cached.imdb_id,
          title: cached.title || item.title,
          year: cached.release_date?.slice(0, 4) || '',
          type: 'movie',
        });
      }
    } else if (item.mediaType === 'tv') {
      const cached = await store.getCached(item.tmdbId, 'tv');
      if (cached?.external_ids?.imdb_id) {
        out.push({
          imdbId: cached.external_ids.imdb_id,
          title: cached.name || item.title,
          year: cached.first_air_date?.slice(0, 4) || '',
          type: 'tvSeries',
        });
      }
    }
  }

  return out;
}

/**
 * Regenerates every export file and writes them to data/exports.
 * Returns a summary the settings page can display.
 */
export async function refreshExportFiles() {
  const [movies, shows, watchlist] = await Promise.all([
    collectMovies(),
    collectShows(),
    collectWatchlist(),
  ]);

  const files = [
    { name: 'letterboxd-diary.csv', content: letterboxdCsv(movies) },
    { name: 'imdb-ratings.csv', content: imdbRatingsCsv(movies, shows) },
    { name: 'imdb-watchlist.csv', content: imdbWatchlistCsv(watchlist) },
  ];

  const response = await fetch('/api/exports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  });
  if (!response.ok) throw new Error(`Could not write the export files (${response.status})`);

  return {
    letterboxdRows: movies.length,
    imdbRatingRows: movies.filter(m => m.imdbId && m.rating).length
      + shows.filter(s => s.imdbId && s.rating).length,
    imdbWatchlistRows: watchlist.length,
  };
}

export async function listExportFiles() {
  try {
    const response = await fetch('/api/exports');
    if (!response.ok) return [];
    return (await response.json()).files || [];
  } catch {
    return [];
  }
}

export function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}
