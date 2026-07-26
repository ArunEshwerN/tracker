/* Yearly Review — your year in film, poster-first. */

import * as store from '../core/store.js';
import { navigate } from '../core/router.js';
import {
  escapeHtml,
  formatRuntimeLong,
} from '../core/utils.js';
import {
  MONTH_NAMES,
  MONTH_SHORT,
  DOW_SHORT,
  titleKeyOf,
  isDated,
  collectTitles,
  loadArt,
  posterUrl,
  runtimeMinutes,
  genreTally,
  ratingOf,
  ratingsInPeriod,
  average,
  heatLevel,
  dailyCounts,
  longestStreak,
  weekdayHistogram,
  reviewStat,
  highlightCard,
  wallTile,
  rankedRow,
  splitBand,
  genreBarsHtml,
  reviewSubstat,
} from './review-shared.js';

let ctx = null;

export async function render(params = {}) {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  const counts = {};
  for (const h of history) {
    if (!isDated(h)) continue;
    const y = h.watchedAt.slice(0, 4);
    if (/^\d{4}$/.test(y)) counts[y] = (counts[y] || 0) + 1;
  }
  const years = Object.keys(counts).sort().reverse();

  const nowYear = String(new Date().getFullYear());
  const requested = /^\d{4}$/.test(params.year || '') ? params.year : null;
  const year = requested || (counts[nowYear] ? nowYear : years[0]) || nowYear;

  const idx = years.indexOf(year);
  const newerYear = idx > 0 ? years[idx - 1] : null;
  const olderYear = idx >= 0 && idx < years.length - 1 ? years[idx + 1] : (idx === -1 ? years[0] : null);
  ctx = { year, newerYear, olderYear };

  const nav = `
    <div class="review-nav">
      <button class="review-nav__btn" id="rev-prev" title="Older year" ${olderYear ? '' : 'disabled'}>‹</button>
      <button class="review-nav__btn" id="rev-next" title="Newer year" ${newerYear ? '' : 'disabled'}>›</button>
      <div class="review-nav__spacer"></div>
      <select class="form-select review-nav__select" id="rev-select" aria-label="Jump to year">
        ${years.map(y => `<option value="${y}" ${y === year ? 'selected' : ''}>${y} · ${counts[y]}</option>`).join('')}
        ${years.length === 0 ? `<option value="${year}" selected>${year}</option>` : ''}
      </select>
      <a class="btn btn--sm btn--ghost" href="#/monthly-review">Monthly wraps →</a>
    </div>`;

  const watches = history.filter(h => isDated(h) && h.watchedAt.startsWith(year));

  if (watches.length === 0) {
    return `<div class="page review">${nav}
      <div class="empty-state">
        <div class="empty-state__icon">🏆</div>
        <div class="empty-state__title">No activity in ${year}</div>
        <div class="empty-state__text">Pick another year above.</div>
      </div>
    </div>`;
  }

  /* ---------- shape ---------- */

  const movieWatches = watches.filter(h => h.mediaType === 'movie');
  const epWatches = watches.filter(h => h.mediaType === 'episode');
  const titles = collectTitles(watches);
  const art = await loadArt(titles);

  const movies = titles.filter(t => t.type === 'movie');
  const shows = titles.filter(t => t.type === 'tv');
  const rt = runtimeMinutes(watches, art);
  const rtLong = formatRuntimeLong(rt.total);

  const yearRatings = ratingsInPeriod(ratings, year);
  const avgRating = average(yearRatings);

  /* ---------- hero mosaic ---------- */

  const mosaic = [...titles]
    .sort((a, b) => b.plays - a.plays)
    .map(t => posterUrl(art.get(t.key)))
    .filter(Boolean)
    .slice(0, 12);

  /* ---------- monthly rhythm ---------- */

  const byMonth = Array.from({ length: 12 }, () => 0);
  for (const h of watches) {
    const m = parseInt(h.watchedAt?.slice(5, 7), 10);
    if (m >= 1 && m <= 12) byMonth[m - 1] += 1;
  }
  const maxMonth = Math.max(...byMonth, 1);
  const peakMonth = byMonth.indexOf(Math.max(...byMonth));

  const monthBars = `<div class="month-bars">${byMonth.map((n, i) => {
    const mKey = `${year}-${String(i + 1).padStart(2, '0')}`;
    const h = n > 0 ? Math.max((n / maxMonth) * 100, 5) : 3;
    return `<button class="month-bar ${n === 0 ? 'month-bar--empty' : ''} ${i === peakMonth && n > 0 ? 'month-bar--peak' : ''}"
      data-month="${mKey}" ${n === 0 ? 'disabled' : ''} title="${MONTH_NAMES[i]} · ${n} watches">
      <span class="month-bar__n">${n || ''}</span>
      <span class="month-bar__fill" style="height:${h}%;animation-delay:${i * 30}ms"></span>
      <span class="month-bar__l">${MONTH_SHORT[i]}</span>
    </button>`;
  }).join('')}</div>`;

  /* ---------- activity heatmap ---------- */

  const days = dailyCounts(watches);
  const jan1 = new Date(Date.UTC(+year, 0, 1));
  const dec31 = new Date(Date.UTC(+year, 11, 31));
  const weeks = [];
  let week = new Array((jan1.getUTCDay() + 6) % 7).fill(null);

  for (let d = new Date(jan1); d <= dec31; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    week.push({ key, count: days[key] || 0, month: d.getUTCMonth() });
    if (week.length === 7) { weeks.push(week); week = []; }
  }
  if (week.length) weeks.push(week);

  // Month labels aligned over week columns (13px cell + 3px gap = 16px)
  const monthSpans = [];
  for (const w of weeks) {
    const m = w.find(Boolean)?.month;
    const last = monthSpans[monthSpans.length - 1];
    if (last && last.m === m) last.n += 1;
    else monthSpans.push({ m, n: 1 });
  }

  const heatmap = `<div class="heatmap-frame">
    <div class="heatmap-dows">${DOW_SHORT.map((d, i) => `<span>${i % 2 === 0 ? d : ''}</span>`).join('')}</div>
    <div class="heatmap-scroll">
      <div class="heatmap-months">${monthSpans.map(s => `<span style="width:${s.n * 16}px;flex-shrink:0">${s.n >= 2 ? MONTH_SHORT[s.m] : ''}</span>`).join('')}</div>
      <div class="heatmap">
        ${weeks.map(w => `<div class="heatmap__week">${
          [...w, ...new Array(7 - w.length).fill(null)].map(c => c
            ? `<div class="heatmap__day heatmap__day--${heatLevel(c.count)}" title="${c.key} · ${c.count} watches"></div>`
            : '<div class="heatmap__day" style="visibility:hidden"></div>'
          ).join('')
        }</div>`).join('')}
      </div>
    </div>
  </div>
  <div class="heatmap-legend">Less ${[0, 1, 2, 3, 4, 5].map(l => `<div class="heatmap__day heatmap__day--${l}"></div>`).join('')} More</div>`;

  /* ---------- streaks & patterns ---------- */

  const activeDays = Object.keys(days).length;
  const streak = longestStreak(Object.keys(days));
  const biggestDayKey = Object.keys(days).sort((a, b) => days[b] - days[a])[0];
  const weekdays = weekdayHistogram(watches);
  const favDow = weekdays.indexOf(Math.max(...weekdays));

  const substats = `<div class="review-substats">
    ${reviewSubstat(activeDays, 'Active days')}
    ${reviewSubstat(`${streak.length} days`, 'Longest streak')}
    ${biggestDayKey ? reviewSubstat(`${days[biggestDayKey]} watches`, `Biggest day · ${biggestDayKey.slice(5)}`) : ''}
    ${reviewSubstat(DOW_SHORT[favDow], 'Favourite weekday')}
  </div>`;

  /* ---------- top lists ---------- */

  const topMovies = [...movies].sort((a, b) => b.plays - a.plays).slice(0, 10);
  const topShows = [...shows].sort((a, b) => b.plays - a.plays).slice(0, 10);

  const rowFor = (t, i) => rankedRow({
    rank: i + 1,
    href: t.type === 'movie' ? `#/movie/${t.id}` : `#/show/${t.id}`,
    poster: posterUrl(art.get(t.key)),
    title: t.title,
    sub: ratingOf(ratings, t.key) ? `★ ${ratingOf(ratings, t.key)}` : '',
    count: t.type === 'movie' ? `×${t.plays}` : `${t.plays} ep${t.plays === 1 ? '' : 's'}`,
  });

  /* ---------- loved this year (rated 9+) ---------- */

  const loved = titles
    .map(t => ({ t, r: ratingOf(ratings, t.key) }))
    .filter(x => x.r >= 9)
    .sort((a, b) => b.r - a.r)
    .map(({ t, r }) => wallTile({
      href: t.type === 'movie' ? `#/movie/${t.id}` : `#/show/${t.id}`,
      poster: posterUrl(art.get(t.key)),
      title: t.title,
      badge: '',
      rating: r,
    }))
    .join('');

  /* ---------- ratings histogram ---------- */

  const dist = Array.from({ length: 10 }, (_, i) => yearRatings.filter(r => r === i + 1).length);
  const maxDist = Math.max(...dist, 1);
  const peakRating = dist.indexOf(Math.max(...dist));

  const histogram = yearRatings.length ? `<div class="histo">${dist.map((n, i) => `
    <div class="histo__col ${i === peakRating && n > 0 ? 'histo__col--peak' : ''}">
      <span class="histo__n">${n || ''}</span>
      <span class="histo__bar" style="height:${n > 0 ? Math.max((n / maxDist) * 78, 5) : 2}%;animation-delay:${i * 30}ms"></span>
      <span class="histo__x">${i + 1}</span>
    </div>`).join('')}</div>` : '';

  /* ---------- firsts & repeats ---------- */

  const firstSeen = new Map();
  for (const h of history) {
    const k = titleKeyOf(h);
    const at = h.watchedAt || '';
    if (!firstSeen.has(k) || at < firstSeen.get(k)) firstSeen.set(k, at);
  }
  const discoveries = titles.filter(t => (firstSeen.get(t.key) || '').startsWith(year));
  const rewatchedMovies = movies.filter(m => m.plays >= 2);
  const mostRewatched = [...rewatchedMovies].sort((a, b) => b.plays - a.plays)[0];

  const genres = genreTally(watches, art);

  /* ---------- page ---------- */

  return `<div class="page review">
    ${nav}

    <section class="review-hero review-hero--mosaic" aria-label="Year summary">
      ${mosaic.length ? `<div class="mosaic-strip">${mosaic.map(u => `<img src="${u}" alt="" loading="lazy">`).join('')}</div>` : ''}
      <div class="review-hero__scrim"></div>
      <div class="review-hero__content">
        <div class="review-hero__kicker">Year in film</div>
        <div class="review-hero__title">${year}</div>
        <div class="review-hero__stats">
          ${reviewStat(watches.length, 'Watches', `${movieWatches.length} movies · ${epWatches.length} episodes`)}
          ${reviewStat(`${rtLong.hours}h`, 'Watch time', `${rtLong.days} days · ${rtLong.weeks} weeks`)}
          ${reviewStat(movies.length, 'Movies')}
          ${reviewStat(shows.length, 'Shows')}
          ${avgRating ? reviewStat(`★ ${avgRating.toFixed(1)}`, 'Avg rating', `${yearRatings.length} rated`) : ''}
        </div>
        <div class="review-hero__note">Busiest month · ${MONTH_NAMES[peakMonth]} (${byMonth[peakMonth]} watches)</div>
      </div>
    </section>

    <div class="section">
      <div class="section__header">
        <div class="section__title">Monthly rhythm</div>
        <span class="section__count">click a month to open its wrap</span>
      </div>
      ${monthBars}
    </div>

    <div class="section">
      <div class="section__header"><div class="section__title">Every day of ${year}</div></div>
      ${heatmap}
      ${substats}
    </div>

    <div class="review-grid-2">
      <div class="section">
        <div class="section__header"><div class="section__title">Top movies of ${year}</div><span class="section__count">${movies.length}</span></div>
        ${topMovies.length ? topMovies.map(rowFor).join('') : '<div class="review-none">No movies this year.</div>'}
      </div>
      <div class="section">
        <div class="section__header"><div class="section__title">Top shows of ${year}</div><span class="section__count">${shows.length}</span></div>
        ${topShows.length ? topShows.map(rowFor).join('') : '<div class="review-none">No shows this year.</div>'}
      </div>
    </div>

    ${loved ? `<div class="section">
      <div class="section__header"><div class="section__title">Loved this year</div><span class="section__count">rated 9+</span></div>
      <div class="poster-wall">${loved}</div>
    </div>` : ''}

    ${histogram ? `<div class="section">
      <div class="section__header"><div class="section__title">How you rated</div><span class="section__count">avg ★ ${avgRating.toFixed(1)}</span></div>
      ${histogram}
    </div>` : ''}

    ${genres.length ? `<div class="section">
      <div class="section__header"><div class="section__title">Genres of the year</div></div>
      ${genreBarsHtml(genres, watches.length)}
    </div>` : ''}

    <div class="section">
      <div class="section__header"><div class="section__title">Firsts & repeats</div></div>
      <div class="review-highlights">
        ${highlightCard({ label: 'New discoveries', title: `${discoveries.length} first-time title${discoveries.length === 1 ? '' : 's'}`, sub: `${titles.length - discoveries.length} returning`, big: '✦' })}
        ${mostRewatched ? highlightCard({
          label: 'Most rewatched',
          title: escapeHtml(mostRewatched.title),
          sub: `${mostRewatched.plays} plays this year`,
          poster: posterUrl(art.get(mostRewatched.key)),
          href: `#/movie/${mostRewatched.id}`,
        }) : highlightCard({ label: 'Rewatches', title: 'No movie rewatches', sub: 'all fresh viewing', big: '◎' })}
        ${highlightCard({ label: 'Movie rewatches', title: `${rewatchedMovies.length} title${rewatchedMovies.length === 1 ? '' : 's'} revisited`, sub: `${movieWatches.length - movies.length} repeat plays`, big: '↻' })}
      </div>
    </div>

    <div class="section">
      <div class="section__header"><div class="section__title">Movies vs TV</div></div>
      ${splitBand(rt.movie, rt.tv, `${movieWatches.length} plays`, `${epWatches.length} episodes`)}
    </div>
  </div>`;
}

export function init() {
  if (!ctx) return;

  document.getElementById('rev-select')?.addEventListener('change', e => {
    navigate(`/yearly-review/${e.target.value}`);
  });
  document.getElementById('rev-prev')?.addEventListener('click', () => {
    if (ctx.olderYear) navigate(`/yearly-review/${ctx.olderYear}`);
  });
  document.getElementById('rev-next')?.addEventListener('click', () => {
    if (ctx.newerYear) navigate(`/yearly-review/${ctx.newerYear}`);
  });

  document.querySelectorAll('.month-bar[data-month]:not([disabled])').forEach(el => {
    el.addEventListener('click', () => navigate(`/monthly-review/${el.dataset.month}`));
  });
}
