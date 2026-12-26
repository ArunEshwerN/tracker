import * as store from './store.js';
import * as api from '../services/tmdb.js';
import { yearRangeLabel } from './utils.js';

export function getFilterYear(dateStr) {
  return dateStr ? dateStr.slice(0, 4) : '';
}

export function getListItemMetaLabel(item) {
  const parts = [];
  if (item.displayYear) parts.push(item.displayYear);
  if (item.mediaType !== 'tv' && item.mediaType !== 'movie' && item.mediaType !== 'person') {
    parts.push(item.mediaType);
  }
  if (item.metaSuffix) parts.push(item.metaSuffix);
  if (item.plays > 0) parts.push(`×${item.plays}`);
  return parts.join(' · ');
}

export async function buildListItemDetail(item) {
  if (item.mediaType === 'person') {
    const cached = await store.getCached(item.tmdbId, 'person');
    const title = cached?.name || item.title || `#${item.tmdbId}`;
    const department = cached?.known_for_department || '';
    const searchTitles = [
      ...(cached?.combined_credits?.cast || []).map(entry => entry?.title || entry?.name || ''),
      ...(cached?.combined_credits?.crew || []).map(entry => entry?.title || entry?.name || ''),
    ].filter(Boolean);

    return {
      ...item,
      title,
      route: `/person/${item.tmdbId}`,
      poster: cached?.profile_path ? api.IMG.profile(cached.profile_path, 'w185') : (item.profilePath ? api.IMG.profile(item.profilePath, 'w185') : null),
      isLandscape: false,
      rating: null,
      plays: 0,
      noteText: item.notes ? item.notes.replace(/"/g, '&quot;').replace(/\n/g, ' ') : '',
      displayYear: '',
      filterYearNumber: null,
      filterGenres: [],
      metaSuffix: '',
      searchText: `${title} ${department} ${searchTitles.join(' ')}`.toLowerCase(),
    };
  }

  const isEpisode = item.mediaType === 'episode';
  const isSeason = item.mediaType === 'season';
  const showId = item.showTmdbId || item.tmdbId;
  const cacheId = (isEpisode || isSeason) ? showId : item.tmdbId;
  const cacheType = (isEpisode || isSeason) ? 'tv' : item.mediaType;
  const cached = await store.getCached(cacheId, cacheType);
  const seasonMeta = (isEpisode || isSeason) ? cached?.seasons?.find(season => season.season_number === item.seasonNumber) : null;

  let poster = null;
  let isLandscape = false;
  if (isEpisode) {
    isLandscape = true;
    if (cached?.backdrop_path) poster = api.IMG.backdrop(cached.backdrop_path);
    else if (cached?.poster_path) {
      poster = api.IMG.poster(cached.poster_path, 'w342');
      isLandscape = false;
    }
  } else if (isSeason) {
    poster = seasonMeta?.poster_path ? api.IMG.poster(seasonMeta.poster_path, 'w342') : (cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w342') : null);
  } else {
    poster = cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w342') : null;
  }
  if (!poster && item.posterPath) poster = api.IMG.poster(item.posterPath, 'w342');

  const title = isEpisode
    ? (item.title || `${cached?.name || 'Episode'} ${item.seasonNumber}x${String(item.episodeNumber || 0).padStart(2, '0')}`)
    : (isSeason ? (item.title || `Season ${item.seasonNumber}`) : (cached?.title || cached?.name || item.title || `#${item.tmdbId}`));
  const filterYear = getFilterYear(
    item.mediaType === 'movie'
      ? cached?.release_date
      : item.mediaType === 'tv'
        ? cached?.first_air_date
        : seasonMeta?.air_date || cached?.first_air_date
  );
  const displayYear = item.mediaType === 'tv'
    ? (yearRangeLabel(cached) || filterYear)
    : filterYear;
  const route = isEpisode
    ? `/episode/${showId}/${item.seasonNumber}/${item.episodeNumber}`
    : (isSeason ? `/show/${showId}/season/${item.seasonNumber}` : (item.mediaType === 'movie' ? `/movie/${item.tmdbId}` : `/show/${item.tmdbId}`));
  const rating = isEpisode
    ? await store.getRating(showId, 'tv', item.seasonNumber, item.episodeNumber)
    : (isSeason ? await store.getRating(showId, 'tv', item.seasonNumber) : await store.getRating(item.tmdbId, item.mediaType));
  const plays = item.mediaType === 'movie' ? await store.getPlayCount(item.tmdbId, 'movie') : 0;
  const noteText = item.notes ? item.notes.replace(/"/g, '&quot;').replace(/\n/g, ' ') : '';
  const genres = (cached?.genres || []).map(genre => genre.name).filter(Boolean);

  return {
    ...item,
    title,
    route,
    poster,
    isLandscape,
    rating,
    plays,
    noteText,
    displayYear,
    filterYearNumber: filterYear ? Number(filterYear) : null,
    filterGenres: genres,
    metaSuffix: '',
    searchText: `${title} ${cached?.title || ''} ${cached?.name || ''} ${genres.join(' ')}`.toLowerCase(),
  };
}
