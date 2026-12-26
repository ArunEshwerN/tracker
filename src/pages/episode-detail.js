import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, escapeHtml, episodeCode, plural,
} from '../core/utils.js';
import { imdbUrl, traktEpisodeUrl, tmdbUrl } from '../core/links.js';
import { summarizeProgress, hasAired } from '../core/progress.js';
import { mergeCastMembers, renderCastSection } from '../ui/cast.js';
import { emptyState, meter } from '../ui/card.js';
import { renderHero, initHero } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import {
  recordWatch, openLog, openRate, openNote, openMediaMenu,
} from '../ui/actions/media.js';
import {
  moreButton, artworkEntries, activitySection, bindRemoveWatch, castAndCrew,
} from '../ui/layout/detail.js';

/** History-shaped descriptor built during render and reused by the actions. */
let current = null;

export async function render(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.season, 10);
  const episodeNumber = parseInt(params.episode, 10);
  current = null;

  let show = await store.getCached(showId, 'tv');

  if (!show) {
    try {
      show = await tmdb.getTV(showId);
      await store.setCache(showId, 'tv', show);
    } catch {
      return `<div class="page">${emptyState({ title: 'Show not found', iconName: 'tv' })}</div>`;
    }
  }

  let season;
  try {
    season = await tmdb.getSeason(showId, seasonNumber);
  } catch {
    return `<div class="page">${emptyState({ title: 'Season not found', iconName: 'tv' })}</div>`;
  }

  let episode;
  try {
    episode = await tmdb.getEpisode(showId, seasonNumber, episodeNumber);
  } catch {
    episode = season.episodes?.find(item => item.episode_number === episodeNumber);
  }

  if (!episode) {
    return `<div class="page">${emptyState({ title: 'Episode not found', iconName: 'tv' })}</div>`;
  }

  let externalIds = episode.external_ids || {};
  if (!externalIds.imdb_id) {
    try {
      externalIds = await tmdb.getEpisodeExternalIds(showId, seasonNumber, episodeNumber);
    } catch { /* the menu simply omits the IMDb link */ }
  }

  current = {
    mediaType: 'episode',
    tmdbId: episode.id || 0,
    showTmdbId: showId,
    showTitle: show.name || '',
    seasonNumber,
    episodeNumber,
    title: episode.name || '',
    posterPath: show.poster_path || '',
    stillPath: episode.still_path || '',
    imdbId: externalIds.imdb_id || '',
  };

  const mediaKey = `${showId}_s${seasonNumber}e${episodeNumber}`;
  const [custom, rating, notes, showWatches, history] = await Promise.all([
    store.getCustomMedia(mediaKey, 'episode'),
    store.getRating(showId, 'tv', seasonNumber, episodeNumber),
    store.getNotes(mediaKey, 'episode'),
    store.getShowWatchedEpisodes(showId),
    store.getHistory(),
  ]);

  const watches = history.filter(entry => entry.showTmdbId == showId
    && entry.seasonNumber === seasonNumber && entry.episodeNumber === episodeNumber);
  const summary = summarizeProgress(show, showWatches);
  const unaired = Boolean(episode.air_date) && !hasAired(episode.air_date) && !watches.length;
  const code = episodeCode(seasonNumber, episodeNumber);

  /* ---- neighbours ---- */
  const episodes = season.episodes || [];
  const link = (sn, en, label) => ({ href: `#/episode/${showId}/${sn}/${en}`, label });
  const seasonByNumber = number => show.seasons?.find(item => item.season_number === number);

  let previous = null;
  if (episodes.some(item => item.episode_number === episodeNumber - 1)) {
    previous = link(seasonNumber, episodeNumber - 1, episodeCode(seasonNumber, episodeNumber - 1));
  } else if (seasonNumber > 1 && seasonByNumber(seasonNumber - 1)?.episode_count) {
    const last = seasonByNumber(seasonNumber - 1).episode_count;
    previous = link(seasonNumber - 1, last, episodeCode(seasonNumber - 1, last));
  }

  let next = null;
  if (episodes.some(item => item.episode_number === episodeNumber + 1)) {
    next = link(seasonNumber, episodeNumber + 1, episodeCode(seasonNumber, episodeNumber + 1));
  } else if (seasonByNumber(seasonNumber + 1)?.episode_count) {
    next = link(seasonNumber + 1, 1, episodeCode(seasonNumber + 1, 1));
  }

  const crew = episode.crew || [];
  const director = crew.find(person => person.job === 'Director');

  const primary = unaired
    ? `<button type="button" class="btn btn--primary btn--lg" disabled>Airs ${formatDate(episode.air_date)}</button>`
    : `<button type="button" class="btn btn--primary btn--lg" id="log-watch">
        ${icon('check')} ${watches.length ? 'Log Again' : 'Mark Watched'}
      </button>`;

  const backdrop = custom.background
    || (episode.still_path ? tmdb.IMG.still(episode.still_path, 'original')
      : show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : '');

  return `<div class="page">
    ${renderHero({
      backdrop,
      showPoster: false,
      editable: false,
      crumbs: `<a href="#/show/${showId}">${escapeHtml(show.name)}</a>
               <i>›</i>
               <a href="#/show/${showId}/season/${seasonNumber}">Season ${seasonNumber}</a>`,
      title: episode.name || `Episode ${episodeNumber}`,
      facts: [
        code,
        episode.air_date ? formatDate(episode.air_date) : '',
        episode.runtime ? formatRuntime(episode.runtime) : '',
        director ? `Directed by <b>${escapeHtml(director.name)}</b>` : '',
      ],
      actions: `
        ${primary}
        <button type="button" class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-btn">
          ${icon(rating ? 'starFill' : 'star')} ${rating ? `${rating} / 10` : 'Rate'}
        </button>
        ${moreButton()}`,
      overview: episode.overview || '',
    })}

    <nav class="season-nav" aria-label="Episodes">
      ${previous
        ? `<a class="btn btn--sm btn--ghost" href="${previous.href}">${icon('chevLeft')} ${previous.label}</a>`
        : '<span></span>'}
      ${next
        ? `<a class="btn btn--sm btn--ghost" href="${next.href}">${next.label} ${icon('chevRight')}</a>`
        : '<span></span>'}
    </nav>

    ${activitySection({ watches, rating, notes })}

    ${renderCastSection('Cast & Guest Stars', castAndCrew(
      mergeCastMembers(episode.credits?.cast || [], episode.guest_stars || []),
      crew,
      ['Director', 'Writer', 'Teleplay']
    ))}

    ${summary.total ? `<section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">Series Progress</h2>
        <a class="section__link" href="#/show/${showId}">View show ${icon('arrowRight')}</a>
      </div>
      <p class="activity__summary">${summary.watched} of ${plural(summary.aired, 'aired episode')} watched</p>
      <div class="progress-line">${meter(summary.percent)}</div>
    </section>` : ''}
  </div>`;
}

