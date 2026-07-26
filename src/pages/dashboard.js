import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatRuntimeSmart, getYear, escapeHtml,
  isWithinDays, relativeDay, plural, greeting, episodeCode,
} from '../core/utils.js';
import { buildListItemDetail, getListItemMetaLabel } from '../core/list-items.js';
import { card, rail, section, emptyState, stat, meter } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { applyArtAccent } from '../core/palette.js';
import { showToast } from '../ui/toast.js';
import { refreshRoute } from '../core/router.js';

const GENRE_COLOURS = {
  Action: '#ef4444', Adventure: '#f97316', Animation: '#38bdf8', Comedy: '#22c55e',
  Crime: '#64748b', Documentary: '#a16207', Drama: '#a855f7', Family: '#06b6d4',
  Fantasy: '#8b5cf6', History: '#84cc16', Horror: '#dc2626', Music: '#ec4899',
  Mystery: '#6366f1', Romance: '#f472b6', 'Science Fiction': '#0ea5e9',
  Thriller: '#f59e0b', War: '#78716c', Western: '#b45309', Kids: '#14b8a6',
  Reality: '#fb7185', 'Sci-Fi & Fantasy': '#8b5cf6', 'Action & Adventure': '#ef4444',
  'War & Politics': '#78716c', Talk: '#94a3b8', News: '#94a3b8', Soap: '#f472b6',
};

const colourFor = name => GENRE_COLOURS[name] || '#7c8794';

function runtimeOf(entry, cached) {
  if (entry.mediaType === 'movie') return Number(cached?.runtime) || 120;
  const hint = Array.isArray(cached?.episode_run_time)
    ? cached.episode_run_time.find(value => Number(value) > 0)
    : null;
  return Number(hint) || 45;
}

/* ---------- up next ---------- */

async function buildUpNext(progressMap, history) {
  const candidates = [];

  for (const [showId, entry] of Object.entries(progressMap)) {
    if (entry.status !== 'watching') continue;

    const id = parseInt(showId, 10);
    let show = await store.getCached(id, 'tv');

    if (!show || await store.isCacheStale(id, 'tv', 24 * 60 * 60 * 1000)) {
      try {
        show = await tmdb.getTV(id);
        await store.setCache(id, 'tv', show);
      } catch {
        if (!show) continue;
      }
    }

    const watched = await store.getShowWatchedEpisodes(id);
    const totalEpisodes = show.number_of_episodes || 0;
    const complete = totalEpisodes > 0 && watched.length > 0 && watched.length % totalEpisodes === 0;

    const lastByTime = history.find(row => row.showTmdbId == id && row.mediaType === 'episode');
    const lastTime = lastByTime ? new Date(lastByTime.watchedAt).getTime() : 0;

    let next = null;

    if (watched.length === 0) {
      next = { sn: 1, en: 1 };
    } else if (lastByTime?.seasonNumber != null && lastByTime?.episodeNumber != null) {
      const currentSeason = show.seasons?.find(item => item.season_number === lastByTime.seasonNumber);

      if (currentSeason && lastByTime.episodeNumber < currentSeason.episode_count) {
        next = { sn: lastByTime.seasonNumber, en: lastByTime.episodeNumber + 1 };
      } else {
        const following = show.seasons?.find(item =>
          item.season_number === lastByTime.seasonNumber + 1 && item.episode_count > 0);
        if (following) next = { sn: following.season_number, en: 1 };
      }
    }

    // Finished the run? Offer a rewatch from the top.
    if (!next && watched.length > 0) next = { sn: 1, en: 1 };
    if (!next) continue;

    candidates.push({
      show,
      ...next,
      complete,
      lastTime,
      watchedCount: watched.length,
      totalEpisodes,
    });
  }

  candidates.sort((a, b) =>
    (a.complete === b.complete ? 0 : a.complete ? 1 : -1) || b.lastTime - a.lastTime);

  const top = candidates.slice(0, 6);

  await Promise.all(top.map(async item => {
    try {
      const season = await tmdb.getSeason(item.show.id, item.sn);
      const episode = season.episodes?.find(row => row.episode_number === item.en);

      item.episodeName = episode?.name || '';
      item.still = episode?.still_path ? tmdb.IMG.still(episode.still_path, 'original') : '';
      item.overview = episode?.overview || '';
      item.episodeId = episode?.id || 0;
      item.stillPath = episode?.still_path || '';
    } catch {
      item.episodeName = '';
    }
  }));

  return top;
}

