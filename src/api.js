const API_KEY = '94cab605dac73711cc33678f4995fb06';
const BASE = 'https://api.themoviedb.org/3';

function localTmdbImage(imagePath, size) {
  if (!imagePath) return null;

  const query = new URLSearchParams({
    path: imagePath,
    size,
  });

  return `/api/image?${query.toString()}`;
}

export const IMG = {
  // Use one canonical poster size so thumbnails and detail pages share a
  // single on-disk image rather than downloading w92, w185 and w342 copies.
  poster: imagePath => localTmdbImage(imagePath, 'w342'),

  backdrop: imagePath => localTmdbImage(imagePath, 'w1280'),

  still: imagePath => localTmdbImage(imagePath, 'w780'),

  // Detailed person pages request h632; cast/search cards use w185.
  profile: (imagePath, size = 'w185') =>
    localTmdbImage(imagePath, size === 'h632' ? 'h632' : 'w185'),
};


async function get(endpoint, params = {}, retries = 3) {
  const url = new URL(`${BASE}${endpoint}`);
  url.searchParams.set('api_key', API_KEY);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url);
    if (res.status === 429) {
      const wait = Math.min(2000 * (attempt + 1), 8000);
      await new Promise(r => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB ${res.status}: ${endpoint}`);
    return res.json();
  }
  throw new Error(`TMDB rate limit exceeded: ${endpoint}`);
}

export const searchMulti = (q) => q?.length >= 2 ? get('/search/multi', { query: q, include_adult: 'false' }).then(d => d.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv' || r.media_type === 'person')) : Promise.resolve([]);
export const searchMovies = (q) => get('/search/movie', { query: q }).then(d => d.results);
export const searchTV = (q) => get('/search/tv', { query: q }).then(d => d.results);
export const getMovie = (id) => get(`/movie/${id}`, { append_to_response: 'credits,external_ids' });
export const getTV = (id) => get(`/tv/${id}`, { append_to_response: 'credits,external_ids' });
export const getSeason = (tvId, sn) => get(`/tv/${tvId}/season/${sn}`, { append_to_response: 'credits,aggregate_credits' });
export const getEpisode = (tvId, sn, en) => get(`/tv/${tvId}/season/${sn}/episode/${en}`, { append_to_response: 'credits,external_ids' });
export const getPerson = (id) => get(`/person/${id}`, { append_to_response: 'combined_credits,external_ids' });
export const getEpisodeExternalIds = (tvId, sn, en) => get(`/tv/${tvId}/season/${sn}/episode/${en}/external_ids`);
export const findByImdb = (imdbId) => get(`/find/${imdbId}`, { external_source: 'imdb_id' });
export const getTrending = (type = 'all', window = 'week') => get(`/trending/${type}/${window}`).then(d => d.results);
