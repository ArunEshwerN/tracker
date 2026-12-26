import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatRuntimeSmart, escapeHtml,
  relativeDay, plural, yearRangeLabel, episodeCode,
} from '../core/utils.js';
import { languageName } from '../core/catalog.js';
import { imdbUrl, traktShowUrl, tmdbUrl, justWatchUrl } from '../core/links.js';
import { summarizeProgress, hasAired } from '../core/progress.js';
import { renderCastSection } from '../ui/cast.js';
import { card, rail, section, emptyState, meter } from '../ui/card.js';
import { renderHero, initHero, bestLogo } from '../ui/hero.js';
import { providerStrip } from '../ui/providers.js';
import { showToast } from '../ui/toast.js';
import { ratingDisplay } from '../ui/rating.js';
import { openMenu } from '../ui/primitives/menu.js';
import { icon } from '../ui/icons.js';
import {
  refresh, recordWatch, openLog, openRate, openNote, openListPicker, toggleWatchlist, openMediaMenu,
} from '../ui/actions/media.js';
import {
  moreButton, artworkEntries, notePreview, aboutSection,
  genreLinks, castAndCrew, moreLikeThis,
} from '../ui/layout/detail.js';

const STATUSES = { watching: 'Watching', archived: 'Archived', dropped: 'Dropped' };

/** Remembers the season picked per show so a refresh keeps the viewer's place. */
const pickedSeason = new Map();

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

const showDescriptor = (id, show) => ({
  tmdbId: id,
  mediaType: 'tv',
  title: show?.name || '',
  posterPath: show?.poster_path || '',
});

function episodeDescriptor(showId, show, seasonNumber, episode) {
  return {
    mediaType: 'episode',
    tmdbId: episode.id || 0,
    showTmdbId: showId,
    showTitle: show?.name || '',
    seasonNumber,
    episodeNumber: episode.episode_number,
    title: episode.name || '',
    posterPath: show?.poster_path || '',
    stillPath: episode.still_path || '',
  };
}

const seasonsOf = show => (show.seasons || []).filter(season => season.season_number > 0);

function currentSeason(showId, show, summary) {
  const numbers = seasonsOf(show).map(season => season.season_number);
  const wanted = pickedSeason.get(showId) ?? summary.next?.sn ?? summary.lastWatch?.seasonNumber;
  return numbers.includes(wanted) ? wanted : numbers[0];
}

