import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatTime, escapeHtml, relativeDay,
  yearRangeLabel, episodeCode,
} from '../core/utils.js';
import { imdbUrl, traktEpisodeUrl, tmdbUrl } from '../core/links.js';
import { renderRating, initRating, ratingCaption } from '../ui/rating.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { mergeCastMembers, renderCastSection } from '../ui/cast.js';
import { emptyState } from '../ui/card.js';
import { renderHero, initHero, score, extLinks } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { refreshRoute } from '../core/router.js';
import { openLogModal, openListPicker } from './movie-detail.js';

export async function render(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.season, 10);
  const episodeNumber = parseInt(params.episode, 10);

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
    } catch { /* the show-level link is a fine fallback */ }
  }

  const mediaKey = `${showId}_s${seasonNumber}e${episodeNumber}`;
  const custom = await store.getCustomMedia(mediaKey, 'episode');

  const backdrop = custom.background
    || (episode.still_path ? tmdb.IMG.still(episode.still_path, 'original')
      : show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : '');

  const seasonMeta = show.seasons?.find(item => item.season_number === seasonNumber);
  const poster = custom.poster
    || (season.poster_path ? tmdb.IMG.posterDetail(season.poster_path)
      : seasonMeta?.poster_path ? tmdb.IMG.posterDetail(seasonMeta.poster_path)
      : show.poster_path ? tmdb.IMG.posterDetail(show.poster_path) : '');

  const [rating, notes, history] = await Promise.all([
    store.getRating(showId, 'tv', seasonNumber, episodeNumber),
    store.getNotes(mediaKey, 'episode'),
    store.getHistory(),
  ]);

  const watches = history.filter(entry =>
    entry.showTmdbId == showId
    && entry.seasonNumber === seasonNumber
    && entry.episodeNumber === episodeNumber);

  /* ---- position within the series ---- */
  const allWatched = await store.getShowWatchedEpisodes(showId);
  const totalEpisodes = show.number_of_episodes || 0;
  const orderedSeasons = (show.seasons || []).filter(item => item.season_number > 0);

  let consecutive = 0;
  outer: for (const seasonItem of orderedSeasons) {
    for (let number = 1; number <= (seasonItem.episode_count || 0); number++) {
      const seen = allWatched.some(entry =>
        entry.seasonNumber === seasonItem.season_number && entry.episodeNumber === number);

      if (!seen) break outer;
      consecutive++;
    }
  }

  let position = 0;
  for (const seasonItem of orderedSeasons) {
    if (seasonItem.season_number < seasonNumber) position += seasonItem.episode_count || 0;
    else if (seasonItem.season_number === seasonNumber) { position += episodeNumber; break; }
  }

  const seriesPct = totalEpisodes > 0 ? Math.round((consecutive / totalEpisodes) * 100) : 0;
  const currentPct = totalEpisodes > 0 ? Math.round((position / totalEpisodes) * 100) : 0;

  /* ---- neighbours ---- */
  const episodes = season.episodes || [];
  const previousEpisode = episodes.find(item => item.episode_number === episodeNumber - 1);
  const nextEpisode = episodes.find(item => item.episode_number === episodeNumber + 1);

  let previousLink = '';
  let previousLabel = '';
  let nextLink = '';
  let nextLabel = '';

  if (previousEpisode) {
    previousLink = `#/episode/${showId}/${seasonNumber}/${episodeNumber - 1}`;
    previousLabel = previousEpisode.name || episodeCode(seasonNumber, episodeNumber - 1);
  } else if (seasonNumber > 1) {
    const previousSeason = show.seasons?.find(item => item.season_number === seasonNumber - 1);
    if (previousSeason?.episode_count) {
      previousLink = `#/episode/${showId}/${seasonNumber - 1}/${previousSeason.episode_count}`;
      previousLabel = `Season ${seasonNumber - 1} finale`;
    }
  }

  if (nextEpisode) {
    nextLink = `#/episode/${showId}/${seasonNumber}/${episodeNumber + 1}`;
    nextLabel = nextEpisode.name || episodeCode(seasonNumber, episodeNumber + 1);
  } else {
    const nextSeason = show.seasons?.find(item =>
      item.season_number === seasonNumber + 1 && item.episode_count > 0);

    if (nextSeason) {
      nextLink = `#/episode/${showId}/${seasonNumber + 1}/1`;
      nextLabel = `Season ${seasonNumber + 1} premiere`;
    }
  }

  const episodeCast = mergeCastMembers(episode.credits?.cast || [], episode.guest_stars || []);
  const director = (episode.crew || []).find(person => person.job === 'Director');
  const writer = (episode.crew || []).find(person => ['Writer', 'Teleplay'].includes(person.job));

  return `<div class="page">
    ${renderHero({
      backdrop,
      poster,
      crumbs: `<a href="#/show/${showId}">${escapeHtml(show.name)}</a>
               <i>${yearRangeLabel(show)}</i>
               <i>›</i>
               <a href="#/show/${showId}/season/${seasonNumber}">Season ${seasonNumber}</a>`,
      title: episode.name || `Episode ${episodeNumber}`,
      titleSuffix: episodeCode(seasonNumber, episodeNumber),
      facts: [
        episode.air_date ? formatDate(episode.air_date) : '',
        episode.runtime ? formatRuntime(episode.runtime) : '',
        director ? `Directed by <b>${escapeHtml(director.name)}</b>` : '',
        writer ? `Written by <b>${escapeHtml(writer.name)}</b>` : '',
      ],
      scores: [
        score('Your score', rating ? `${rating}` : '', 'mine'),
        score('TMDB', episode.vote_average ? episode.vote_average.toFixed(1) : '', 'tmdb'),
        watches.length ? score('Plays', `${watches.length}`) : '',
      ].join(''),
      actions: `
        <button class="btn btn--primary btn--lg" id="log-watch">
          ${icon(watches.length ? 'checkCircle' : 'play')} ${watches.length ? 'Log again' : 'Log a watch'}
        </button>
        <button class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-btn">
          ${icon('starFill')} ${rating ? `${rating} · ${ratingCaption(rating)}` : 'Rate'}
        </button>
        <button class="btn btn--lg" id="add-to-list">${icon('plus')} Add to list</button>`,
      overview: episode.overview || '',
      progress: totalEpisodes > 0 ? `
        <div class="timeline" style="max-width:520px">
          <div class="hero__note" style="margin-bottom:8px">
            Series progress · ${consecutive}/${totalEpisodes} episodes in order
          </div>
          <div class="timeline__bar">
            <div class="timeline__done" style="width:${seriesPct}%"></div>
            <span class="timeline__pin" style="left:${currentPct}%"
                  title="You are at episode ${position} of ${totalEpisodes}"></span>
          </div>
          <div class="timeline__ends">
            <span>S01E01</span>
            <span style="color:var(--gold)">${episodeCode(seasonNumber, episodeNumber)} · #${position}</span>
            <span>Finale</span>
          </div>
        </div>` : '',
    })}

    <div class="section" data-reveal>
      ${extLinks([
        { kind: 'imdb', label: 'IMDb', href: imdbUrl(externalIds.imdb_id) },
        { kind: 'trakt', label: 'Trakt', href: traktEpisodeUrl(show, seasonNumber, episodeNumber) },
        { kind: 'tmdb', label: 'TMDB', href: `${tmdbUrl('tv', showId)}/season/${seasonNumber}/episode/${episodeNumber}` },
      ])}
    </div>

    <div class="stepper" data-reveal>
      ${previousLink
        ? `<a class="stepper__btn stepper__btn--prev" href="${previousLink}">
             ${icon('chevLeft')}<span class="stepper__lab"><b>${escapeHtml(previousLabel)}</b><span>PREVIOUS</span></span>
           </a>`
        : '<span class="stepper__btn is-off">No previous episode</span>'}
      <a class="section__link" href="#/show/${showId}/season/${seasonNumber}">All of season ${seasonNumber}</a>
      ${nextLink
        ? `<a class="stepper__btn stepper__btn--next" href="${nextLink}">
             <span class="stepper__lab" style="text-align:right"><b>${escapeHtml(nextLabel)}</b><span>NEXT</span></span>${icon('chevRight')}
           </a>`
        : '<span class="stepper__btn is-off">You are at the end</span>'}
    </div>

    <div class="two-col">
      <section class="section" data-reveal>
        <div class="section__head"><h2 class="section__title">Watch history</h2></div>
        <div id="ep-history">
          ${watches.length === 0
            ? emptyState({ title: 'Not logged yet', iconName: 'clock', text: 'Log a watch and it appears here.' })
            : watches.map((entry, index) => `
              <div class="row">
                <span class="row__rank">${watches.length - index}</span>
                <span class="row__body">
                  <span class="row__title">${formatDate(entry.watchedAt)} · ${formatTime(entry.watchedAt)}</span>
                  <span class="row__meta">${relativeDay(entry.watchedAt)}</span>
                </span>
                <span class="row__actions">
                  <button class="btn btn--sm btn--danger btn--icon" data-remove="${entry.id}"
                          aria-label="Remove">${icon('trash')}</button>
                </span>
              </div>`).join('')}
        </div>
      </section>

      <div class="panel" data-reveal>
        <div class="panel__title">Your notes</div>
        <textarea class="textarea" id="ep-notes">${escapeHtml(notes)}</textarea>
        <button class="btn btn--sm" id="save-notes" style="margin-top:10px">${icon('check')} Save note</button>
      </div>
    </div>

    ${renderCastSection('Cast & guest stars', episodeCast)}

    <div id="ep-data" data-ep-name="${escapeHtml(episode.name || '')}"
         data-ep-id="${episode.id || 0}" data-still="${escapeHtml(episode.still_path || '')}" hidden></div>
  </div>`;
}

