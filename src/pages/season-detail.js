import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntimeSmart, escapeHtml, plural, yearRangeLabel,
} from '../core/utils.js';
import { imdbUrl, traktSeasonUrl, tmdbUrl } from '../core/links.js';
import { renderRating, initRating, ratingCaption } from '../ui/rating.js';
import { showModal, hideModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { mergeCastMembers, renderCastSection } from '../ui/cast.js';
import { emptyState, ring, meter } from '../ui/card.js';
import { renderHero, initHero, score, extLinks } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { refreshRoute } from '../core/router.js';
import { renderEpisodes } from './show-detail.js';
import { openListPicker } from './movie-detail.js';

export async function render(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.sn, 10);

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

  const mediaKey = `${showId}_s${seasonNumber}`;
  const custom = await store.getCustomMedia(mediaKey, 'season');
  const seasonMeta = show.seasons?.find(item => item.season_number === seasonNumber);

  const backdrop = custom.background
    || (show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : '');
  const poster = custom.poster
    || (seasonMeta?.poster_path ? tmdb.IMG.posterDetail(seasonMeta.poster_path)
      : show.poster_path ? tmdb.IMG.posterDetail(show.poster_path) : '');

  const [rating, notes, allWatched] = await Promise.all([
    store.getRating(showId, 'tv', seasonNumber),
    store.getNotes(mediaKey, 'season'),
    store.getShowWatchedEpisodes(showId),
  ]);

  const episodes = season.episodes || [];
  const watched = allWatched.filter(entry => entry.seasonNumber === seasonNumber);
  const pct = episodes.length > 0
    ? Math.min(100, Math.round((watched.length / episodes.length) * 100))
    : 0;

  const totalMinutes = episodes.reduce((sum, episode) => sum + (episode.runtime || 45), 0);
  const seasonCast = mergeCastMembers(
    season.aggregate_credits?.cast || [],
    season.credits?.cast || []
  );

  const allSeasons = (show.seasons || []).filter(item => item.season_number > 0);
  const index = allSeasons.findIndex(item => item.season_number === seasonNumber);
  const previous = index > 0 ? allSeasons[index - 1] : null;
  const next = index >= 0 && index < allSeasons.length - 1 ? allSeasons[index + 1] : null;

  const imdbId = show.external_ids?.imdb_id;

  return `<div class="page">
    ${renderHero({
      backdrop,
      poster,
      crumbs: `<a href="#/show/${showId}">${escapeHtml(show.name)}</a>
               <i>${yearRangeLabel(show)}</i>`,
      title: `Season ${seasonNumber}`,
      titleSuffix: season.air_date ? season.air_date.slice(0, 4) : '',
      facts: [
        season.air_date ? formatDate(season.air_date) : '',
        plural(episodes.length, 'episode'),
        formatRuntimeSmart(totalMinutes),
      ],
      scores: [
        score('Your score', rating ? `${rating}` : '', 'mine'),
        score('TMDB', season.vote_average ? season.vote_average.toFixed(1) : '', 'tmdb'),
        score('Watched', `${watched.length}/${episodes.length}`),
      ].join(''),
      actions: `
        <button class="btn btn--primary btn--lg" id="mark-season">
          ${icon('checkCircle')} ${pct === 100 ? 'Season complete' : 'Mark season watched'}
        </button>
        <button class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-season">
          ${icon('starFill')} ${rating ? `${rating} · ${ratingCaption(rating)}` : 'Rate season'}
        </button>
        <button class="btn btn--lg" id="add-to-list">${icon('plus')} Add to list</button>`,
      progress: `<div class="hero__progress">
        ${ring(pct, 54, 5)}
        <div style="flex:1">${meter(pct, { tone: 'mint' })}</div>
      </div>`,
      overview: season.overview || show.overview || '',
    })}

    <div class="section" data-reveal>
      ${extLinks([
        { kind: 'imdb', label: 'IMDb', href: imdbId ? imdbUrl(imdbId, `episodes?season=${seasonNumber}`) : '' },
        { kind: 'trakt', label: 'Trakt', href: traktSeasonUrl(show, seasonNumber) },
        { kind: 'tmdb', label: 'TMDB', href: `${tmdbUrl('tv', showId)}/season/${seasonNumber}` },
      ])}
    </div>

    <div class="stepper" data-reveal>
      ${previous
        ? `<a class="stepper__btn stepper__btn--prev" href="#/show/${showId}/season/${previous.season_number}">
             ${icon('chevLeft')}<span class="stepper__lab"><b>Season ${previous.season_number}</b><span>PREVIOUS</span></span>
           </a>`
        : '<span class="stepper__btn is-off">Start of the series</span>'}
      <a class="section__link" href="#/show/${showId}">All seasons</a>
      ${next
        ? `<a class="stepper__btn stepper__btn--next" href="#/show/${showId}/season/${next.season_number}">
             <span class="stepper__lab" style="text-align:right"><b>Season ${next.season_number}</b><span>NEXT</span></span>${icon('chevRight')}
           </a>`
        : '<span class="stepper__btn is-off">Latest season</span>'}
    </div>

    <section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">Episodes<span class="section__count">${episodes.length}</span></h2>
      </div>
      <div class="season is-open"><div class="season__eps" id="season-episodes" style="border-top:none"></div></div>
    </section>

    ${renderCastSection('Season cast', seasonCast)}

    <div class="panel" data-reveal>
      <div class="panel__title">Your notes</div>
      <textarea class="textarea" id="season-notes">${escapeHtml(notes)}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:10px">${icon('check')} Save note</button>
    </div>
  </div>`;
}