export async function init(params) {
  if (!current) return;

  const item = { ...current };
  const showId = parseInt(params.showId, 10);
  const { seasonNumber, episodeNumber, showTitle, title } = item;
  const code = episodeCode(seasonNumber, episodeNumber);
  const mediaKey = `${showId}_s${seasonNumber}e${episodeNumber}`;

  const show = await store.getCached(showId, 'tv');
  const custom = await store.getCustomMedia(mediaKey, 'episode');
  const target = {
    kind: 'episode', tmdbId: showId, showId, seasonNumber, episodeNumber,
    mediaKey, storeType: 'episode', title,
  };

  initHero(target, {
    accentSource: custom.background
      || (item.stillPath ? tmdb.IMG.still(item.stillPath, 'w185') : null)
      || (item.posterPath ? tmdb.IMG.poster(item.posterPath, 'w185') : null),
  });

  bindRemoveWatch();

  document.getElementById('log-watch')?.addEventListener('click', async event => {
    if (await store.getEpisodeWatched(showId, seasonNumber, episodeNumber)) {
      openLog(item, { heading: `Log ${code}` });
      return;
    }
    event.target.closest('button').disabled = true;
    await recordWatch(item);
  });

  document.getElementById('rate-btn')?.addEventListener('click', () => openRate(item, { heading: `Rate ${code}` }));
  document.getElementById('note-btn')?.addEventListener('click', () => openNote(mediaKey, 'episode', code));

  const listItem = {
    tmdbId: showId,
    mediaType: 'episode',
    title: `${showTitle} ${code} ${title}`.trim(),
    posterPath: item.posterPath,
    seasonNumber,
    episodeNumber,
    showTmdbId: showId,
  };

  document.getElementById('more-btn')?.addEventListener('click', event => openMediaMenu(event.currentTarget, {
    item: listItem,
    log: false,
    rate: false,
    watchlist: false,
    extra: document.getElementById('log-watch')
      ? [{ label: 'Log at another time', icon: 'check', run: () => openLog(item, { heading: `Log ${code}` }) }]
      : [],
    artwork: artworkEntries(target, ['background']),
    links: [
      { label: 'IMDb', href: imdbUrl(item.imdbId) },
      { label: 'Trakt', href: show ? traktEpisodeUrl(show, seasonNumber, episodeNumber) : '' },
      { label: 'TMDB', href: `${tmdbUrl('tv', showId)}/season/${seasonNumber}/episode/${episodeNumber}` },
    ],
  }));
}
