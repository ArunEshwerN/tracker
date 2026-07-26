/* Shared engine for the Monthly / Yearly review pages.
   Data shaping + render partials — both pages consume this. */

import * as store from '../core/store.js';
import * as api from '../services/tmdb.js';
import { escapeHtml, formatRuntimeLong } from '../core/utils.js';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const MONTH_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* ---------- keys & titles ---------- */

export function titleKeyOf(h) {
  return h.mediaType === 'episode'
    ? `tv_${h.showTmdbId}`
    : `movie_${h.tmdbId}`;
}

/** Rows stamped with the Unix epoch are imports whose real watch date is unknown —
    keep them out of period selectors and period stats (they'd render as "January 1970"). */
export function isDated(h) {
  return !!h.watchedAt && !h.watchedAt.startsWith('1970-01-01');
}

/** Collapse raw history rows into unique titles with play/episode counts. */
export function collectTitles(watches) {
  const map = new Map();

  for (const h of watches) {
    const key = titleKeyOf(h);
    const isEp = h.mediaType === 'episode';

    if (!map.has(key)) {
      map.set(key, {
        key,
        id: isEp ? h.showTmdbId : h.tmdbId,
        type: isEp ? 'tv' : 'movie',
        title: (isEp ? h.showTitle : h.title) || `#${isEp ? h.showTmdbId : h.tmdbId}`,
        plays: 0,
        lastWatched: h.watchedAt || '',
        watches: [],
      });
    }

    const t = map.get(key);
    t.plays += 1;
    t.watches.push(h);
    if ((h.watchedAt || '') > t.lastWatched) t.lastWatched = h.watchedAt;
  }

  return [...map.values()];
}

/* ---------- metadata / artwork ---------- */

/** Batch-load cached TMDB metadata for title objects. Returns Map key -> cached. */
export async function loadArt(titles) {
  const art = new Map();

  await Promise.all(titles.map(async t => {
    const cached = await store.getCached(t.id, t.type);
    if (cached) art.set(t.key, cached);
  }));

  return art;
}

export function posterUrl(cached) {
  return cached?.poster_path ? api.IMG.poster(cached.poster_path) : null;
}

export function backdropUrl(cached) {
  return cached?.backdrop_path ? api.IMG.backdrop(cached.backdrop_path) : null;
}

/** Runtime minutes for a set of watches, using cached metadata when present. */
export function runtimeMinutes(watches, art) {
  let movie = 0;
  let tv = 0;

  for (const h of watches) {
    if (h.mediaType === 'movie') {
      movie += art.get(`movie_${h.tmdbId}`)?.runtime || 120;
    } else {
      const runs = art.get(`tv_${h.showTmdbId}`)?.episode_run_time;
      tv += (Array.isArray(runs) && runs[0]) || 45;
    }
  }

  return { movie, tv, total: movie + tv };
}

