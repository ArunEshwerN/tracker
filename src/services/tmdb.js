/* TMDB client.
   Every image goes through WHU's own /api/image proxy, which downloads once
   and then serves from data/tmdb-images forever — so we can afford the
   largest size TMDB publishes for each artwork type. */

const API_KEY = '94cab605dac73711cc33678f4995fb06';
const BASE = 'https://api.themoviedb.org/3';

/* TMDB only serves these exact widths per artwork type; asking for
   anything else 404s, which is why stills used to fall back to a
   placeholder. */
const SIZES = {
  poster: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
  backdrop: ['w300', 'w780', 'w1280', 'original'],
  still: ['w92', 'w185', 'w300', 'original'],
  logo: ['w45', 'w92', 'w154', 'w185', 'w300', 'w500', 'original'],
  profile: ['w45', 'w185', 'h632', 'original'],
};

function proxied(imagePath, size) {
  if (!imagePath) return null;

  const query = new URLSearchParams({ path: imagePath, size });
  return `/api/image?${query.toString()}`;
}

function pick(kind, requested, fallback) {
  return SIZES[kind].includes(requested) ? requested : fallback;
}

/**
 * Named intents rather than raw widths, so a page asks for "the hero
 * backdrop" and always gets the best artwork WHU can cache.
 */
export const IMG = {
  poster: (path, size) => proxied(path, pick('poster', size, 'w500')),
  posterThumb: path => proxied(path, 'w185'),
  posterCard: path => proxied(path, 'w500'),
  posterDetail: path => proxied(path, 'w780'),
  posterFull: path => proxied(path, 'original'),

  backdrop: (path, size) => proxied(path, pick('backdrop', size, 'original')),
  backdropCard: path => proxied(path, 'w780'),
  backdropWide: path => proxied(path, 'w1280'),
  backdropFull: path => proxied(path, 'original'),

  still: (path, size) => proxied(path, pick('still', size, 'original')),
  stillCard: path => proxied(path, 'w300'),

  logo: (path, size) => proxied(path, pick('logo', size, 'w500')),
  logoFull: path => proxied(path, 'original'),

  profile: (path, size) => proxied(path, pick('profile', size, 'w185')),
  profileDetail: path => proxied(path, 'h632'),
};

async function get(endpoint, params = {}, retries = 3) {
  const url = new URL(`${BASE}${endpoint}`);
  url.searchParams.set('api_key', API_KEY);

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    url.searchParams.set(key, value);
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const response = await fetch(url);

    if (response.status === 429) {
      await new Promise(resolve =>
        setTimeout(resolve, Math.min(2000 * (attempt + 1), 8000))
      );
      continue;
    }

    if (!response.ok) throw new Error(`TMDB ${response.status}: ${endpoint}`);
    return response.json();
  }

  throw new Error(`TMDB rate limit exceeded: ${endpoint}`);
}

export { get as tmdbGet };

/* ==================== SEARCH ==================== */

export const searchMulti = query =>
  query?.length >= 2
    ? get('/search/multi', { query, include_adult: 'false' })
        .then(data => (data.results || []).filter(item =>
          ['movie', 'tv', 'person'].includes(item.media_type)))
    : Promise.resolve([]);

export const searchMovies = query => get('/search/movie', { query }).then(d => d.results);
export const searchTV = query => get('/search/tv', { query }).then(d => d.results);
export const searchPeople = query => get('/search/person', { query }).then(d => d.results);
export const searchKeywords = query => get('/search/keyword', { query }).then(d => d.results);

/* ==================== TITLES ==================== */

const MOVIE_APPEND = [
  'credits', 'external_ids', 'images', 'videos',
  'watch/providers', 'recommendations', 'similar',
  'keywords', 'release_dates',
].join(',');

const TV_APPEND = [
  'credits', 'external_ids', 'images', 'videos',
  'watch/providers', 'recommendations', 'similar',
  'keywords', 'content_ratings',
].join(',');

export const getMovie = id => get(`/movie/${id}`, {
  append_to_response: MOVIE_APPEND,
  include_image_language: 'en,null',
});

export const getTV = id => get(`/tv/${id}`, {
  append_to_response: TV_APPEND,
  include_image_language: 'en,null',
});

