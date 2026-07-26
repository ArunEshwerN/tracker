/* Outbound links to the rest of the film internet.

   Trakt note: the old `/search/<source>/<id>` route has been retired — it now
   404s for every id type. Shows kept working here only because their links
   were already built from Trakt's canonical slug route, while movies still
   went through /search and landed nowhere. Everything now uses the slug
   routes, with Trakt's own search as the last resort.

   Trakt slugs: movies are `title-year`, shows are `title` (the year is only
   appended on a collision). */

import { toSlug } from './utils.js';

const TRAKT = 'https://trakt.tv';

export function traktSearchUrl(query) {
  if (!query) return TRAKT;
  return `${TRAKT}/search?query=${encodeURIComponent(query)}`;
}

/** movie: { title, release_date } — or anything with a title and a year. */
export function traktMovieUrl(movie = {}) {
  const title = movie.title || movie.original_title || movie.name || '';
  const slug = toSlug(title);
  if (!slug) return traktSearchUrl(title);

  const year = (movie.release_date || '').slice(0, 4);
  return `${TRAKT}/movies/${slug}${year ? `-${year}` : ''}`;
}

export function traktShowSlug(show = {}) {
  return toSlug(show.name || show.original_name || '');
}

export function traktShowUrl(show = {}) {
  const slug = traktShowSlug(show);
  if (!slug) return traktSearchUrl(show.name || '');
  return `${TRAKT}/shows/${slug}`;
}

export function traktSeasonUrl(show, seasonNumber) {
  const slug = traktShowSlug(show);
  if (!slug) return traktSearchUrl(show?.name || '');
  return `${TRAKT}/shows/${slug}/seasons/${seasonNumber}`;
}

export function traktEpisodeUrl(show, seasonNumber, episodeNumber) {
  const slug = traktShowSlug(show);
  if (!slug) return traktSearchUrl(show?.name || '');
  return `${TRAKT}/shows/${slug}/seasons/${seasonNumber}/episodes/${episodeNumber}`;
}

export function imdbUrl(imdbId, suffix = '') {
  if (!imdbId) return '';
  return `https://www.imdb.com/title/${imdbId}/${suffix}`;
}

/** Letterboxd resolves TMDB and IMDb ids directly — movies only. */
export function letterboxdUrl({ tmdbId, imdbId } = {}) {
  if (tmdbId) return `https://letterboxd.com/tmdb/${tmdbId}/`;
  if (imdbId) return `https://letterboxd.com/imdb/${imdbId}/`;
  return '';
}

export function tmdbUrl(mediaType, id) {
  if (!id) return '';
  const segment = mediaType === 'tv' ? 'tv' : mediaType === 'person' ? 'person' : 'movie';
  return `https://www.themoviedb.org/${segment}/${id}`;
}

export function justWatchUrl(title, region = 'us') {
  if (!title) return '';
  return `https://www.justwatch.com/${region}/search?q=${encodeURIComponent(title)}`;
}

/**
 * Builds a deep link into IMDb's own Advanced Title Search from the same
 * filter object the Discover page uses, so a search can always be handed
 * over to IMDb with one click.
 */
export function imdbAdvancedSearchUrl(filters = {}) {
  const params = new URLSearchParams();

  params.set('title_type', filters.mediaType === 'tv' ? 'tv_series' : 'feature');

  if (filters.yearFrom || filters.yearTo) {
    const from = filters.yearFrom ? `${filters.yearFrom}-01-01` : '';
    const to = filters.yearTo ? `${filters.yearTo}-12-31` : '';
    params.set('release_date', `${from},${to}`);
  }

  if (filters.ratingFrom || filters.ratingTo) {
    params.set('user_rating', `${filters.ratingFrom || ''},${filters.ratingTo || ''}`);
  }

  if (filters.minVotes) params.set('num_votes', `${filters.minVotes},`);

  if (filters.runtimeFrom || filters.runtimeTo) {
    params.set('runtime', `${filters.runtimeFrom || ''},${filters.runtimeTo || ''}`);
  }

  if (filters.genreNames?.length) {
    params.set('genres', filters.genreNames.map(name => toSlug(name)).join(','));
  }

  if (filters.query) params.set('title', filters.query);
  if (filters.language) params.set('primary_language', filters.language);
  if (filters.country) params.set('country_of_origin', filters.country.toLowerCase());

  const sortMap = {
    'popularity.desc': 'moviemeter,asc',
    'vote_average.desc': 'user_rating,desc',
    'vote_count.desc': 'num_votes,desc',
    'primary_release_date.desc': 'release_date,desc',
    'primary_release_date.asc': 'release_date,asc',
    'revenue.desc': 'boxoffice_gross_us,desc',
  };
  params.set('sort', sortMap[filters.sortBy] || 'moviemeter,asc');

  return `https://www.imdb.com/search/title/?${params.toString()}`;
}