/** Genre tally across watches (weighted per watch row). */
export function genreTally(watches, art) {
  const counts = {};

  for (const h of watches) {
    const cached = art.get(titleKeyOf(h));
    if (!cached?.genres) continue;

    for (const g of cached.genres) {
      counts[g.name] = (counts[g.name] || 0) + 1;
    }
  }

  return Object.entries(counts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

/* ---------- ratings ---------- */

export function ratingOf(ratings, key) {
  return ratings[key]?.rating || null;
}

/** Ratings placed during a period (uses the `.at` timestamp). */
export function ratingsInPeriod(ratings, prefix) {
  return Object.values(ratings)
    .filter(r => r.at?.startsWith(prefix) && r.rating)
    .map(r => r.rating);
}

export function average(nums) {
  return nums.length
    ? nums.reduce((a, b) => a + b, 0) / nums.length
    : null;
}

/* ---------- calendars & streaks ---------- */

export function heatLevel(count) {
  if (count <= 0) return 0;
  if (count <= 1) return 1;
  if (count <= 3) return 2;
  if (count <= 5) return 3;
  if (count <= 8) return 4;
  return 5;
}

/** day (YYYY-MM-DD) -> watch count */
export function dailyCounts(watches) {
  const days = {};
  for (const h of watches) {
    const d = h.watchedAt?.slice(0, 10);
    if (d) days[d] = (days[d] || 0) + 1;
  }
  return days;
}

export function longestStreak(dayKeys) {
  const days = [...dayKeys].sort();
  let best = 0, bestEnd = null, run = 0, prev = null;

  for (const d of days) {
    if (prev) {
      const next = new Date(prev + 'T00:00:00Z');
      next.setUTCDate(next.getUTCDate() + 1);
      run = next.toISOString().slice(0, 10) === d ? run + 1 : 1;
    } else {
      run = 1;
    }
    if (run > best) { best = run; bestEnd = d; }
    prev = d;
  }

  return { length: best, end: bestEnd };
}

export function weekdayHistogram(watches) {
  const counts = [0, 0, 0, 0, 0, 0, 0]; // Mon..Sun
  for (const h of watches) {
    const d = h.watchedAt?.slice(0, 10);
    if (!d) continue;
    const dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7;
    counts[dow] += 1;
  }
  return counts;
}

/* ---------- render partials ---------- */

export function reviewStat(value, label, sub = '') {
  return `<div class="review-stat">
    <div class="review-stat__value">${value}</div>
    <div class="review-stat__label">${escapeHtml(label)}</div>
    ${sub ? `<div class="review-stat__sub">${sub}</div>` : ''}
  </div>`;
}

export function highlightCard({ label, title, sub, poster, href, big }) {
  const img = poster
    ? `<img class="highlight-card__poster" src="${poster}" alt="" loading="lazy">`
    : `<div class="highlight-card__poster highlight-card__poster--empty">${big || '—'}</div>`;

  const body = `${img}<div class="highlight-card__body">
      <div class="highlight-card__label">${escapeHtml(label)}</div>
      <div class="highlight-card__title">${title}</div>
      ${sub ? `<div class="highlight-card__sub">${sub}</div>` : ''}
    </div>`;

  return href
    ? `<a class="highlight-card" href="${href}">${body}</a>`
    : `<div class="highlight-card">${body}</div>`;
}

export function wallTile({ href, poster, title, badge, rating }) {
  const img = poster
    ? `<img src="${poster}" alt="${escapeHtml(title)}" loading="lazy">`
    : `<div class="no-poster" style="aspect-ratio:2/3">${escapeHtml(title)}</div>`;

  return `<a class="wall-tile" href="${href}" title="${escapeHtml(title)}">
    ${img}
    ${badge ? `<span class="wall-tile__badge">${badge}</span>` : ''}
    ${rating ? `<span class="wall-tile__rating">★${rating}</span>` : ''}
  </a>`;
}

export function rankedRow({ rank, href, poster, title, sub, count }) {
  const img = poster
    ? `<img class="ranked-row__poster" src="${poster}" alt="" loading="lazy">`
    : `<div class="ranked-row__poster no-poster">?</div>`;

  return `<a class="ranked-row ${rank <= 3 ? 'ranked-row--top' : ''}" href="${href}">
    <span class="ranked-row__rank">${rank}</span>
    ${img}
    <span class="ranked-row__body">
      <span class="ranked-row__title">${escapeHtml(title)}</span>
      ${sub ? `<span class="ranked-row__sub">${sub}</span>` : ''}
    </span>
    <span class="ranked-row__count">${count}</span>
  </a>`;
}

export function splitBand(movieMin, tvMin, movieMeta, tvMeta) {
  const total = movieMin + tvMin;
  if (!total) return '';

  const mPct = (movieMin / total) * 100;
  const tPct = 100 - mPct;
  const mRT = formatRuntimeLong(movieMin);
  const tRT = formatRuntimeLong(tvMin);

  return `<div class="split-band">
      ${movieMin > 0 ? `<div class="split-band__movies" style="width:${mPct.toFixed(1)}%" title="Movies: ${mRT.hours}h">${mPct >= 9 ? mPct.toFixed(0) + '%' : ''}</div>` : ''}
      ${tvMin > 0 ? `<div class="split-band__tv" style="width:${tPct.toFixed(1)}%" title="TV: ${tRT.hours}h">${tPct >= 9 ? tPct.toFixed(0) + '%' : ''}</div>` : ''}
    </div>
    <div class="split-legend">
      <span><span class="split-dot split-dot--movies"></span>Movies · ${mRT.hours}h${movieMeta ? ` · ${movieMeta}` : ''}</span>
      <span><span class="split-dot split-dot--tv"></span>TV · ${tRT.hours}h${tvMeta ? ` · ${tvMeta}` : ''}</span>
    </div>`;
}

const GENRE_PALETTE = [
  'var(--accent)', 'var(--blue)', 'var(--purple)', 'var(--green)',
  'var(--orange)', 'var(--yellow)', 'var(--accent-h)', 'var(--blue)',
];

export function genreBarsHtml(genres, totalWatches, limit = 8) {
  const top = genres.slice(0, limit);
  if (!top.length) return '';
  const max = top[0].count || 1;

  return `<div class="genre-bars">${top.map((g, i) => {
    const pct = ((g.count / max) * 100).toFixed(0);
    const share = totalWatches ? ((g.count / totalWatches) * 100).toFixed(0) : 0;
    return `<div class="genre-row">
      <div class="genre-row__label">${escapeHtml(g.name)}</div>
      <div class="genre-row__bar"><div class="genre-row__fill" style="width:${pct}%;background:${GENRE_PALETTE[i % GENRE_PALETTE.length]}"><span class="genre-row__info">${g.count}</span></div></div>
      <div class="genre-row__pct">${share}%</div>
    </div>`;
  }).join('')}</div>`;
}

export function reviewSubstat(value, label) {
  return `<div class="review-substat">
    <div class="review-substat__v">${value}</div>
    <div class="review-substat__l">${escapeHtml(label)}</div>
  </div>`;
}
