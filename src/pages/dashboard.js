/* Home: a featured hero, then Continue Watching, watchlist, coming up and recents. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, getYear, escapeHtml, isWithinDays, relativeDay, plural, episodeCode,
} from '../core/utils.js';
import { summarizeProgress, localDay } from '../core/progress.js';
import { buildListItemDetail, getListItemMetaLabel } from '../core/list-items.js';
import { card, rail, section, emptyState } from '../ui/card.js';
import { bestLogo } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { applyArtAccent } from '../core/palette.js';
import { openLog, recordWatch, openMediaMenu } from '../ui/actions/media.js';

const HERO_LIMIT = 5;
const CONTINUE_LIMIT = 12;

let featured = [];
let continuing = [];

/* ---------- data ---------- */

async function loadShow(id) {
  let show = await store.getCached(id, 'tv');

  if (!show || await store.isCacheStale(id, 'tv', 24 * 60 * 60 * 1000)) {
    try {
      show = await tmdb.getTV(id);
      await store.setCache(id, 'tv', show);
    } catch {
      // Stale metadata is better than none.
    }
  }

  return show;
}

async function loadTitle(type, id) {
  if (type === 'tv') return loadShow(id);

  let movie = await store.getCached(id, 'movie');
  if (!movie?.images) {
    try {
      movie = await tmdb.getMovie(id);
      await store.setCache(id, 'movie', movie);
    } catch {
      // Falls back to whatever is cached.
    }
  }
  return movie;
}

/** Shows you are watching that have an aired episode waiting, newest activity first. */
async function loadWatching(progressMap) {
  const candidates = [];

  for (const [showId, entry] of Object.entries(progressMap)) {
    if (entry.status !== 'watching') continue;

    const id = parseInt(showId, 10);
    const show = await loadShow(id);
    if (!show) continue;

    const progress = summarizeProgress(show, await store.getShowWatchedEpisodes(id));
    candidates.push({
      show,
      progress,
      lastTime: progress.lastWatch ? new Date(progress.lastWatch.watchedAt).getTime() : 0,
    });
  }

  candidates.sort((a, b) => b.lastTime - a.lastTime);
  return candidates;
}

async function toEpisodeItem({ show, progress }) {
  const { sn, en } = progress.next;
  let episode = null;

  try {
    const season = await tmdb.getSeason(show.id, sn);
    episode = season.episodes?.find(row => row.episode_number === en) || null;
  } catch {
    // Offline: the tile still works with its code.
  }

  const custom = await store.getCustomMedia(show.id, 'tv');

  return {
    kind: 'episode',
    show,
    title: show.name,
    code: episodeCode(sn, en),
    episodeName: episode?.name || `Episode ${en}`,
    href: `#/episode/${show.id}/${sn}/${en}`,
    backdrop: custom.background
      || (show.backdrop_path ? tmdb.IMG.backdropFull(show.backdrop_path) : ''),
    still: episode?.still_path ? tmdb.IMG.stillCard(episode.still_path)
      : show.backdrop_path ? tmdb.IMG.backdropCard(show.backdrop_path) : '',
    percent: progress.percent,
    watched: progress.watched,
    aired: progress.aired,
    media: {
      mediaType: 'episode',
      tmdbId: episode?.id || 0,
      showTmdbId: show.id,
      showTitle: show.name,
      seasonNumber: sn,
      episodeNumber: en,
      title: episode?.name || '',
      posterPath: show.poster_path || '',
      stillPath: episode?.still_path || '',
    },
  };
}

/** Hero stand-ins when no episode is waiting: watchlist first, then what is trending. */
async function toTitleItem(type, id, source) {
  const data = await loadTitle(type, id);
  if (!data?.backdrop_path) return null;

  const custom = await store.getCustomMedia(id, type);
  const title = data.title || data.name;

  return {
    kind: type === 'movie' ? 'movie' : 'series',
    show: data,
    title,
    source,
    href: type === 'movie' ? `#/movie/${id}` : `#/show/${id}`,
    backdrop: custom.background || tmdb.IMG.backdropFull(data.backdrop_path),
    facts: [
      getYear(data.release_date || data.first_air_date),
      data.genres?.[0]?.name,
      type === 'movie' && data.runtime ? formatRuntime(data.runtime) : type === 'tv' ? 'Series' : '',
    ].filter(Boolean).join(' · '),
    media: { mediaType: type, tmdbId: id, title, posterPath: data.poster_path || '' },
  };
}

async function fillFeatured(candidates, source) {
  const items = [];
  for (const candidate of candidates) {
    if (items.length >= HERO_LIMIT) break;
    const item = await toTitleItem(candidate.type, candidate.id, source);
    if (item) items.push(item);
  }
  return items;
}

/* ---------- markup ---------- */