export async function init(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.sn, 10);
  const mediaKey = `${showId}_s${seasonNumber}`;

  const show = await store.getCached(showId, 'tv');
  const custom = await store.getCustomMedia(mediaKey, 'season');
  const seasonMeta = show?.seasons?.find(item => item.season_number === seasonNumber);

  initHero(
    {
      kind: 'season',
      tmdbId: showId,
      showId,
      seasonNumber,
      mediaKey,
      storeType: 'season',
      title: `${show?.name || ''} Season ${seasonNumber}`,
    },
    {
      accentSource: custom.poster
        || (seasonMeta?.poster_path ? tmdb.IMG.poster(seasonMeta.poster_path, 'w185') : null)
        || (show?.poster_path ? tmdb.IMG.poster(show.poster_path, 'w185') : null),
      onArtworkChange: () => refreshRoute({ preserveScroll: true }),
    }
  );

  const container = document.getElementById('season-episodes');
  let episodes = [];

  try {
    const season = await tmdb.getSeason(showId, seasonNumber);
    episodes = season.episodes || [];
    if (container) await renderEpisodes(container, showId, seasonNumber, episodes, show);
  } catch {
    if (container) container.innerHTML = '<div class="loading" style="color:var(--danger)">Could not load episodes.</div>';
  }

  document.getElementById('mark-season')?.addEventListener('click', async () => {
    let added = 0;

    for (const episode of episodes) {
      const already = await store.getEpisodeWatched(showId, seasonNumber, episode.episode_number);
      if (already) continue;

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

      added++;
    }

    showToast(added ? `Logged ${plural(added, 'episode')}` : 'Season already complete', added ? 'success' : 'info');
    await refreshRoute({ preserveScroll: true });
  });

  document.getElementById('rate-season')?.addEventListener('click', async () => {
    const current = await store.getRating(showId, 'tv', seasonNumber);

    showModal(
      `Rate season ${seasonNumber}`,
      renderRating(current, { id: 'season-rating' }),
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-rating-save>Save</button>`
    );

    let selected = current;
    initRating('season-rating', value => { selected = value; });

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-rating-save]')?.addEventListener('click', async () => {
      await store.setRating(showId, 'tv', selected, seasonNumber);
      hideModal();
      showToast(selected ? `Rated ${selected}/10` : 'Rating cleared', 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('add-to-list')?.addEventListener('click', () =>
    openListPicker({
      tmdbId: showId,
      mediaType: 'season',
      title: `${show?.name || ''} Season ${seasonNumber}`,
      posterPath: show?.poster_path || '',
      seasonNumber,
      showTmdbId: showId,
    }));

  document.getElementById('save-notes')?.addEventListener('click', async () => {
    await store.setNotes(mediaKey, 'season', document.getElementById('season-notes').value);
    showToast('Note saved', 'success');
  });
}
