import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatRuntimeSmart, getYear, escapeHtml,
  relativeDay, plural, yearRangeLabel, episodeCode,
} from '../core/utils.js';
import { imdbUrl, traktShowUrl, tmdbUrl, justWatchUrl } from '../core/links.js';
import { renderRating, initRating, ratingDisplay, ratingCaption } from '../ui/rating.js';
import { showModal, hideModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { renderCastSection } from '../ui/cast.js';
import { card, rail, section, emptyState, ring, meter } from '../ui/card.js';
import { renderHero, initHero, score, genreChips, extLinks, bestLogo } from '../ui/hero.js';
import { providerStrip } from '../ui/providers.js';
import { icon } from '../ui/icons.js';
import { refreshRoute } from '../core/router.js';
import { openListPicker } from './movie-detail.js';

const STATUS_CYCLE = { none: 'watching', watching: 'archived', archived: 'dropped', dropped: 'watching' };

async function loadShow(id) {
  let show = await store.getCached(id, 'tv');

  if (!show || !show.external_ids || !show.images) {
    try {
      show = await tmdb.getTV(id);
      await store.setCache(id, 'tv', show);
    } catch {
      if (!show) return null;
    }
  }

  return show;
}

export async function render(params) {
  const id = parseInt(params.id, 10);
  const show = await loadShow(id);

  if (!show) {
    return `<div class="page">${emptyState({
      title: 'Show not found',
      text: 'Nothing matches this id on TMDB or in the local cache.',
      iconName: 'tv',
      action: '<a class="btn btn--primary" href="#/">Back home</a>',
    })}</div>`;
  }

  const custom = await store.getCustomMedia(id, 'tv');
  const logo = bestLogo(show.images);

  const backdrop = custom.background
    || (show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : '');
  const poster = custom.poster
    || (show.poster_path ? tmdb.IMG.posterDetail(show.poster_path) : '');

  const [rating, notes, watchedEps, progress, lists, totalRuntime] = await Promise.all([
    store.getRating(id, 'tv'),
    store.getNotes(id, 'tv'),
    store.getShowWatchedEpisodes(id),
    store.getProgress(id),
    store.getLists(),
    store.getTvTotalRuntimeMinutes(id, show),
  ]);

  const totalEps = show.number_of_episodes || 0;
  const watchedCount = watchedEps.length;
  const pct = totalEps > 0 ? Math.min(100, Math.round((watchedCount / totalEps) * 100)) : 0;

  const inLists = lists.filter(list =>
    list.items.some(item => item.tmdbId == id && item.mediaType === 'tv'));
  const onWatchlist = lists.find(list => list.isDefault)?.items
    .some(item => item.tmdbId == id && item.mediaType === 'tv');

  const creators = (show.created_by || []).map(person => person.name);
  const network = (show.networks || [])[0]?.name;

  const facts = [
    yearRangeLabel(show),
    plural(show.number_of_seasons || 0, 'season'),
    plural(totalEps, 'episode'),
    totalRuntime > 0 ? `${formatRuntimeSmart(totalRuntime)} all in` : '',
    creators.length ? `Created by <b>${escapeHtml(creators.join(', '))}</b>` : '',
    network ? escapeHtml(network) : '',
  ];

  const scores = [
    score('Your score', rating ? `${rating}` : '', 'mine'),
    score('TMDB', show.vote_average ? show.vote_average.toFixed(1) : '', 'tmdb'),
    score('Watched', totalEps ? `${watchedCount}/${totalEps}` : ''),
  ].join('');

  const statusLabel = progress?.status || 'Track';

  const actions = `
    <button class="btn btn--primary btn--lg" id="track-show">
      ${icon(progress?.status === 'watching' ? 'eye' : 'plus')}
      <span style="text-transform:capitalize">${escapeHtml(statusLabel)}</span>
    </button>
    <button class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-show">
      ${icon('starFill')} <span id="rating-label">${rating ? `${rating} · ${ratingCaption(rating)}` : 'Rate show'}</span>
    </button>
    <button class="btn btn--lg ${onWatchlist ? 'is-on' : ''}" id="watchlist-btn">
      ${icon('bookmark')} ${onWatchlist ? 'On watchlist' : 'Watchlist'}
    </button>
    <button class="btn btn--lg" id="add-to-list">${icon('plus')} Add to list</button>`;

  const progressBlock = totalEps > 0
    ? `<div class="hero__progress">
        ${ring(pct, 58, 5)}
        <div style="flex:1">
          ${meter(pct, { tone: 'art' })}
          <div class="hero__note" style="margin-top:8px">
            ${plural(watchedCount, 'episode')} watched · ${plural(Math.max(0, totalEps - watchedCount), 'episode')} to go
          </div>
        </div>
      </div>`
    : '';

  const nextAir = show.next_episode_to_air;
  const note = [
    nextAir
      ? `Next up: <b>${episodeCode(nextAir.season_number, nextAir.episode_number)}</b>
         ${nextAir.name ? escapeHtml(nextAir.name) : ''} — ${relativeDay(nextAir.air_date)} (${formatDate(nextAir.air_date)})`
      : '',
    inLists.length
      ? `In ${inLists.map(list => `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}`
      : '',
  ].filter(Boolean).join(' · ');

  const imdbId = show.external_ids?.imdb_id;

  const links = extLinks([
    { kind: 'imdb', label: 'IMDb', href: imdbUrl(imdbId) },
    { kind: 'trakt', label: 'Trakt', href: traktShowUrl(show) },
    { kind: 'tmdb', label: 'TMDB', href: tmdbUrl('tv', id) },
    { kind: 'just', label: 'JustWatch', href: justWatchUrl(show.name) },
  ]);

  const seasonRatings = {};
  for (const seasonMeta of show.seasons || []) {
    if (seasonMeta.season_number > 0) {
      seasonRatings[seasonMeta.season_number] = await store.getRating(id, 'tv', seasonMeta.season_number);
    }
  }

  const seasons = (show.seasons || [])
    .filter(seasonMeta => seasonMeta.season_number > 0)
    .map(seasonMeta => {
      const number = seasonMeta.season_number;
      const seen = watchedEps.filter(entry => entry.seasonNumber === number).length;
      const total = seasonMeta.episode_count || 0;
      const seasonPct = total > 0 ? Math.min(100, Math.round((seen / total) * 100)) : 0;
      const seasonRating = seasonRatings[number];

      return `<div class="season" data-season="${number}" data-reveal>
        <button type="button" class="season__head" data-season-toggle="${number}"
                aria-expanded="false">
          <span class="season__caret">${icon('chevRight')}</span>
          ${seasonMeta.poster_path
            ? `<img class="season__poster" src="${tmdb.IMG.poster(seasonMeta.poster_path, 'w185')}" alt="" loading="lazy">`
            : ''}
          <span class="season__body">
            <span class="season__name">Season ${number}</span>
            <span class="season__sub">
              ${plural(total, 'episode')}${seasonMeta.air_date ? ` · ${getYear(seasonMeta.air_date)}` : ''}
              ${seasonRating ? ` · ★ ${seasonRating}` : ''}
            </span>
          </span>
          <span class="season__meter">${meter(seasonPct, { tone: 'mint' })} ${seen}/${total}</span>
        </button>
        <div class="season__eps" id="season-eps-${number}"></div>
      </div>`;
    }).join('');

  const recommendations = (show.recommendations?.results || []).slice(0, 18).map(item => card({
    href: `#/show/${item.id}`,
    image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
    title: item.name,
    sub: [getYear(item.first_air_date), item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '']
      .filter(Boolean).join(' · '),
    blurb: item.overview,
    hover: true,
  })).join('');

  return `<div class="page">
    ${renderHero({
      backdrop,
      poster,
      logo: logo ? tmdb.IMG.logo(logo.file_path, 'w500') : '',
      title: show.name,
      titleSuffix: yearRangeLabel(show),
      tagline: show.tagline,
      facts,
      scores,
      genres: genreChips(show.genres, genre => `#/discover?type=tv&genre=${genre.id}`),
      actions,
      overview: show.overview,
      progress: progressBlock,
      note,
    })}

    <div class="section" data-reveal>${links}</div>

    ${await providerStrip(show, show.name)}

    <section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">Seasons<span class="section__count">${show.number_of_seasons || 0}</span></h2>
        <div class="btn-row">
          <button class="btn btn--sm" id="expand-all">${icon('layers')} Expand all</button>
        </div>
      </div>
      <div id="seasons">${seasons || '<p class="muted">No seasons listed.</p>'}</div>
    </section>

    ${renderCastSection('Cast', show.credits?.cast || [])}

    <div class="two-col">
      <div class="panel" data-reveal>
        <div class="panel__title">Your notes</div>
        <textarea class="textarea" id="show-notes"
                  placeholder="Thoughts, theories, where you left off…">${escapeHtml(notes)}</textarea>
        <button class="btn btn--sm" id="save-notes" style="margin-top:10px">${icon('check')} Save note</button>
      </div>

      <div class="panel" data-reveal>
        <div class="panel__title">Details</div>
        <dl class="fact-list">
          ${fact('First aired', formatDate(show.first_air_date))}
          ${fact('Last aired', formatDate(show.last_air_date))}
          ${fact('Status', show.status)}
          ${fact('Type', show.type)}
          ${fact('Episode length', show.episode_run_time?.[0] ? formatRuntime(show.episode_run_time[0]) : '')}
          ${fact('Network', (show.networks || []).map(n => n.name).join(', '))}
          ${fact('Country', (show.origin_country || []).join(', '))}
          ${fact('TMDB votes', show.vote_count ? show.vote_count.toLocaleString() : '')}
        </dl>
      </div>
    </div>

    ${recommendations ? section({ title: 'If you like this', body: rail(recommendations) }) : ''}
  </div>`;
}

function fact(label, value) {
  if (!value || value === '—') return '';
  return `<div class="fact"><dt>${label}</dt><dd>${escapeHtml(String(value))}</dd></div>`;
}

export async function init(params) {
  const id = parseInt(params.id, 10);
  const show = await store.getCached(id, 'tv');
  const custom = await store.getCustomMedia(id, 'tv');

  initHero(
    { kind: 'tv', tmdbId: id, showId: id, mediaKey: id, storeType: 'tv', title: show?.name || '' },
    {
      accentSource: custom.poster
        || (show?.poster_path ? tmdb.IMG.poster(show.poster_path, 'w185') : null),
      onArtworkChange: () => refreshRoute({ preserveScroll: true }),
    }
  );

  document.querySelectorAll('[data-season-toggle]').forEach(button => {
    button.addEventListener('click', () => toggleSeason(id, Number(button.dataset.seasonToggle), show));
  });

  document.getElementById('expand-all')?.addEventListener('click', async () => {
    const closed = [...document.querySelectorAll('.season:not(.is-open) [data-season-toggle]')];
    for (const button of closed) {
      await toggleSeason(id, Number(button.dataset.seasonToggle), show);
    }
  });

  document.getElementById('rate-show')?.addEventListener('click', async () => {
    const current = await store.getRating(id, 'tv');

    showModal(
      `Rate ${escapeHtml(show?.name || 'this show')}`,
      renderRating(current, { id: 'show-rating' }),
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-rating-save>Save</button>`
    );

    let selected = current;
    initRating('show-rating', value => { selected = value; });

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-rating-save]')?.addEventListener('click', async () => {
      await store.setRating(id, 'tv', selected);
      hideModal();
      showToast(selected ? `Rated ${selected}/10` : 'Rating cleared', 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('track-show')?.addEventListener('click', async () => {
    const current = await store.getProgress(id);
    const next = STATUS_CYCLE[current?.status || 'none'];

    await store.setProgress(id, next, show?.name || '');
    showToast(`Marked as ${next}`, 'success');
    await refreshRoute({ preserveScroll: true });
  });

  document.getElementById('watchlist-btn')?.addEventListener('click', async () => {
    const lists = await store.getLists();
    const watchlist = lists.find(list => list.isDefault);
    if (!watchlist) return;

    const already = watchlist.items.some(item => item.tmdbId == id && item.mediaType === 'tv');

    if (already) {
      await store.removeFromList(watchlist.id, id, 'tv');
      showToast('Removed from watchlist', 'info');
    } else {
      await store.addToList(watchlist.id, { tmdbId: id, mediaType: 'tv', title: show?.name || '' });
      showToast('Added to watchlist', 'success');
    }

    await refreshRoute({ preserveScroll: true });
  });

  document.getElementById('add-to-list')?.addEventListener('click', () =>
    openListPicker({ tmdbId: id, mediaType: 'tv', title: show?.name || '' }));

  document.getElementById('save-notes')?.addEventListener('click', async () => {
    await store.setNotes(id, 'tv', document.getElementById('show-notes').value);
    showToast('Note saved', 'success');
  });
}