async function nextEpisodeBlock(showId, show, summary) {
  if (!summary.next) {
    const upcoming = show.next_episode_to_air;
    if (!upcoming) return '';
    return `<p class="next-airing" data-reveal>
      ${episodeCode(upcoming.season_number, upcoming.episode_number)} airs
      ${relativeDay(upcoming.air_date).toLowerCase()} (${formatDate(upcoming.air_date)})
    </p>`;
  }

  const { sn, en } = summary.next;
  let episode = null;
  try {
    episode = (await tmdb.getSeason(showId, sn)).episodes?.find(item => item.episode_number === en);
  } catch { /* the block is optional when offline */ }
  if (!episode) return '';

  const image = episode.still_path
    ? tmdb.IMG.stillCard(episode.still_path)
    : show.backdrop_path ? tmdb.IMG.backdrop(show.backdrop_path, 'w780') : '';
  const href = `#/episode/${showId}/${sn}/${en}`;

  return `<section class="section" data-reveal>
    <div class="section__head"><h2 class="section__title">Next Episode</h2></div>
    <div class="next-ep">
      <a class="next-ep__art" href="${href}" tabindex="-1" aria-hidden="true">
        ${image ? `<img src="${image}" alt="" loading="lazy">` : ''}
      </a>
      <div class="next-ep__body">
        <a class="next-ep__title" href="${href}">${episodeCode(sn, en)} · ${escapeHtml(episode.name || `Episode ${en}`)}</a>
        <div class="next-ep__meta">${[
          episode.air_date ? formatDate(episode.air_date) : '',
          episode.runtime ? formatRuntime(episode.runtime) : '',
        ].filter(Boolean).join(' · ')}</div>
        ${episode.overview ? `<p class="next-ep__overview">${escapeHtml(episode.overview)}</p>` : ''}
        <button type="button" class="btn" id="mark-next" data-sn="${sn}" data-en="${en}">
          ${icon('check')} Mark Watched
        </button>
      </div>
    </div>
  </section>`;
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

  const [custom, rating, notes, watched, progress, lists, totalRuntime] = await Promise.all([
    store.getCustomMedia(id, 'tv'),
    store.getRating(id, 'tv'),
    store.getNotes(id, 'tv'),
    store.getShowWatchedEpisodes(id),
    store.getProgress(id),
    store.getLists(),
    store.getTvTotalRuntimeMinutes(id, show),
  ]);

  const logo = bestLogo(show.images);
  const poster = custom.poster
    || (show.poster_path ? tmdb.IMG.posterDetail(show.poster_path) : '');

  const summary = summarizeProgress(show, watched);
  const holds = list => list.items.some(item => item.tmdbId == id && item.mediaType === 'tv');
  const onWatchlist = lists.some(list => list.isDefault && holds(list));
  const inLists = lists.filter(list => !list.isDefault && holds(list));

  let primary = '';
  if (summary.next) {
    const { sn, en } = summary.next;
    primary = `<a class="btn btn--primary btn--lg" href="#/episode/${id}/${sn}/${en}">
      ${icon('play')} ${summary.watched ? 'Continue' : 'Start'}: ${episodeCode(sn, en)}
    </a>`;
  }

  const hero = renderHero({
    backdrop: custom.background
      || (show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : ''),
    logo: logo ? tmdb.IMG.logo(logo.file_path, 'w500') : '',
    title: show.name,
    showPoster: false,
    editable: false,
    facts: [
      yearRangeLabel(show),
      plural(show.number_of_seasons || 0, 'season'),
      escapeHtml(show.genres?.[0]?.name || ''),
      summary.complete ? 'Completed' : '',
    ],
    actions: `
      ${primary}
      <button type="button" class="btn btn--lg" id="status-btn" aria-haspopup="menu">
        ${STATUSES[progress?.status] || 'Track Show'} ${icon('chevDown')}
      </button>
      <button type="button" class="btn btn--lg ${onWatchlist ? 'is-on' : ''}" id="watchlist-btn" aria-pressed="${onWatchlist}">
        ${icon(onWatchlist ? 'bookmark' : 'plus')} Watchlist
      </button>
      <button type="button" class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-show">
        ${icon(rating ? 'starFill' : 'star')} ${rating ? `${rating} / 10` : 'Rate'}
      </button>
      ${moreButton()}`,
    overview: show.overview,
  });

  const seasons = seasonsOf(show);
  const selected = currentSeason(id, show, summary);

  const seasonCards = seasons.map(season => {
    const number = season.season_number;
    const stats = summary.perSeason.get(number);
    return card({
      href: `#/show/${id}/season/${number}`,
      image: season.poster_path ? tmdb.IMG.posterCard(season.poster_path) : null,
      title: `Season ${number}`,
      sub: `${stats?.watched || 0} of ${season.episode_count || 0} watched`,
      progress: season.episode_count ? ((stats?.watched || 0) / season.episode_count) * 100 : 0,
    });
  }).join('');

  const episodesSection = seasons.length
    ? `<section class="section" data-reveal>
        <div class="section__head">
          <h2 class="section__title">Episodes</h2>
          <span class="season-select">
            <select class="select" id="season-pick" aria-label="Season">
              ${seasons.map(season => `<option value="${season.season_number}"
                ${season.season_number === selected ? 'selected' : ''}>Season ${season.season_number}</option>`).join('')}
            </select>
          </span>
        </div>
        <div class="season is-open"><div class="season__eps" id="show-episodes"></div></div>
      </section>`
    : '';

  const progressSection = summary.total
    ? `<section class="section" data-reveal>
        <div class="section__head"><h2 class="section__title">Your Progress</h2></div>
        <p class="activity__summary">${[
          `${summary.watched} of ${plural(summary.aired, 'aired episode')} watched`,
          summary.remaining ? `${summary.remaining} to go` : '',
          summary.rewatches ? plural(summary.rewatches, 'rewatch', 'rewatches') : '',
          totalRuntime > 0 ? `about ${formatRuntimeSmart(totalRuntime)} in total` : '',
        ].filter(Boolean).join(' · ')}</p>
        <div class="progress-line">${meter(summary.percent)}</div>
        ${inLists.length
          ? `<p class="activity__lists">In ${inLists.map(list =>
            `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}</p>`
          : ''}
        ${notePreview(notes)}
        ${seasonCards ? rail(seasonCards) : ''}
      </section>`
    : '';

  return `<div class="page">
    ${hero}

    ${await nextEpisodeBlock(id, show, summary)}

    ${episodesSection}

    ${progressSection}

    ${await providerStrip(show, show.name)}

    ${renderCastSection('Cast & Crew', castAndCrew(
      show.credits?.cast,
      (show.created_by || []).map(person => ({ ...person, job: 'Creator' })),
      ['Creator']
    ))}

    ${moreLikeThis(show, 'tv')}

    ${aboutSection({
      poster,
      title: show.name,
      rows: [
        ['First aired', formatDate(show.first_air_date)],
        ['Last aired', formatDate(show.last_air_date)],
        ['Status', show.status],
        ['Seasons', show.number_of_seasons],
        ['Episodes', show.number_of_episodes],
        ['Episode length', show.episode_run_time?.[0] ? formatRuntime(show.episode_run_time[0]) : ''],
        ['Genres', genreLinks(show.genres, 'tv'), true],
        ['Created by', (show.created_by || []).map(person => person.name).join(', ')],
        ['Network', (show.networks || []).map(network => network.name).join(', ')],
        ['Studio', (show.production_companies || []).slice(0, 2).map(c => c.name).join(', ')],
        ['Language', languageName(show.original_language)],
        ['TMDB rating', show.vote_average
          ? `${show.vote_average.toFixed(1)} from ${(show.vote_count || 0).toLocaleString()} votes` : ''],
      ],
    })}
  </div>`;
}

export async function init(params) {
  const id = parseInt(params.id, 10);
  const show = await store.getCached(id, 'tv');
  const custom = await store.getCustomMedia(id, 'tv');
  const item = showDescriptor(id, show);
  const target = { kind: 'tv', tmdbId: id, showId: id, mediaKey: id, storeType: 'tv', title: item.title };

  initHero(target, {
    accentSource: custom.poster
      || (show?.poster_path ? tmdb.IMG.poster(show.poster_path, 'w185') : null),
  });

  document.getElementById('rate-show')?.addEventListener('click', () => openRate(item));
  document.getElementById('watchlist-btn')?.addEventListener('click', () => toggleWatchlist(item));
  document.getElementById('note-btn')?.addEventListener('click', () => openNote(id, 'tv', item.title));

  document.getElementById('status-btn')?.addEventListener('click', async event => {
    const anchor = event.currentTarget;
    const current = (await store.getProgress(id))?.status;

    openMenu(anchor, Object.entries(STATUSES).map(([value, label]) => ({
      label,
      checked: current === value,
      run: async () => {
        await store.setProgress(id, value, item.title);
        showToast(`Marked as ${label.toLowerCase()}`, 'success');
        await refresh();
      },
    })), { label: 'Show status' });
  });

  document.getElementById('more-btn')?.addEventListener('click', event => openMediaMenu(event.currentTarget, {
    item,
    log: false,
    rate: false,
    watchlist: false,
    note: { key: id, type: 'tv' },
    artwork: artworkEntries(target),
    links: [
      { label: 'IMDb', href: imdbUrl(show?.external_ids?.imdb_id) },
      { label: 'Trakt', href: show ? traktShowUrl(show) : '' },
      { label: 'TMDB', href: tmdbUrl('tv', id) },
      { label: 'JustWatch', href: justWatchUrl(item.title) },
    ],
  }));

  document.getElementById('mark-next')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    const seasonNumber = Number(button.dataset.sn);
    const season = await tmdb.getSeason(id, seasonNumber);
    const episode = season.episodes.find(entry => entry.episode_number === Number(button.dataset.en));
    await recordWatch(episodeDescriptor(id, show, seasonNumber, episode));
  });

  const picker = document.getElementById('season-pick');
  const container = document.getElementById('show-episodes');
  if (!picker || !container) return;

  const loadSeason = async seasonNumber => {
    pickedSeason.set(id, seasonNumber);
    container.innerHTML = '<div class="loading"><span class="spinner"></span> Loading episodes…</div>';
    try {
      const season = await tmdb.getSeason(id, seasonNumber);
      if (Number(picker.value) !== seasonNumber) return;
      await renderEpisodes(container, id, seasonNumber, season.episodes || [], show);
    } catch {
      container.innerHTML = '<div class="loading" style="color:var(--danger)">Could not load this season.</div>';
    }
  };

  picker.addEventListener('change', () => loadSeason(Number(picker.value)));
  await loadSeason(Number(picker.value));
}

/** Shared episode list renderer, used by the season page too. */
export async function renderEpisodes(container, showId, seasonNumber, episodes, show) {
  const watched = new Set((await store.getShowWatchedEpisodes(showId))
    .filter(entry => entry.seasonNumber === seasonNumber)
    .map(entry => entry.episodeNumber));

  const rows = [];

  for (const episode of episodes) {
    const number = episode.episode_number;
    const rating = await store.getRating(showId, 'tv', seasonNumber, number);
    const seen = watched.has(number);
    const still = episode.still_path ? tmdb.IMG.stillCard(episode.still_path) : '';
    const overview = episode.overview || '';
    const code = episodeCode(seasonNumber, number);
    const unaired = Boolean(episode.air_date) && !hasAired(episode.air_date);

    rows.push(`<div class="ep ${seen ? 'is-watched' : ''}">
      <input type="checkbox" class="check" data-ep="${number}" ${seen ? 'checked' : ''}
             ${unaired && !seen ? 'disabled' : ''} aria-label="${code} watched">
      <span class="ep__num">${code}</span>
      ${still ? `<img class="ep__still" src="${still}" alt="" loading="lazy" decoding="async">` : ''}
      <a class="ep__title" href="#/episode/${showId}/${seasonNumber}/${number}">
        ${escapeHtml(episode.name || `Episode ${number}`)}
        <span class="ep__sub">${escapeHtml(overview.slice(0, 96))}${overview.length > 96 ? '…' : ''}</span>
      </a>
      <span class="ep__star">${ratingDisplay(rating)}</span>
      <span class="ep__when">
        ${episode.runtime ? formatRuntime(episode.runtime) : ''}${episode.air_date
          ? `<br>${unaired ? 'Airs ' : ''}${formatDate(episode.air_date)}` : ''}
      </span>
      <span class="ep__actions">
        <button type="button" class="icon-btn" data-ep-menu="${number}"
                aria-label="Actions for ${code}" aria-haspopup="menu">${icon('more')}</button>
      </span>
    </div>`);
  }

  container.innerHTML = rows.join('') || '<p class="muted">No episodes listed yet.</p>';

  const find = number => episodes.find(episode => episode.episode_number === number);

  container.querySelectorAll('.check[data-ep]').forEach(checkbox => {
    checkbox.addEventListener('change', async () => {
      const number = Number(checkbox.dataset.ep);
      checkbox.disabled = true;

      if (checkbox.checked) {
        await recordWatch(episodeDescriptor(showId, show, seasonNumber, find(number)));
        return;
      }

      const match = (await store.getHistory()).find(entry => entry.showTmdbId == showId
        && entry.seasonNumber === seasonNumber && entry.episodeNumber === number);
      if (match) await store.removeWatch(match.id);
      showToast(`Removed the latest watch of ${episodeCode(seasonNumber, number)}`, 'info');
      await refresh();
    });
  });

  container.querySelectorAll('[data-ep-menu]').forEach(button => {
    button.addEventListener('click', () => {
      const number = Number(button.dataset.epMenu);
      const code = episodeCode(seasonNumber, number);
      const episode = find(number);
      const item = episodeDescriptor(showId, show, seasonNumber, episode);
      const listItem = {
        tmdbId: showId,
        mediaType: 'episode',
        title: `${show?.name || ''} ${code} ${episode.name || ''}`.trim(),
        posterPath: show?.poster_path || '',
        seasonNumber,
        episodeNumber: number,
        showTmdbId: showId,
      };

      openMenu(button, [
        { label: 'Log a watch', icon: 'check', run: () => openLog(item, { heading: `Log ${code}` }) },
        { label: 'Rate', icon: 'star', run: () => openRate(item, { heading: `Rate ${code}` }) },
        { label: 'Add to list', icon: 'plus', run: () => openListPicker(listItem) },
        {
          label: 'Add a note',
          icon: 'note',
          run: () => openNote(`${showId}_s${seasonNumber}e${number}`, 'episode', code),
        },
      ], { label: code });
    });
  });
}