function heroPane(item, index) {
  const logo = bestLogo(item.show.images);
  const isEpisode = item.kind === 'episode';

  return `<div class="home-hero__pane" data-marquee-pane ${index === 0 ? '' : 'hidden'}>
    ${item.source ? `<p class="home-hero__source">${item.source}</p>` : ''}
    ${logo
      ? `<img class="home-hero__logo" src="${tmdb.IMG.logo(logo.file_path, 'w500')}" alt=""><h1 class="sr-only">${escapeHtml(item.title)}</h1>`
      : `<h1 class="marquee__title">${escapeHtml(item.title)}</h1>`}
    <p class="marquee__sub">${isEpisode
      ? `${item.code} · ${escapeHtml(item.episodeName)}`
      : escapeHtml(item.facts)}</p>
    <div class="home-hero__actions">
      <button type="button" class="btn btn--primary btn--lg" data-act="watch" data-ref="hero:${index}">
        ${icon('check')} ${isEpisode ? 'Mark watched' : 'Log watch'}
      </button>
      <a class="btn btn--lg home-hero__details" href="${item.href}">${isEpisode ? 'Episode details' : 'Details'}</a>
      <button type="button" class="icon-btn icon-btn--lg" data-act="menu" data-ref="hero:${index}"
              aria-label="More actions for ${escapeHtml(item.title)}" aria-haspopup="menu">${icon('more')}</button>
    </div>
  </div>`;
}

function heroMarkup(items) {
  if (!items.length) return '';

  return `<div class="marquee home-hero" data-marquee>
    ${items.map((item, index) => `
      <div class="marquee__slide ${index === 0 ? 'is-live' : ''}" style="background-image:url('${item.backdrop}')"></div>`).join('')}
    <div class="marquee__scrim"></div>
    <div class="marquee__inner">
      ${items.map(heroPane).join('')}
      ${items.length > 1 ? `<div class="marquee__dots">
        ${items.map((item, index) => `<button type="button" class="marquee__dot ${index === 0 ? 'is-live' : ''}"
            aria-label="Show ${escapeHtml(item.title)}"></button>`).join('')}
      </div>` : ''}
    </div>
  </div>`;
}

function continueTile(item, index) {
  return `<article class="cw" data-reveal>
    <a class="cw__art" href="${item.href}" aria-label="${escapeHtml(`${item.title} ${item.code}`)}">
      ${item.still
        ? `<img src="${item.still}" alt="" loading="lazy">`
        : `<span class="noart">${escapeHtml(item.title)}</span>`}
      <span class="card__progress"><i style="width:${item.percent}%"></i></span>
    </a>
    <div class="cw__foot">
      <a class="cw__text" href="#/show/${item.show.id}">
        <span class="cw__show">${escapeHtml(item.title)}</span>
        <span class="cw__ep">${item.code} · ${escapeHtml(item.episodeName)}</span>
      </a>
      <button type="button" class="icon-btn" data-act="watch" data-ref="cw:${index}"
              aria-label="Mark ${escapeHtml(item.title)} ${item.code} watched" title="Mark watched">${icon('check')}</button>
      <button type="button" class="icon-btn" data-act="menu" data-ref="cw:${index}"
              aria-label="More actions for ${escapeHtml(item.title)}" aria-haspopup="menu">${icon('more')}</button>
    </div>
  </article>`;
}

function introMarkup() {
  return `<div class="page"><div class="home-intro">${emptyState({
    title: 'Start your watch diary',
    iconName: 'film',
    text: 'Log something you have watched, find something new, or bring your history over from Trakt, IMDb or Letterboxd.',
    action: `<div class="btn-row home-intro__actions">
      <a class="btn btn--primary btn--lg" href="#/discover">${icon('compass')} Explore Discover</a>
      <a class="btn btn--lg" href="#/settings">${icon('upload')} Import history</a>
    </div>`,
  })}</div></div>`;
}