async function toggleSeason(showId, seasonNumber, show) {
  const block = document.querySelector(`.season[data-season="${seasonNumber}"]`);
  const container = document.getElementById(`season-eps-${seasonNumber}`);
  const toggle = block?.querySelector('[data-season-toggle]');
  if (!block || !container) return;

  const open = block.classList.toggle('is-open');
  toggle?.setAttribute('aria-expanded', String(open));

  if (!open || container.dataset.loaded) return;

  container.innerHTML = '<div class="loading"><span class="spinner"></span> Loading episodes…</div>';

  try {
    const season = await tmdb.getSeason(showId, seasonNumber);
    container.dataset.loaded = '1';
    await renderEpisodes(container, showId, seasonNumber, season.episodes || [], show);
  } catch {
    container.innerHTML = '<div class="loading" style="color:var(--danger)">Could not load this season.</div>';
  }
}

/** Shared episode list renderer — the season page uses it too. */
export async function renderEpisodes(container, showId, seasonNumber, episodes, show) {
  const rows = [];

  for (const episode of episodes) {
    const [watched, episodeRating] = await Promise.all([
      store.getEpisodeWatched(showId, seasonNumber, episode.episode_number),
      store.getRating(showId, 'tv', seasonNumber, episode.episode_number),
    ]);

    const still = episode.still_path ? tmdb.IMG.stillCard(episode.still_path) : '';

    rows.push(`<div class="ep ${watched ? 'is-watched' : ''}" data-ep-row="${episode.episode_number}">
      <input type="checkbox" class="check" ${watched ? 'checked' : ''}
             data-ep="${episode.episode_number}"
             data-ep-title="${escapeHtml(episode.name || '')}"
             aria-label="Mark ${episodeCode(seasonNumber, episode.episode_number)} as watched">
      <span class="ep__num">${episodeCode(seasonNumber, episode.episode_number)}</span>
      ${still ? `<img class="ep__still" src="${still}" alt="" loading="lazy" decoding="async">` : ''}
      <a class="ep__title" href="#/episode/${showId}/${seasonNumber}/${episode.episode_number}">
        ${escapeHtml(episode.name || `Episode ${episode.episode_number}`)}
        <span class="ep__sub">${escapeHtml((episode.overview || '').slice(0, 96))}${(episode.overview || '').length > 96 ? '…' : ''}</span>
      </a>
      <span class="ep__star" id="ep-rating-${seasonNumber}-${episode.episode_number}">${ratingDisplay(episodeRating)}</span>
      <span class="ep__when">
        ${episode.runtime ? formatRuntime(episode.runtime) : ''}${episode.air_date ? `<br>${formatDate(episode.air_date)}` : ''}
      </span>
      <span class="ep__actions">
        <button class="btn btn--sm btn--ghost btn--icon" data-rate-ep="${episode.episode_number}"
                title="Rate">${icon('star')}</button>
        <button class="btn btn--sm btn--ghost btn--icon" data-log-ep="${episode.episode_number}"
                data-ep-title="${escapeHtml(episode.name || '')}" title="Log at a date">${icon('calendar')}</button>
      </span>
    </div>`);
  }

  container.innerHTML = rows.join('');

  const logEpisode = async (episodeNumber, title, watchedAt) => {
    const episode = episodes.find(item => item.episode_number === episodeNumber);

    await store.addWatch({
      tmdbId: episode?.id || 0,
      mediaType: 'episode',
      showTmdbId: showId,
      showTitle: show?.name || '',
      seasonNumber,
      episodeNumber,
      title: title || episode?.name || '',
      posterPath: show?.poster_path || '',
      stillPath: episode?.still_path || '',
      watchedAt,
    });
  };

  container.querySelectorAll('.check[data-ep]').forEach(checkbox => {
    checkbox.addEventListener('change', async () => {
      const episodeNumber = Number(checkbox.dataset.ep);
      checkbox.closest('.ep')?.classList.toggle('is-watched', checkbox.checked);

      if (checkbox.checked) {
        await logEpisode(episodeNumber, checkbox.dataset.epTitle);
        showToast(`${episodeCode(seasonNumber, episodeNumber)} watched`, 'success', 1800);
      } else {
        const history = await store.getHistory();
        const match = history.find(entry =>
          entry.showTmdbId == showId
          && entry.seasonNumber === seasonNumber
          && entry.episodeNumber === episodeNumber);

        if (match) await store.removeWatch(match.id);
        showToast(`${episodeCode(seasonNumber, episodeNumber)} unwatched`, 'info', 1800);
      }
    });
  });

  container.querySelectorAll('[data-log-ep]').forEach(button => {
    button.addEventListener('click', () => {
      const episodeNumber = Number(button.dataset.logEp);
      const now = new Date();
      const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 16);

      showModal(
        `Log ${episodeCode(seasonNumber, episodeNumber)}`,
        `<div class="btn-row" style="margin-bottom:18px">
           <button class="btn btn--primary" data-log-now>${icon('play')} Watched just now</button>
         </div>
         <div class="field" style="margin:0">
           <label class="label" for="log-date">Or pick the moment</label>
           <input type="datetime-local" class="input" id="log-date" value="${localNow}">
         </div>`,
        `<button class="btn" data-modal-cancel>Cancel</button>
         <button class="btn btn--primary" data-log-at>Log it</button>`
      );

      const finish = async watchedAt => {
        await logEpisode(episodeNumber, button.dataset.epTitle, watchedAt);
        hideModal();
        showToast('Logged', 'success');
        await refreshRoute({ preserveScroll: true });
      };

      document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
      document.querySelector('[data-log-now]')?.addEventListener('click', () => finish(undefined));
      document.querySelector('[data-log-at]')?.addEventListener('click', () => {
        const value = document.getElementById('log-date')?.value;
        finish(value ? new Date(value).toISOString() : undefined);
      });
    });
  });

  container.querySelectorAll('[data-rate-ep]').forEach(button => {
    button.addEventListener('click', async () => {
      const episodeNumber = Number(button.dataset.rateEp);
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

        const label = document.getElementById(`ep-rating-${seasonNumber}-${episodeNumber}`);
        if (label) label.innerHTML = ratingDisplay(selected);

        showToast(selected ? `Rated ${selected}/10` : 'Rating cleared', 'success');
      });
    });
  });
}