export const getSeason = (tvId, seasonNumber) =>
  get(`/tv/${tvId}/season/${seasonNumber}`, {
    append_to_response: 'credits,aggregate_credits',
  });

export const getEpisode = (tvId, seasonNumber, episodeNumber) =>
  get(`/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}`, {
    append_to_response: 'credits,external_ids,images',
  });

export const getEpisodeExternalIds = (tvId, seasonNumber, episodeNumber) =>
  get(`/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}/external_ids`);

export const getPerson = id =>
  get(`/person/${id}`, { append_to_response: 'combined_credits,external_ids' });

export const findByImdb = imdbId =>
  get(`/find/${imdbId}`, { external_source: 'imdb_id' });

/* ==================== ARTWORK GALLERIES ==================== */

/**
 * Every poster / backdrop / logo TMDB holds for a title, in every language.
 * This powers the artwork picker, so no language filter is applied.
 */
export const getImages = (mediaType, id) =>
  get(`/${mediaType === 'tv' ? 'tv' : 'movie'}/${id}/images`);

export const getSeasonImages = (tvId, seasonNumber) =>
  get(`/tv/${tvId}/season/${seasonNumber}/images`);

export const getEpisodeImages = (tvId, seasonNumber, episodeNumber) =>
  get(`/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}/images`);

export const getPersonImages = id => get(`/person/${id}/images`);

/* ==================== DISCOVERY ==================== */

export const getTrending = (mediaType = 'all', window = 'week') =>
  get(`/trending/${mediaType}/${window}`).then(d => d.results);

export const getPopular = (mediaType = 'movie', page = 1) =>
  get(`/${mediaType}/popular`, { page }).then(d => d.results);

export const getTopRated = (mediaType = 'movie', page = 1) =>
  get(`/${mediaType}/top_rated`, { page }).then(d => d.results);

export const getNowPlaying = (page = 1) =>
  get('/movie/now_playing', { page }).then(d => d.results);

export const getUpcoming = (page = 1) =>
  get('/movie/upcoming', { page }).then(d => d.results);

export const getAiringToday = (page = 1) =>
  get('/tv/airing_today', { page }).then(d => d.results);

export const getOnTheAir = (page = 1) =>
  get('/tv/on_the_air', { page }).then(d => d.results);

/** The engine behind the advanced title search. */
export const discover = (mediaType, params = {}) =>
  get(`/discover/${mediaType === 'tv' ? 'tv' : 'movie'}`, {
    include_adult: 'false',
    ...params,
  });

/* Browsing responses are kept briefly in memory, so going back to Discover
   paints straight away and keeps its scroll position. */
const BROWSE_TTL = 10 * 60 * 1000;
const browseCache = new Map();

function browseKey(endpoint, params) {
  const entries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => a.localeCompare(b));
  return `${endpoint}?${new URLSearchParams(entries)}`;
}

/** The cached response, or null if it would need a request. */
export function peek(endpoint, params = {}) {
  const hit = browseCache.get(browseKey(endpoint, params));
  return hit?.data && Date.now() - hit.at < BROWSE_TTL ? hit.data : null;
}

export function browse(endpoint, params = {}) {
  const key = browseKey(endpoint, params);
  const hit = browseCache.get(key);
  if (hit && Date.now() - hit.at < BROWSE_TTL) return hit.promise;

  const entry = { at: Date.now(), data: null };
  entry.promise = get(endpoint, params).then(
    data => { entry.data = data; return data; },
    error => { browseCache.delete(key); throw error; }
  );
  browseCache.set(key, entry);

  if (browseCache.size > 120) browseCache.delete(browseCache.keys().next().value);
  return entry.promise;
}

export const getGenres = mediaType =>
  browse(`/genre/${mediaType === 'tv' ? 'tv' : 'movie'}/list`).then(d => d.genres || []);

/** Every service TMDB lists for the region, in that region's own order. */
export const getWatchProviders = (mediaType, region = 'US') => {
  const priority = provider => provider.display_priorities?.[region] ?? provider.display_priority ?? 999;

  return browse(`/watch/providers/${mediaType === 'tv' ? 'tv' : 'movie'}`, { watch_region: region })
    .then(d => [...(d.results || [])].sort((a, b) => priority(a) - priority(b)));
};

export const getProviderRegions = () =>
  browse('/watch/providers/regions').then(d => d.results || []);
