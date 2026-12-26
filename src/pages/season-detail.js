import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntimeSmart, escapeHtml, plural,
} from '../core/utils.js';
import { imdbUrl, traktSeasonUrl, tmdbUrl } from '../core/links.js';
import { hasAired } from '../core/progress.js';
import { confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { mergeCastMembers, renderCastSection } from '../ui/cast.js';
import { emptyState, meter } from '../ui/card.js';
import { initHero } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { refresh, openRate, openNote, openMediaMenu } from '../ui/actions/media.js';
import { moreButton, artworkEntries, notePreview } from '../ui/layout/detail.js';
import { renderEpisodes } from './show-detail.js';

async function loadShow(showId) {
  let show = await store.getCached(showId, 'tv');
  if (show) return show;

  try {
    show = await tmdb.getTV(showId);
    await store.setCache(showId, 'tv', show);
    return show;
  } catch {
    return null;
  }
}

const descriptor = (showId, show, seasonNumber) => ({
  tmdbId: showId,
  mediaType: 'season',
  title: `${show?.name || ''} Season ${seasonNumber}`,
  posterPath: show?.poster_path || '',
  seasonNumber,
  showTmdbId: showId,
});

export async function render(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.sn, 10);
  const show = await loadShow(showId);

  if (!show) {
    return `<div class="page">${emptyState({ title: 'Show not found', iconName: 'tv' })}</div>`;
  }

  let season;
  try {
    season = await tmdb.getSeason(showId, seasonNumber);
  } catch {
    return `<div class="page">${emptyState({ title: 'Season not found', iconName: 'tv' })}</div>`;
  }

  const mediaKey = `${showId}_s${seasonNumber}`;
  const [custom, rating, notes, allWatched] = await Promise.all([
    store.getCustomMedia(mediaKey, 'season'),
    store.getRating(showId, 'tv', seasonNumber),
    store.getNotes(mediaKey, 'season'),
    store.getShowWatchedEpisodes(showId),
  ]);

  const seasonMeta = show.seasons?.find(item => item.season_number === seasonNumber);
  const posterPath = seasonMeta?.poster_path || show.poster_path;
  const poster = custom.poster || (posterPath ? tmdb.IMG.posterDetail(posterPath) : '');

  const episodes = season.episodes || [];
  const seen = new Set(allWatched
    .filter(entry => entry.seasonNumber === seasonNumber)
    .map(entry => entry.episodeNumber));
  const watchedCount = episodes.filter(episode => seen.has(episode.episode_number)).length;
  const remaining = episodes.filter(episode => !seen.has(episode.episode_number) && hasAired(episode.air_date)).length;
  const percent = episodes.length ? (watchedCount / episodes.length) * 100 : 0;

  const minutes = episodes.reduce((sum, episode) => sum + (episode.runtime || 45), 0);
  const estimated = episodes.some(episode => !episode.runtime);

  const allSeasons = (show.seasons || []).filter(item => item.season_number > 0);
  const index = allSeasons.findIndex(item => item.season_number === seasonNumber);
  const previous = index > 0 ? allSeasons[index - 1] : null;
  const next = index >= 0 && index < allSeasons.length - 1 ? allSeasons[index + 1] : null;

  const step = (item, direction) => (item
    ? `<a class="btn btn--sm btn--ghost" href="#/show/${showId}/season/${item.season_number}">
        ${direction === 'prev' ? icon('chevLeft') : ''}Season ${item.season_number}${direction === 'next' ? icon('chevRight') : ''}
      </a>`
    : '<span></span>');

  return `<div class="page">
    <header class="compact-head">
      ${poster ? `<img class="compact-head__art" src="${poster}" alt="Season ${seasonNumber} poster">` : ''}
      <div class="compact-head__body">
        <nav class="crumbs" aria-label="Breadcrumb">
          <a href="#/show/${showId}">${escapeHtml(show.name)}</a>
        </nav>
        <h1 class="compact-head__title">Season ${seasonNumber}</h1>
        <div class="compact-head__meta">${[
          season.air_date ? formatDate(season.air_date) : '',
          plural(episodes.length, 'episode'),
          minutes ? `${estimated ? 'about ' : ''}${formatRuntimeSmart(minutes)}` : '',
        ].filter(Boolean).join(' · ')}</div>
        <div class="compact-head__progress">
          ${meter(percent)}
          <span>${watchedCount} of ${episodes.length} watched</span>
        </div>
        <div class="compact-head__actions">
          <button type="button" class="btn btn--primary" id="mark-season" ${remaining ? '' : 'disabled'}>
            ${icon('check')} ${remaining ? 'Mark Remaining Watched' : 'All Caught Up'}
          </button>
          <button type="button" class="btn ${rating ? 'is-on' : ''}" id="rate-season">
            ${icon(rating ? 'starFill' : 'star')} ${rating ? `${rating} / 10` : 'Rate'}
          </button>
          ${moreButton()}
        </div>
      </div>
    </header>

    ${season.overview ? `<p class="compact-head__overview">${escapeHtml(season.overview)}</p>` : ''}

    <section class="section" data-reveal>
      <div class="section__head"><h2 class="section__title">Episodes</h2></div>
      <div class="season is-open"><div class="season__eps" id="season-episodes"></div></div>
      <div class="season-nav">${step(previous, 'prev')}${step(next, 'next')}</div>
    </section>

    ${renderCastSection('Season Cast', mergeCastMembers(
      season.aggregate_credits?.cast || [],
      season.credits?.cast || []
    ))}

    <section class="section" data-reveal>
      <div class="section__head"><h2 class="section__title">Your Notes</h2></div>
      ${notePreview(notes)}
    </section>
  </div>`;
}