export async function init(params) {
  const showId = parseInt(params.showId, 10);
  const seasonNumber = parseInt(params.season, 10);
  const episodeNumber = parseInt(params.episode, 10);
  const mediaKey = `${showId}_s${seasonNumber}e${episodeNumber}`;

  const show = await store.getCached(showId, 'tv');
  const custom = await store.getCustomMedia(mediaKey, 'episode');
  const data = document.getElementById('ep-data')?.dataset || {};

  initHero(
    {
      kind: 'episode',
      tmdbId: showId,
      showId,
      seasonNumber,
      episodeNumber,
      mediaKey,
      storeType: 'episode',
      title: data.epName || '',
    },
    {
      accentSource: custom.background
        || (data.still ? tmdb.IMG.still(data.still, 'w185') : null)
        || (show?.poster_path ? tmdb.IMG.poster(show.poster_path, 'w185') : null),
      onArtworkChange: () => refreshRoute({ preserveScroll: true }),
    }
  );

  document.getElementById('log-watch')?.addEventListener('click', () => {
    openLogModal(async watchedAt => {
      await store.addWatch({
        tmdbId: Number(data.epId) || 0,
        mediaType: 'episode',
        showTmdbId: showId,
        showTitle: show?.name || '',
        seasonNumber,
        episodeNumber,
        title: data.epName || '',
        posterPath: show?.poster_path || '',
        stillPath: data.still || '',
        watchedAt,
      });

      hideModal();
      showToast('Logged', 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('rate-btn')?.addEventListener('click', async () => {
    const current = await store.getRating(showId, 'tv', seasonNumber, episodeNumber);

    showModal(
      `Rate ${episodeCode(seasonNumber, episodeNumber)}`,
      renderRating(current, { id: 'ep-rating' }),
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-rating-save>Save</button>`
    );

    let selected = current;
    initRating('ep-rating', value => { selected = value; });

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-rating-save]')?.addEventListener('click', async () => {
      await store.setRating(showId, 'tv', selected, seasonNumber, episodeNumber);
      hideModal();
      showToast(selected ? `Rated ${selected}/10` : 'Rating cleared', 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('add-to-list')?.addEventListener('click', () =>
    openListPicker({
      tmdbId: showId,
      mediaType: 'episode',
      title: `${show?.name || ''} ${episodeCode(seasonNumber, episodeNumber)} ${data.epName || ''}`.trim(),
      posterPath: show?.poster_path || '',
      seasonNumber,
      episodeNumber,
      showTmdbId: showId,
    }));

  document.getElementById('save-notes')?.addEventListener('click', async () => {
    await store.setNotes(mediaKey, 'episode', document.getElementById('ep-notes').value);
    showToast('Note saved', 'success');
  });

  document.querySelectorAll('#ep-history [data-remove]').forEach(button => {
    button.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Remove this watch?',
        message: 'It disappears from your history and stats.',
        confirmLabel: 'Remove',
        danger: true,
      });

      if (!ok) return;

      await store.removeWatch(button.dataset.remove);
      showToast('Watch removed', 'info');
      await refreshRoute({ preserveScroll: true });
    });
  });
}
