import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, getYear, escapeHtml,
} from '../core/utils.js';
import { languageName } from '../core/catalog.js';
import { imdbUrl, letterboxdUrl, traktMovieUrl, tmdbUrl, justWatchUrl } from '../core/links.js';
import { renderCastSection } from '../ui/cast.js';
import { emptyState } from '../ui/card.js';
import { renderHero, initHero, bestLogo } from '../ui/hero.js';
import { providerStrip } from '../ui/providers.js';
import { icon } from '../ui/icons.js';
import {
  refresh, openLog, openRate, openNote, toggleWatchlist, openMediaMenu,
} from '../ui/actions/media.js';
import {
  moreButton, artworkEntries, activitySection, bindRemoveWatch,
  aboutSection, genreLinks, castAndCrew, moreLikeThis,
} from '../ui/layout/detail.js';

const CREW = ['Director', 'Screenplay', 'Writer', 'Story', 'Director of Photography', 'Original Music Composer'];

async function loadMovie(id) {
  let movie = await store.getCached(id, 'movie');

  // Older cache entries predate images/providers, so refetch when thin.
  if (!movie || !movie.imdb_id || !movie.images) {
    try {
      movie = await tmdb.getMovie(id);
      await store.setCache(id, 'movie', movie);
    } catch {
      if (!movie) return null;
    }
  }

  return movie;
}

const descriptor = (id, movie) => ({
  tmdbId: id,
  mediaType: 'movie',
  title: movie?.title || '',
  posterPath: movie?.poster_path || '',
});

export async function render(params) {
  const id = parseInt(params.id, 10);
  const movie = await loadMovie(id);

  if (!movie) {
    return `<div class="page">${emptyState({
      title: 'Movie not found',
      text: 'TMDB has nothing at this id, and nothing is cached locally.',
      iconName: 'film',
      action: '<a class="btn btn--primary" href="#/">Back home</a>',
    })}</div>`;
  }

  const [custom, history, rating, notes, lists] = await Promise.all([
    store.getCustomMedia(id, 'movie'),
    store.getHistory(),
    store.getRating(id, 'movie'),
    store.getNotes(id, 'movie'),
    store.getLists(),
  ]);

  const logo = bestLogo(movie.images);
  const poster = custom.poster
    || (movie.poster_path ? tmdb.IMG.posterDetail(movie.poster_path) : '');

  const watches = history.filter(entry => entry.tmdbId == id && entry.mediaType === 'movie');
  const holds = list => list.items.some(item => item.tmdbId == id && item.mediaType === 'movie');
  const onWatchlist = lists.some(list => list.isDefault && holds(list));
  const inLists = lists.filter(list => !list.isDefault && holds(list));

  const crew = movie.credits?.crew || [];
  const names = (...jobs) => [...new Set(crew.filter(person => jobs.includes(person.job)).map(person => person.name))]
    .slice(0, 3).join(', ');

  const year = movie.release_date ? getYear(movie.release_date) : '';
  const runtime = movie.runtime ? formatRuntime(movie.runtime) : '';

  const hero = renderHero({
    backdrop: custom.background
      || (movie.backdrop_path ? tmdb.IMG.backdropFull(movie.backdrop_path) : ''),
    logo: logo ? tmdb.IMG.logo(logo.file_path, 'w500') : '',
    title: movie.title,
    showPoster: false,
    editable: false,
    facts: [
      year,
      escapeHtml(movie.genres?.[0]?.name || ''),
      runtime,
      escapeHtml(languageName(movie.original_language)),
    ],
    actions: `
      <button type="button" class="btn btn--primary btn--lg" id="log-watch">
        ${icon('check')} ${watches.length ? 'Log Again' : 'Log Watch'}
      </button>
      <button type="button" class="btn btn--lg ${onWatchlist ? 'is-on' : ''}" id="watchlist-btn" aria-pressed="${onWatchlist}">
        ${icon(onWatchlist ? 'bookmark' : 'plus')} Watchlist
      </button>
      <button type="button" class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-btn">
        ${icon(rating ? 'starFill' : 'star')} ${rating ? `${rating} / 10` : 'Rate'}
      </button>
      ${moreButton()}`,
    overview: movie.overview,
  });

  return `<div class="page">
    ${hero}

    ${activitySection({ watches, rating, notes, lists: inLists })}

    ${await providerStrip(movie, movie.title)}

    ${renderCastSection('Cast & Crew', castAndCrew(movie.credits?.cast, crew, CREW))}

    ${moreLikeThis(movie, 'movie')}

    ${aboutSection({
      poster,
      title: movie.title,
      rows: [
        ['Released', formatDate(movie.release_date)],
        ['Runtime', runtime],
        ['Genres', genreLinks(movie.genres, 'movie'), true],
        ['Director', names('Director')],
        ['Writers', names('Screenplay', 'Writer', 'Story')],
        ['Cinematography', names('Director of Photography')],
        ['Music', names('Original Music Composer')],
        ['Studio', (movie.production_companies || []).slice(0, 2).map(c => c.name).join(', ')],
        ['Language', languageName(movie.original_language)],
        ['Status', movie.status],
        ['Budget', movie.budget ? `$${movie.budget.toLocaleString()}` : ''],
        ['Revenue', movie.revenue ? `$${movie.revenue.toLocaleString()}` : ''],
        ['TMDB rating', movie.vote_average
          ? `${movie.vote_average.toFixed(1)} from ${(movie.vote_count || 0).toLocaleString()} votes` : ''],
      ],
    })}
  </div>`;
}

export async function init(params) {
  const id = parseInt(params.id, 10);
  const movie = await store.getCached(id, 'movie');
  const custom = await store.getCustomMedia(id, 'movie');
  const item = descriptor(id, movie);
  const target = { kind: 'movie', tmdbId: id, mediaKey: id, storeType: 'movie', title: item.title };

  initHero(target, {
    accentSource: custom.poster
      || (movie?.poster_path ? tmdb.IMG.poster(movie.poster_path, 'w185') : null),
  });

  bindRemoveWatch();

  document.getElementById('log-watch')?.addEventListener('click', () => openLog(item));
  document.getElementById('rate-btn')?.addEventListener('click', () => openRate(item));
  document.getElementById('watchlist-btn')?.addEventListener('click', () => toggleWatchlist(item));
  document.getElementById('note-btn')?.addEventListener('click', () =>
    openNote(id, 'movie', item.title, { onSaved: refresh }));

  document.getElementById('more-btn')?.addEventListener('click', event => openMediaMenu(event.currentTarget, {
    item,
    log: false,
    rate: false,
    watchlist: false,
    artwork: artworkEntries(target),
    links: [
      { label: 'IMDb', href: imdbUrl(movie?.imdb_id) },
      { label: 'Trakt', href: movie ? traktMovieUrl(movie) : '' },
      { label: 'Letterboxd', href: letterboxdUrl({ tmdbId: id, imdbId: movie?.imdb_id }) },
      { label: 'TMDB', href: tmdbUrl('movie', id) },
      { label: 'JustWatch', href: justWatchUrl(item.title) },
    ],
  }));
}