export async function init(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.sn, 10);
  const mediaKey = `${showId}_s${seasonNumber}`;

  const show = await store.getCached(showId, 'tv');
  const custom = await store.getCustomMedia(mediaKey, 'season');
  const seasonMeta = show?.seasons?.find(item => item.season_number === seasonNumber);
  const item = descriptor(showId, show, seasonNumber);
  const target = {
    kind: 'season', tmdbId: showId, showId, seasonNumber, mediaKey, storeType: 'season', title: item.title,
  };

  const posterPath = seasonMeta?.poster_path || show?.poster_path;
  initHero(target, {
    accentSource: custom.poster || (posterPath ? tmdb.IMG.poster(posterPath, 'w185') : null),
  });

  document.getElementById('rate-season')?.addEventListener('click', () =>
    openRate(item, { heading: `Rate Season ${seasonNumber}` }));
  document.getElementById('note-btn')?.addEventListener('click', () =>
    openNote(mediaKey, 'season', item.title));

  const imdbId = show?.external_ids?.imdb_id;
  document.getElementById('more-btn')?.addEventListener('click', event => openMediaMenu(event.currentTarget, {
    item,
    log: false,
    rate: false,
    watchlist: false,
    artwork: artworkEntries(target, ['poster']),
    links: [
      { label: 'IMDb', href: imdbId ? imdbUrl(imdbId, `episodes?season=${seasonNumber}`) : '' },
      { label: 'Trakt', href: show ? traktSeasonUrl(show, seasonNumber) : '' },
      { label: 'TMDB', href: `${tmdbUrl('tv', showId)}/season/${seasonNumber}` },
    ],
  }));

  const container = document.getElementById('season-episodes');
  if (!container) return;

  let episodes = [];
  try {
    episodes = (await tmdb.getSeason(showId, seasonNumber)).episodes || [];
    await renderEpisodes(container, showId, seasonNumber, episodes, show);
  } catch {
    container.innerHTML = '<div class="loading" style="color:var(--danger)">Could not load episodes.</div>';
  }

  document.getElementById('mark-season')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    const pending = [];

    for (const episode of episodes) {
      if (!hasAired(episode.air_date)) continue;
      if (!await store.getEpisodeWatched(showId, seasonNumber, episode.episode_number)) pending.push(episode);
    }
    if (!pending.length) return;

    const ok = await confirmModal({
      title: `Mark ${plural(pending.length, 'episode')} as watched?`,
      message: 'They will be logged with the current date and time. Unaired episodes are skipped.',
      confirmLabel: 'Mark Watched',
    });
    if (!ok) return;

    button.disabled = true;
    for (const episode of pending) {
      await store.addWatch({
        tmdbId: episode.id || 0,
        mediaType: 'episode',
        showTmdbId: showId,
        showTitle: show?.name || '',
        seasonNumber,
        episodeNumber: episode.episode_number,
        title: episode.name || '',
        posterPath: show?.poster_path || '',
        stillPath: episode.still_path || '',
      });
    }

    showToast(`Logged ${plural(pending.length, 'episode')}`, 'success');
    await refresh();
  });
}