export async function render() {
  const [history, progressMap, lists] = await Promise.all([
    store.getHistory(),
    store.getAllProgress(),
    store.getLists(),
  ]);

  if (history.length === 0) {
    return `<div class="page"><div class="main" style="padding-top:60px">${emptyState({
      title: 'Your projection room is empty',
      iconName: 'film',
      text: 'Search for a film or show with <kbd class="kbd">Ctrl K</kbd>, browse Discover, ' +
        'or bring your history over from Trakt, IMDb or Letterboxd.',
      action: `<div class="btn-row" style="justify-content:center;margin-top:8px">
        <a class="btn btn--primary btn--lg" href="#/discover">${icon('compass')} Explore Discover</a>
        <a class="btn btn--lg" href="#/settings">${icon('upload')} Import my history</a>
      </div>`,
    })}</div></div>`;
  }

  const watchlist = lists.find(list => list.isDefault);
  const movieWatches = history.filter(entry => entry.mediaType === 'movie');
  const episodeWatches = history.filter(entry => entry.mediaType === 'episode');

  let movieMinutes = 0;
  for (const entry of movieWatches) {
    const cached = await store.getCached(entry.tmdbId, 'movie');
    movieMinutes += runtimeOf(entry, cached);
  }

  let episodeMinutes = 0;
  for (const entry of episodeWatches) {
    const cached = await store.getCached(entry.showTmdbId, 'tv');
    episodeMinutes += runtimeOf(entry, cached);
  }

  const upNext = await buildUpNext(progressMap, history);

  /* ---------- marquee ---------- */
  const marqueeItems = upNext
    .filter(item => item.still || item.show.backdrop_path)
    .slice(0, 5);

  const marquee = marqueeItems.length > 0 ? `
    <div class="marquee" data-marquee>
      ${marqueeItems.map((item, index) => `
        <div class="marquee__slide ${index === 0 ? 'is-live' : ''}"
             style="background-image:url('${item.still || tmdb.IMG.backdropFull(item.show.backdrop_path)}')"></div>`).join('')}
      <div class="marquee__scrim"></div>
      <div class="marquee__inner">
        ${marqueeItems.map((item, index) => `
          <div data-marquee-pane ${index === 0 ? '' : 'hidden'}>
            <div class="kicker marquee__kicker">${item.complete ? 'Ready for a rewatch' : 'Continue watching'}</div>
            <h1 class="marquee__title">${escapeHtml(item.show.name)}</h1>
            <p class="marquee__sub">
              <b>${episodeCode(item.sn, item.en)}</b>
              ${item.episodeName ? ` · ${escapeHtml(item.episodeName)}` : ''}
              ${item.totalEpisodes ? ` · ${item.watchedCount}/${item.totalEpisodes} watched` : ''}
            </p>
            <div class="btn-row">
              <a class="btn btn--primary btn--lg" href="#/episode/${item.show.id}/${item.sn}/${item.en}">
                ${icon('play')} Open episode
              </a>
              <button class="btn btn--lg" data-quick-log="${item.show.id}|${item.sn}|${item.en}">
                ${icon('check')} Mark watched
              </button>
              <a class="btn btn--lg btn--ghost" href="#/show/${item.show.id}">Series page</a>
            </div>
          </div>`).join('')}
        <div class="marquee__dots">
          ${marqueeItems.map((_, index) =>
            `<button type="button" class="marquee__dot ${index === 0 ? 'is-live' : ''}"
                     aria-label="Slide ${index + 1}"></button>`).join('')}
        </div>
      </div>
    </div>` : '';

  /* ---------- headline numbers ---------- */
  const last7 = history.filter(entry => isWithinDays(entry.watchedAt, 7));
  const last30 = history.filter(entry => isWithinDays(entry.watchedAt, 30));

  let last30Minutes = 0;
  for (const entry of last30) {
    const cached = entry.mediaType === 'movie'
      ? await store.getCached(entry.tmdbId, 'movie')
      : await store.getCached(entry.showTmdbId, 'tv');
    last30Minutes += runtimeOf(entry, cached);
  }

  const stats = `
    <div class="stat-grid">
      ${stat({
        label: 'Total screen time',
        value: formatRuntimeSmart(movieMinutes + episodeMinutes),
        sub: `${plural(history.length, 'play')} logged all time`,
        tone: 'accent',
      })}
      ${stat({
        label: 'Films',
        value: formatRuntimeSmart(movieMinutes),
        sub: `${new Set(movieWatches.map(entry => entry.tmdbId)).size} unique · ${plural(movieWatches.length, 'play')}`,
        tone: 'sky',
      })}
      ${stat({
        label: 'Television',
        value: formatRuntimeSmart(episodeMinutes),
        sub: `${plural(episodeWatches.length, 'episode')} across ${new Set(episodeWatches.map(e => e.showTmdbId).filter(Boolean)).size} shows`,
        tone: 'iris',
      })}
      ${stat({
        label: 'Last 7 days',
        count: last7.length,
        value: last7.length,
        sub: `${formatRuntime(last30Minutes)} in the last 30 days`,
        tone: 'mint',
      })}
    </div>`;

  /* ---------- up next cards ---------- */
  const upNextCards = upNext.map(item => `
    <article class="up-next" data-reveal>
      <a class="up-next__still" href="#/episode/${item.show.id}/${item.sn}/${item.en}">
        ${item.still || item.show.backdrop_path
          ? `<img src="${item.still || tmdb.IMG.backdropCard(item.show.backdrop_path)}" alt="" loading="lazy">`
          : `<div class="noart">${escapeHtml(item.show.name)}</div>`}
      </a>
      <div class="up-next__body">
        <a class="up-next__show" href="#/show/${item.show.id}">${escapeHtml(item.show.name)}</a>
        <span class="up-next__code">${episodeCode(item.sn, item.en)}</span>
        <a class="up-next__ep" href="#/episode/${item.show.id}/${item.sn}/${item.en}">
          ${escapeHtml(item.episodeName || `Episode ${item.en}`)}
        </a>
        ${item.totalEpisodes ? meter(Math.round((item.watchedCount / item.totalEpisodes) * 100), { tone: 'mint', slim: true }) : ''}
        <div class="up-next__foot">
          <button class="btn btn--sm btn--primary" data-quick-log="${item.show.id}|${item.sn}|${item.en}">
            ${icon('check')} Watched
          </button>
          <span class="muted" style="font-size:12px">
            ${item.totalEpisodes ? `${item.watchedCount}/${item.totalEpisodes} episodes` : ''}
          </span>
        </div>
      </div>
    </article>`).join('');

  /* ---------- upcoming ---------- */
  const upcoming = [];
  for (const [showId, entry] of Object.entries(progressMap)) {
    if (entry.status !== 'watching') continue;

    const show = await store.getCached(parseInt(showId, 10), 'tv');
    const next = show?.next_episode_to_air;

    if (next && new Date(next.air_date) > new Date()) upcoming.push({ show, episode: next });
  }
  upcoming.sort((a, b) => new Date(a.episode.air_date) - new Date(b.episode.air_date));

  const upcomingCards = upcoming.slice(0, 14).map(item => card({
    href: `#/show/${item.show.id}`,
    image: item.show.backdrop_path ? tmdb.IMG.backdropCard(item.show.backdrop_path) : null,
    title: item.show.name,
    sub: `${episodeCode(item.episode.season_number, item.episode.episode_number)} · ${relativeDay(item.episode.air_date)}`,
    badge: formatDate(item.episode.air_date),
    shape: 'landscape',
  })).join('');

  /* ---------- watchlist ---------- */
  const watchlistCards = [];
  for (const item of (watchlist?.items || []).slice(0, 16)) {
    const detail = await buildListItemDetail(item);

    watchlistCards.push(card({
      href: `#${detail.route}`,
      image: detail.poster,
      title: detail.title,
      sub: getListItemMetaLabel(detail),
      rating: detail.rating,
      shape: detail.isLandscape ? 'landscape' : 'portrait',
      hover: true,
    }));
  }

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

    const image = isEpisode
      ? (entry.stillPath ? tmdb.IMG.stillCard(entry.stillPath)
        : cached?.poster_path ? tmdb.IMG.posterCard(cached.poster_path) : null)
      : (cached?.poster_path ? tmdb.IMG.posterCard(cached.poster_path)
        : entry.posterPath ? tmdb.IMG.posterCard(entry.posterPath) : null);

    recentCards.push(card({
      href: isEpisode
        ? `#/episode/${entry.showTmdbId}/${entry.seasonNumber}/${entry.episodeNumber}`
        : `#/movie/${entry.tmdbId}`,
      image,
      title: display.itemTitle,
      sub: `${display.detailLabel ? `${escapeHtml(display.detailLabel)} · ` : ''}${relativeDay(entry.watchedAt)}`,
      rating,
      shape: isEpisode && entry.stillPath ? 'landscape' : 'portrait',
      hover: true,
    }));
  }

  /* ---------- 30-day rhythm + genres ---------- */
  const daily = [];
  for (let offset = 29; offset >= 0; offset--) {
    const day = new Date();
    day.setDate(day.getDate() - offset);

    const key = day.toISOString().slice(0, 10);
    const rows = history.filter(entry => entry.watchedAt?.slice(0, 10) === key);

    let minutes = 0;
    for (const entry of rows) {
      const cached = entry.mediaType === 'movie'
        ? await store.getCached(entry.tmdbId, 'movie')
        : await store.getCached(entry.showTmdbId, 'tv');
      minutes += runtimeOf(entry, cached);
    }

    daily.push({
      key,
      minutes,
      movies: rows.filter(entry => entry.mediaType === 'movie').length,
      episodes: rows.filter(entry => entry.mediaType === 'episode').length,
      label: day.toLocaleDateString('en-US', { day: 'numeric' }),
    });
  }

  const peak = Math.max(...daily.map(day => day.minutes), 1);

  const genreTally = {};
  for (const entry of last30) {
    const cached = entry.mediaType === 'episode'
      ? await store.getCached(entry.showTmdbId, 'tv')
      : await store.getCached(entry.tmdbId, 'movie');

    for (const genre of cached?.genres || []) {
      genreTally[genre.name] = (genreTally[genre.name] || 0) + 1;
    }
  }

  const genres = Object.entries(genreTally)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const genreMax = genres[0]?.count || 1;

  /* ---------- trending ---------- */
  let trendingCards = '';
  try {
    const trending = await tmdb.getTrending('all', 'week');

    trendingCards = trending
      .filter(item => item.media_type !== 'person' && item.poster_path)
      .slice(0, 16)
      .map(item => card({
        href: item.media_type === 'movie' ? `#/movie/${item.id}` : `#/show/${item.id}`,
        image: tmdb.IMG.posterCard(item.poster_path),
        title: item.title || item.name,
        sub: `${getYear(item.release_date || item.first_air_date)} · ★ ${item.vote_average?.toFixed(1) || '—'}`,
        blurb: item.overview,
        hover: true,
      })).join('');
  } catch { /* offline is fine, the shelf just disappears */ }

  return `<div class="page">
    ${marquee}

    <div class="greeting" data-reveal>
      <div class="greeting__hi">${greeting()}.</div>
      <div class="greeting__line">
        ${last7.length > 0
          ? `You logged <b>${plural(last7.length, 'watch', 'watches')}</b> this week —
             ${plural(last7.filter(e => e.mediaType === 'movie').length, 'film')} and
             ${plural(last7.filter(e => e.mediaType === 'episode').length, 'episode')}.`
          : 'Nothing logged this week yet. Something is waiting below.'}
      </div>
    </div>

    ${stats}

    ${upNextCards ? section({
      title: 'Continue watching',
      count: upNext.length,
      link: '#/progress',
      linkLabel: 'All progress',
      body: `<div class="grid grid--upnext">${upNextCards}</div>`,
    }) : ''}

    ${upcomingCards ? section({
      title: 'Coming soon',
      count: upcoming.length,
      body: rail(upcomingCards),
    }) : ''}

    ${watchlistCards.length ? section({
      title: 'From your watchlist',
      count: watchlist.items.length,
      link: `#/lists/${watchlist.id}`,
      body: rail(watchlistCards.join('')),
    }) : ''}

    ${section({
      title: 'Recently watched',
      link: '#/history',
      body: rail(recentCards.join('')),
    })}

    <section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">The last 30 days</h2>
        <span class="muted" style="font-size:13px">
          ${formatRuntime(last30Minutes)} ·
          ${plural(last30.filter(e => e.mediaType === 'movie').length, 'film')} ·
          ${plural(last30.filter(e => e.mediaType === 'episode').length, 'episode')}
        </span>
      </div>

      <div class="two-col">
        <div class="panel">
          <div class="panel__title">Daily rhythm</div>
          <div class="bars">
            ${daily.map((day, index) => `
              <div class="bars__c ${day.minutes === 0 ? 'bars__c--empty' : ''}"
                   style="height:${day.minutes > 0 ? Math.max(5, (day.minutes / peak) * 100) : 3}%;animation-delay:${index * 14}ms"
                   data-tip="${day.key}&#10;${formatRuntime(day.minutes)}&#10;${day.movies} films · ${day.episodes} episodes"></div>`).join('')}
          </div>
          <div class="bars__x">
            ${daily.map((day, index) => `<span>${index % 5 === 0 || index === 29 ? day.label : ''}</span>`).join('')}
          </div>
        </div>

        <div class="panel">
          <div class="panel__title">What you reached for</div>
          ${genres.length ? `<div class="genre-bars">
            ${genres.map(genre => `
              <div class="genre">
                <span class="genre__l clamp-1">${escapeHtml(genre.name)}</span>
                <span class="genre__t">
                  <span class="genre__f" style="width:${(genre.count / genreMax) * 100}%;background:${colourFor(genre.name)}">
                    ${genre.count}
                  </span>
                </span>
                <span class="genre__p">${Math.round((genre.count / last30.length) * 100)}%</span>
              </div>`).join('')}
          </div>` : '<p class="muted">No genre data for the last 30 days yet.</p>'}
        </div>
      </div>
    </section>

    ${trendingCards ? section({
      title: 'Trending this week',
      link: '#/discover',
      linkLabel: 'Discover more',
      body: rail(trendingCards),
    }) : ''}
  </div>`;
}

export async function init() {
  // Tint the whole dashboard with the first marquee slide's palette.
  const slide = document.querySelector('.marquee__slide.is-live');
  const source = slide?.style.backgroundImage?.match(/url\(['"]?(.+?)['"]?\)/)?.[1];
  if (source) applyArtAccent(source);

  document.querySelectorAll('[data-quick-log]').forEach(button => {
    button.addEventListener('click', async event => {
      event.preventDefault();

      const [showId, seasonNumber, episodeNumber] = button.dataset.quickLog.split('|').map(Number);
      const show = await store.getCached(showId, 'tv');

      await store.addWatch({
        tmdbId: 0,
        mediaType: 'episode',
        showTmdbId: showId,
        showTitle: show?.name || '',
        seasonNumber,
        episodeNumber,
        title: '',
        posterPath: show?.poster_path || '',
      });

      showToast(`${episodeCode(seasonNumber, episodeNumber)} logged`, 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });
}