export async function render() {
  const [history, progressMap, lists] = await Promise.all([
    store.getHistory(),
    store.getAllProgress(),
    store.getLists(),
  ]);

  const watchlist = lists.find(list => list.isDefault);
  const watchlistItems = watchlist?.items || [];
  const watching = await loadWatching(progressMap);

  const waiting = watching.filter(item => item.progress.next);
  const episodes = await Promise.all(waiting.slice(0, CONTINUE_LIMIT + 1).map(toEpisodeItem));

  featured = episodes.slice(0, 1);

  if (featured.length === 0) {
    featured = await fillFeatured(
      watchlistItems
        .filter(item => item.mediaType === 'movie' || item.mediaType === 'tv')
        .map(item => ({ type: item.mediaType, id: item.tmdbId })),
      'From your watchlist'
    );
  }

  if (featured.length === 0 && history.length > 0) {
    try {
      const trending = await tmdb.getTrending('all', 'week');
      featured = await fillFeatured(
        (trending.results || trending)
          .filter(item => item.media_type === 'movie' || item.media_type === 'tv')
          .slice(0, HERO_LIMIT)
          .map(item => ({ type: item.media_type, id: item.id })),
        'Trending this week'
      );
    } catch {
      featured = [];
    }
  }

  // The hero's show is not repeated as the first Continue Watching tile.
  continuing = featured[0]?.kind === 'episode' ? episodes.slice(1) : episodes;
  if (featured[0]?.kind === 'episode') featured = episodes.slice(0, HERO_LIMIT);

  if (!history.length && !watchlistItems.length && !episodes.length) {
    featured = [];
    return introMarkup();
  }

  /* ---------- watchlist ---------- */
  const watchlistCards = [];
  for (const item of watchlistItems.slice(0, 16)) {
    const detail = await buildListItemDetail(item);

    watchlistCards.push(card({
      href: `#${detail.route}`,
      image: detail.poster,
      title: detail.title,
      sub: getListItemMetaLabel(detail),
      rating: detail.rating,
      shape: detail.isLandscape ? 'landscape' : 'portrait',
    }));
  }

  /* ---------- coming up ---------- */
  const today = localDay();
  const upcoming = watching
    .map(({ show }) => ({ show, episode: show.next_episode_to_air }))
    .filter(item => item.episode?.air_date >= today)
    .sort((a, b) => a.episode.air_date.localeCompare(b.episode.air_date));

  const upcomingCards = upcoming.slice(0, 14).map(({ show, episode }) => card({
    href: `#/show/${show.id}`,
    image: show.backdrop_path ? tmdb.IMG.backdropCard(show.backdrop_path) : null,
    title: show.name,
    sub: `${episodeCode(episode.season_number, episode.episode_number)} · ${
      episode.air_date === today ? 'Today' : relativeDay(`${episode.air_date}T12:00:00`)}`,
    badge: formatDate(`${episode.air_date}T12:00:00`),
    shape: 'landscape',
  })).join('');

  /* ---------- recently watched ---------- */
  const recentCards = [];
  for (const entry of history.slice(0, 16)) {
    const isEpisode = entry.mediaType === 'episode';
    const cached = await store.getCached(isEpisode ? entry.showTmdbId : entry.tmdbId, isEpisode ? 'tv' : 'movie');
    const display = await store.getHistoryEntryDisplay(entry, cached);

    const rating = await store.getRating(
      isEpisode ? entry.showTmdbId : entry.tmdbId,
      isEpisode ? 'tv' : 'movie',
      isEpisode ? entry.seasonNumber : null,
      isEpisode ? entry.episodeNumber : null
    );

    const poster = cached?.poster_path || entry.posterPath;

    recentCards.push(card({
      href: isEpisode
        ? `#/episode/${entry.showTmdbId}/${entry.seasonNumber}/${entry.episodeNumber}`
        : `#/movie/${entry.tmdbId}`,
      image: poster ? tmdb.IMG.posterCard(poster) : null,
      title: display.itemTitle,
      sub: `${display.detailLabel ? `${escapeHtml(display.detailLabel)} · ` : ''}${relativeDay(entry.watchedAt)}`,
      rating,
    }));
  }

  const week = history.filter(entry => isWithinDays(entry.watchedAt, 7));
  const weekMovies = week.filter(entry => entry.mediaType === 'movie').length;

  return `<div class="page home">
    ${heroMarkup(featured)}

    ${week.length ? `<p class="home-summary">This week: ${plural(week.length - weekMovies, 'episode')} and ${plural(weekMovies, 'movie')}.
      <a href="#/history">Open Diary</a></p>` : ''}

    ${continuing.length ? section({
      title: 'Continue Watching',
      link: '#/progress',
      linkLabel: 'See all',
      body: rail(continuing.map(continueTile).join('')),
    }) : ''}

    ${watchlistCards.length ? section({
      title: 'From Your Watchlist',
      link: '#/watchlist',
      linkLabel: 'See all',
      body: rail(watchlistCards.join('')),
    }) : ''}

    ${upcomingCards ? section({ title: 'Coming Up', body: rail(upcomingCards) }) : ''}

    ${recentCards.length ? section({
      title: 'Recently Watched',
      link: '#/history',
      linkLabel: 'See all',
      body: rail(recentCards.join('')),
    }) : ''}
  </div>`;
}

export async function init() {
  if (featured[0]?.backdrop) applyArtAccent(featured[0].backdrop);

  document.querySelector('.main .page')?.addEventListener('click', async event => {
    const button = event.target.closest('[data-act]');
    if (!button) return;

    const [group, index] = button.dataset.ref.split(':');
    const item = (group === 'hero' ? featured : continuing)[Number(index)];
    if (!item) return;

    if (button.dataset.act === 'watch') {
      if (item.kind !== 'episode') { openLog(item.media); return; }
      button.disabled = true;
      await recordWatch(item.media);
      return;
    }

    openMediaMenu(button, item.kind === 'episode'
      ? {
        item: item.media,
        watchlist: false,
        extra: [
          { label: 'Episode details', icon: 'play', href: item.href },
          { label: 'Go to series', icon: 'tv', href: `#/show/${item.show.id}` },
        ],
      }
      : { item: item.media });
  });
}
