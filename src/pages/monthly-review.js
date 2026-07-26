/* Monthly Review — a poster-driven wrap of one month of watching. */

import * as store from '../core/store.js';
import { navigate } from '../core/router.js';
import {
  escapeHtml,
  formatRuntimeLong,
  formatRuntimeSmart,
} from '../core/utils.js';
import {
  MONTH_NAMES,
  DOW_SHORT,
  titleKeyOf,
  isDated,
  collectTitles,
  loadArt,
  posterUrl,
  backdropUrl,
  runtimeMinutes,
  genreTally,
  ratingOf,
  ratingsInPeriod,
  average,
  heatLevel,
  dailyCounts,
  reviewStat,
  highlightCard,
  wallTile,
  rankedRow,
  splitBand,
  genreBarsHtml,
} from './review-shared.js';

let ctx = null; // render context shared with init()

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export async function render(params = {}) {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  // Months that actually have activity, newest first.
  const counts = {};
  for (const h of history) {
    if (!isDated(h)) continue;
    const ym = h.watchedAt.slice(0, 7);
    counts[ym] = (counts[ym] || 0) + 1;
  }
  const months = Object.keys(counts).sort().reverse();

  const requested = /^\d{4}-\d{2}$/.test(params.month || '') ? params.month : null;
  const month = requested
    || (counts[currentMonth()] ? currentMonth() : months[0])
    || currentMonth();

  const idx = months.indexOf(month);
  const newerMonth = idx > 0 ? months[idx - 1] : null;
  const olderMonth = idx >= 0 && idx < months.length - 1 ? months[idx + 1] : (idx === -1 ? months[0] : null);

  const watches = history.filter(h => isDated(h) && h.watchedAt.startsWith(month));
  ctx = { month, months, newerMonth, olderMonth, watches: [], art: null };

  const nav = `
    <div class="review-nav">
      <button class="review-nav__btn" id="rev-prev" title="Older month" ${olderMonth ? '' : 'disabled'}>‹</button>
      <button class="review-nav__btn" id="rev-next" title="Newer month" ${newerMonth ? '' : 'disabled'}>›</button>
      <h1 class="review-nav__title">${monthLabel(month)}</h1>
      <div class="review-nav__spacer"></div>
      <select class="form-select review-nav__select" id="rev-select" aria-label="Jump to month">
        ${months.map(m => `<option value="${m}" ${m === month ? 'selected' : ''}>${monthLabel(m)} · ${counts[m]}</option>`).join('')}
        ${months.length === 0 ? `<option value="${month}" selected>${monthLabel(month)}</option>` : ''}
      </select>
      <a class="btn btn--sm btn--ghost" href="#/yearly-review/${month.slice(0, 4)}">${month.slice(0, 4)} wrap →</a>
    </div>`;

  if (watches.length === 0) {
    return `<div class="page review">${nav}
      <div class="empty-state">
        <div class="empty-state__icon">🎬</div>
        <div class="empty-state__title">Nothing watched in ${monthLabel(month)}</div>
        <div class="empty-state__text">Pick another month above — or go watch something great.</div>
      </div>
    </div>`;
  }

  /* ---------- shape the data ---------- */

  const movieWatches = watches.filter(h => h.mediaType === 'movie');
  const epWatches = watches.filter(h => h.mediaType === 'episode');
  const titles = collectTitles(watches);
  const art = await loadArt(titles);
  ctx.watches = watches;
  ctx.art = art;

  const rt = runtimeMinutes(watches, art);
  const rtLong = formatRuntimeLong(rt.total);
  const movies = titles.filter(t => t.type === 'movie');
  const shows = titles.filter(t => t.type === 'tv');

  // First-ever watches (discoveries): earliest watch across all history falls in this month.
  const firstSeen = new Map();
  for (const h of history) {
    const k = titleKeyOf(h);
    const at = h.watchedAt || '';
    if (!firstSeen.has(k) || at < firstSeen.get(k)) firstSeen.set(k, at);
  }
  const discoveries = titles.filter(t => (firstSeen.get(t.key) || '').startsWith(month));

  // Highlights
  const mostWatched = [...titles].sort((a, b) => b.plays - a.plays)[0];
  const rated = titles
    .map(t => ({ t, r: ratingOf(ratings, t.key) }))
    .filter(x => x.r)
    .sort((a, b) => b.r - a.r);
  const bestRated = rated[0] || null;

  const days = dailyCounts(watches);
  const biggestDayKey = Object.keys(days).sort((a, b) => days[b] - days[a])[0];
  const biggestDay = biggestDayKey
    ? { key: biggestDayKey, count: days[biggestDayKey] }
    : null;

  const monthRatings = ratingsInPeriod(ratings, month);
  const avgRating = average(monthRatings);

  // Hero backdrop: most-played title that has one.
  const heroTitle = [...titles]
    .sort((a, b) => b.plays - a.plays)
    .find(t => backdropUrl(art.get(t.key)));
  const heroBg = heroTitle ? backdropUrl(art.get(heroTitle.key)) : null;

  /* ---------- calendar ---------- */

  const [yy, mm] = month.split('-').map(Number);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const firstDow = (new Date(Date.UTC(yy, mm - 1, 1)).getUTCDay() + 6) % 7; // Mon = 0
  const cells = [];
  for (let i = 0; i < firstDow; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${month}-${String(d).padStart(2, '0')}`;
    cells.push({ d, key, count: days[key] || 0 });
  }

  const calendar = `<div class="cal">
    <div class="cal__grid">
      ${DOW_SHORT.map(d => `<div class="cal__dow">${d}</div>`).join('')}
      ${cells.map(c => c
        ? `<div class="cal__day cal__day--l${heatLevel(c.count)} ${c.count ? 'cal__day--active' : ''}" ${c.count ? `data-day="${c.key}" role="button" tabindex="0"` : ''} title="${c.key} · ${c.count} watch${c.count === 1 ? '' : 'es'}">${c.d}</div>`
        : '<div class="cal__day cal__day--empty"></div>'
      ).join('')}
    </div>
    <div id="day-detail" class="day-detail"></div>
  </div>`;

  /* ---------- top lists ---------- */

  const topMovies = [...movies].sort((a, b) => b.plays - a.plays).slice(0, 8);
  const topShows = [...shows].sort((a, b) => b.plays - a.plays).slice(0, 8);

  const rowFor = (t, i) => rankedRow({
    rank: i + 1,
    href: t.type === 'movie' ? `#/movie/${t.id}` : `#/show/${t.id}`,
    poster: posterUrl(art.get(t.key)),
    title: t.title,
    sub: ratingOf(ratings, t.key) ? `★ ${ratingOf(ratings, t.key)}` : '',
    count: t.type === 'movie' ? `×${t.plays}` : `${t.plays} ep${t.plays === 1 ? '' : 's'}`,
  });

  /* ---------- poster wall ---------- */

  const wall = [...titles]
    .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title))
    .map(t => wallTile({
      href: t.type === 'movie' ? `#/movie/${t.id}` : `#/show/${t.id}`,
      poster: posterUrl(art.get(t.key)),
      title: t.title,
      badge: t.type === 'movie'
        ? (t.plays > 1 ? `×${t.plays}` : '')
        : `${t.plays} ep${t.plays === 1 ? '' : 's'}`,
      rating: ratingOf(ratings, t.key),
    }))
    .join('');

  const genres = genreTally(watches, art);

  /* ---------- page ---------- */

  return `<div class="page review">
    ${nav}

    <section class="review-hero" aria-label="Month summary">
      ${heroBg ? `<div class="review-hero__bg" style="background-image:url('${heroBg}')"></div>` : ''}
      <div class="review-hero__scrim"></div>
      <div class="review-hero__content">
        <div class="review-hero__kicker">Monthly wrap</div>
        <div class="review-hero__stats">
          ${reviewStat(watches.length, 'Watches')}
          ${reviewStat(`${formatRuntimeLong(rt.total).hours}h`, 'Watch time', `${rtLong.days} days · ${formatRuntimeSmart(rt.total)}`)}
          ${reviewStat(movies.length, 'Movies', `${movieWatches.length} plays`)}
          ${reviewStat(shows.length, 'Shows', `${epWatches.length} episodes`)}
          ${avgRating ? reviewStat(`★ ${avgRating.toFixed(1)}`, 'Avg rating', `${monthRatings.length} rated`) : ''}
        </div>
        ${heroTitle ? `<div class="review-hero__note">Backdrop · ${escapeHtml(heroTitle.title)}</div>` : ''}
      </div>
    </section>

    <div class="review-highlights">
      ${mostWatched ? highlightCard({
        label: 'Most watched',
        title: escapeHtml(mostWatched.title),
        sub: mostWatched.type === 'movie' ? `${mostWatched.plays} play${mostWatched.plays === 1 ? '' : 's'}` : `${mostWatched.plays} episodes`,
        poster: posterUrl(art.get(mostWatched.key)),
        href: mostWatched.type === 'movie' ? `#/movie/${mostWatched.id}` : `#/show/${mostWatched.id}`,
      }) : ''}
      ${bestRated ? highlightCard({
        label: 'Highest rated',
        title: escapeHtml(bestRated.t.title),
        sub: `★ ${bestRated.r} · your rating`,
        poster: posterUrl(art.get(bestRated.t.key)),
        href: bestRated.t.type === 'movie' ? `#/movie/${bestRated.t.id}` : `#/show/${bestRated.t.id}`,
      }) : ''}
      ${biggestDay ? highlightCard({
        label: 'Biggest day',
        title: new Date(biggestDay.key + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }),
        sub: `${biggestDay.count} watches in one day`,
        big: '🔥',
      }) : ''}
      ${highlightCard({
        label: 'New discoveries',
        title: `${discoveries.length} first-time title${discoveries.length === 1 ? '' : 's'}`,
        sub: `${titles.length - discoveries.length} returning`,
        big: '✦',
      })}
    </div>

    <div class="section">
      <div class="section__header">
        <div class="section__title">Daily rhythm</div>
        <span class="section__count">click a day for details</span>
      </div>
      ${calendar}
    </div>

    <div class="section">
      <div class="section__header">
        <div class="section__title">Everything watched</div>
        <span class="section__count">${titles.length} titles</span>
      </div>
      <div class="poster-wall">${wall}</div>
    </div>

    <div class="review-grid-2">
      <div class="section">
        <div class="section__header"><div class="section__title">Top movies</div><span class="section__count">${movies.length}</span></div>
        ${topMovies.length ? topMovies.map(rowFor).join('') : '<div class="review-none">No movies this month.</div>'}
      </div>
      <div class="section">
        <div class="section__header"><div class="section__title">Top shows</div><span class="section__count">${shows.length}</span></div>
        ${topShows.length ? topShows.map(rowFor).join('') : '<div class="review-none">No shows this month.</div>'}
      </div>
    </div>

    ${genres.length ? `<div class="section">
      <div class="section__header"><div class="section__title">Genres of the month</div></div>
      ${genreBarsHtml(genres, watches.length)}
    </div>` : ''}

    <div class="section">
      <div class="section__header"><div class="section__title">Movies vs TV</div></div>
      ${splitBand(rt.movie, rt.tv, `${movieWatches.length} plays`, `${epWatches.length} episodes`)}
    </div>
  </div>`;
}

/* ---------- interactions ---------- */

function renderDayDetail(dayKey) {
  const slot = document.getElementById('day-detail');
  if (!slot || !ctx?.art) return;

  const items = ctx.watches
    .filter(h => h.watchedAt?.startsWith(dayKey))
    .sort((a, b) => (a.watchedAt || '').localeCompare(b.watchedAt || ''));

  if (!items.length) { slot.innerHTML = ''; return; }

  const label = new Date(dayKey + 'T00:00:00')
    .toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  slot.innerHTML = `
    <div class="day-detail__head">
      <strong>${label}</strong>
      <span>${items.length} watch${items.length === 1 ? '' : 'es'}</span>
      <button class="day-detail__close" id="day-detail-close" title="Close">✕</button>
    </div>
    ${items.map(h => {
      const isEp = h.mediaType === 'episode';
      const key = titleKeyOf(h);
      const poster = posterUrl(ctx.art.get(key));
      const href = isEp
        ? `#/episode/${h.showTmdbId}/${h.seasonNumber}/${h.episodeNumber}`
        : `#/movie/${h.tmdbId}`;
      const title = isEp
        ? `${escapeHtml(h.showTitle || '')} · ${h.seasonNumber}x${String(h.episodeNumber).padStart(2, '0')}${h.title ? ' ' + escapeHtml(h.title) : ''}`
        : escapeHtml(h.title || '');
      const time = h.watchedAt?.length > 10
        ? new Date(h.watchedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        : '';
      return `<a class="media-row" href="${href}">
        <span class="media-row__poster">${poster ? `<img src="${poster}" alt="" loading="lazy">` : ''}</span>
        <span class="media-row__info">
          <span class="media-row__title">${title}</span>
          <span class="media-row__meta"><span class="badge badge--${isEp ? 'tv' : 'movie'}">${isEp ? 'EPISODE' : 'MOVIE'}</span></span>
        </span>
        <span class="media-row__date">${time}</span>
      </a>`;
    }).join('')}`;

  document.getElementById('day-detail-close')?.addEventListener('click', () => {
    slot.innerHTML = '';
    document.querySelectorAll('.cal__day.selected').forEach(el => el.classList.remove('selected'));
  });

  slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

export function init() {
  if (!ctx) return;

  document.getElementById('rev-select')?.addEventListener('change', e => {
    navigate(`/monthly-review/${e.target.value}`);
  });
  document.getElementById('rev-prev')?.addEventListener('click', () => {
    if (ctx.olderMonth) navigate(`/monthly-review/${ctx.olderMonth}`);
  });
  document.getElementById('rev-next')?.addEventListener('click', () => {
    if (ctx.newerMonth) navigate(`/monthly-review/${ctx.newerMonth}`);
  });

  const activate = el => {
    document.querySelectorAll('.cal__day.selected').forEach(x => x.classList.remove('selected'));
    el.classList.add('selected');
    renderDayDetail(el.dataset.day);
  };

  document.querySelectorAll('.cal__day--active').forEach(el => {
    el.addEventListener('click', () => activate(el));
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(el); }
    });
  });
}
