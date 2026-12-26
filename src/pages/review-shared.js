/* Shared engine for Statistics and Wrapped: one definition of plays, unique
   titles, rewatches and runtime, plus the charts that draw them. */

import * as store from '../core/store.js';
import * as api from '../services/tmdb.js';
import { localDay } from '../core/progress.js';
import { escapeHtml, plural } from '../core/utils.js';
import { card } from '../ui/card.js';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const DOW_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* ---------- days ---------- */

/** Rows stamped with the Unix epoch are imports whose real watch date is unknown —
    keep them out of period selectors and period stats (they'd render as "January 1970"). */
export function isDated(h) {
  return !!h.watchedAt && !h.watchedAt.startsWith('1970-01-01');
}

/** Local calendar day of a watch, or '' when the date is unknown. */
export const dayOf = h => (isDated(h) ? localDay(h.watchedAt) : '');

const utcDay = key => new Date(`${key}T00:00:00Z`);

export function addDays(key, delta) {
  const date = utcDay(key);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

const weekdayOf = key => (utcDay(key).getUTCDay() + 6) % 7; // Mon = 0

export function formatDay(key, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return utcDay(key).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });
}

/* ---------- keys & titles ---------- */

export function titleKeyOf(h) {
  return h.mediaType === 'episode'
    ? `tv_${h.showTmdbId}`
    : `movie_${h.tmdbId}`;
}

/** A film, or one particular episode — the unit a rewatch is measured in. */
export function itemKeyOf(h) {
  return h.mediaType === 'episode'
    ? `${titleKeyOf(h)}_s${h.seasonNumber}e${h.episodeNumber}`
    : titleKeyOf(h);
}

export const hrefOf = t => (t.type === 'movie' ? `#/movie/${t.id}` : `#/show/${t.id}`);

/** Collapse raw history rows into unique titles with play counts. */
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
      });
    }

    map.get(key).plays += 1;
  }

  return [...map.values()].sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title));
}

/** The earliest play of each key across the whole library (undated imports count as earliest). */
export function firstPlays(history, keyOf) {
  const first = new Map();
  for (const h of history) {
    const key = keyOf(h);
    const known = first.get(key);
    if (!known || (h.watchedAt || '') < (known.watchedAt || '')) first.set(key, h);
  }
  return new Set(first.values());
}

/** Plays, unique titles and rewatches for a slice of the history. */
export function countWatches(watches, history) {
  const firsts = firstPlays(history, itemKeyOf);
  const movies = watches.filter(h => h.mediaType === 'movie');
  const episodes = watches.filter(h => h.mediaType === 'episode');
  const repeats = watches.filter(h => !firsts.has(h));

  return {
    plays: watches.length,
    moviePlays: movies.length,
    episodePlays: episodes.length,
    films: new Set(movies.map(itemKeyOf)).size,
    shows: new Set(episodes.map(titleKeyOf)).size,
    episodes: new Set(episodes.map(itemKeyOf)).size,
    rewatches: repeats.length,
    repeats,
  };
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

/** Runtime totals. `estimated` counts plays with no runtime on file. */
export function runtimeMinutes(watches, art) {
  let movie = 0;
  let tv = 0;
  let estimated = 0;

  for (const h of watches) {
    const cached = art.get(titleKeyOf(h));
    const known = h.mediaType === 'movie'
      ? Number(cached?.runtime)
      : Number(cached?.episode_run_time?.find?.(value => Number(value) > 0));

    if (!(known > 0)) estimated += 1;

    if (h.mediaType === 'movie') movie += known > 0 ? known : 120;
    else tv += known > 0 ? known : 45;
  }

  return { movie, tv, total: movie + tv, estimated };
}

export const hoursLabel = minutes => Math.round(minutes / 60).toLocaleString();

export function estimateNote(rt) {
  return `Watch time is an estimate: episodes use the series’ typical runtime${
    rt.estimated ? `, and ${plural(rt.estimated, 'play')} with no runtime on file count as 120 min (film) or 45 min (episode)` : ''}.`;
}

/** Genre tally across watches (weighted per watch row). */
export function genreTally(watches, art) {
  const counts = {};

  for (const h of watches) {
    for (const g of art.get(titleKeyOf(h))?.genres || []) {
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

/** Ratings placed between two local days (uses the `.at` timestamp); no bounds = all. */
export function ratingsBetween(ratings, from = null, to = null) {
  return Object.values(ratings)
    .filter(r => {
      if (!r.rating) return false;
      if (!from && !to) return true;
      if (!r.at) return false;
      const day = localDay(r.at);
      return (!from || day >= from) && (!to || day <= to);
    })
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

/** day (YYYY-MM-DD) -> the watches on it */
export function byDay(watches) {
  const days = new Map();
  for (const h of watches) {
    const day = dayOf(h);
    if (!day) continue;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(h);
  }
  return days;
}

export function biggestDay(days) {
  let best = null;
  for (const [key, list] of days) {
    if (!best || list.length > best.count) best = { key, count: list.length };
  }
  return best;
}

export function longestStreak(dayKeys) {
  let best = 0;
  let run = 0;
  let previous = null;

  for (const day of [...dayKeys].sort()) {
    run = previous && addDays(previous, 1) === day ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }

  return best;
}

/** "Tue, Dec 1 · 3 plays: A, B, C" — the readout for one calendar day. */
export function dayInfo(key, list = []) {
  const names = [...new Set(list.map(h => (h.mediaType === 'episode' ? h.showTitle : h.title)).filter(Boolean))];
  const shown = names.slice(0, 4).join(', ');
  const more = names.length > 4 ? ` +${names.length - 4} more` : '';

  return `${formatDay(key, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${
    plural(list.length, 'play')}${shown ? `: ${shown}${more}` : ''}`;
}

/* ---------- charts ----------
   Every mark is a button: one tab stop per chart, arrow keys move between
   marks, and hover, focus or tap writes the detail under the chart. */

function chart(body, { hint, step = 1, label }) {
  return `<div class="chart" data-chart data-step="${step}" role="group" aria-label="${escapeHtml(label)}">
    ${body}
    <p class="chart__readout" data-readout aria-live="polite">${escapeHtml(hint)}</p>
  </div>`;
}

export function columnChart(items, { label, hint = 'Select a bar for details', className = '' }) {
  const peak = Math.max(...items.map(item => item.value), 1);

  return chart(`<div class="cols ${className}">
    ${items.map((item, index) => `
      <button type="button" class="cols__c ${item.value === peak && item.value ? 'is-peak' : ''}"
              data-mark data-info="${escapeHtml(item.info)}" aria-label="${escapeHtml(item.info)}"
              ${item.data || ''} tabindex="${index === 0 ? 0 : -1}">
        <span class="cols__n">${item.value || ''}</span>
        <span class="cols__track"><span class="cols__b ${item.value ? '' : 'is-empty'}" style="height:${(item.value / peak) * 100}%"></span></span>
        <span class="cols__x">${item.label}</span>
      </button>`).join('')}
  </div>`, { hint, label });
}

export function heatmap(days, from, to, { label = 'Viewing activity', hint = 'Select a day for details' } = {}) {
  const lead = weekdayOf(from);
  const cells = Array.from({ length: lead }, () => '<span class="hm__d is-blank"></span>');
  const months = [];
  let index = 0;

  for (let key = from; key <= to; key = addDays(key, 1), index++) {
    const list = days.get(key) || [];
    const info = dayInfo(key, list);
    cells.push(`<button type="button" class="hm__d hm__d--${heatLevel(list.length)}" data-mark
      data-info="${escapeHtml(info)}" aria-label="${escapeHtml(info)}" tabindex="${key === to ? 0 : -1}"></button>`);

    if (key === from || key.endsWith('-01')) {
      months.push({ column: Math.floor((lead + index) / 7) + 1, name: formatDay(key, { month: 'short' }) });
    }
  }

  // A sliver of a first month would collide with the next label.
  if (months.length > 1 && months[1].column - months[0].column < 3) months.shift();

  return chart(`<div class="hm">
    <div class="hm__dows" aria-hidden="true">${DOW_SHORT.map((d, i) => `<span>${i % 2 === 0 ? d : ''}</span>`).join('')}</div>
    <div class="hm__scroll">
      <div class="hm__months" aria-hidden="true">${months.map(m => `<span style="grid-column:${m.column}">${m.name}</span>`).join('')}</div>
      <div class="hm__grid">${cells.join('')}</div>
    </div>
  </div>
  <div class="hm__legend" aria-hidden="true">Less ${[0, 1, 2, 3, 4, 5].map(l => `<span class="hm__d hm__d--${l}"></span>`).join('')} More</div>`,
  { hint, step: 7, label });
}

export function bindCharts(root) {
  root.querySelectorAll('[data-chart]').forEach(box => {
    const marks = [...box.querySelectorAll('[data-mark]')];
    const readout = box.querySelector('[data-readout]');
    const step = Number(box.dataset.step) || 1;
    if (!marks.length || !readout) return;

    const show = mark => {
      if (!mark) return;
      marks.forEach(other => {
        other.tabIndex = other === mark ? 0 : -1;
        other.classList.toggle('is-active', other === mark);
      });
      readout.textContent = mark.dataset.info;
    };

    const fromEvent = event => event.target.closest('[data-mark]');
    box.addEventListener('pointerover', event => show(fromEvent(event)));
    box.addEventListener('focusin', event => show(fromEvent(event)));
    box.addEventListener('click', event => show(fromEvent(event)));

    box.addEventListener('keydown', event => {
      const at = marks.indexOf(fromEvent(event));
      if (at < 0) return;

      // Calendars run down the week, then across.
      const delta = step > 1
        ? { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -step, ArrowRight: step }[event.key]
        : { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[event.key];
      const to = event.key === 'Home' ? 0
        : event.key === 'End' ? marks.length - 1
          : delta ? Math.max(0, Math.min(marks.length - 1, at + delta)) : null;
      if (to === null) return;

      event.preventDefault();
      marks[to].focus();
    });

    // Start a sideways-scrolling calendar at its most recent end.
    const scroller = box.querySelector('.hm__scroll');
    if (scroller) scroller.scrollLeft = scroller.scrollWidth;
  });
}

export function genreList(genres, total, limit = 8) {
  const top = genres.slice(0, limit);
  if (!top.length) return '';

  return `<ul class="bars-list">${top.map(g => `
    <li>
      <span class="bars-list__l">${escapeHtml(g.name)}</span>
      <span class="bars-list__t" aria-hidden="true"><i style="width:${(g.count / top[0].count) * 100}%"></i></span>
      <span class="bars-list__n">${plural(g.count, 'play')} · ${total ? Math.round((g.count / total) * 100) : 0}%</span>
    </li>`).join('')}</ul>`;
}

export function splitBar(rt, moviePlays, episodePlays) {
  if (!rt.total) return '';
  const pct = (rt.movie / rt.total) * 100;

  return `<div class="distrib" aria-hidden="true">
      ${rt.movie ? `<i class="distrib__a" style="width:${pct.toFixed(1)}%"></i>` : ''}
      ${rt.tv ? `<i class="distrib__b" style="width:${(100 - pct).toFixed(1)}%"></i>` : ''}
    </div>
    <ul class="distrib-legend">
      <li><span class="distrib__key distrib__a"></span>Films <b>${Math.round(pct)}%</b> · ${hoursLabel(rt.movie)} h · ${plural(moviePlays, 'play')}</li>
      <li><span class="distrib__key distrib__b"></span>Television <b>${Math.round(100 - pct)}%</b> · ${hoursLabel(rt.tv)} h · ${plural(episodePlays, 'play')}</li>
    </ul>`;
}

export function ratingChart(scores) {
  return columnChart(Array.from({ length: 10 }, (_, i) => {
    const value = scores.filter(score => score === i + 1).length;
    return { label: i + 1, value, info: `${plural(value, 'rating')} of ${i + 1} out of 10` };
  }), { label: 'Rating distribution' });
}

export function rankedList(titles, art, ratings, { limit = 10, empty = 'Nothing yet.' } = {}) {
  if (!titles.length) return `<p class="muted">${empty}</p>`;

  return titles.slice(0, limit).map((t, index) => {
    const poster = posterUrl(art.get(t.key));
    const rating = ratingOf(ratings, t.key);

    return `<a class="row ${index < 3 ? 'row--top' : ''}" href="${hrefOf(t)}">
      <span class="row__rank">${index + 1}</span>
      <span class="row__art">${poster
        ? `<img src="${poster}" alt="" loading="lazy">`
        : `<span class="noart">${escapeHtml(t.title.slice(0, 2))}</span>`}</span>
      <span class="row__body">
        <span class="row__title">${escapeHtml(t.title)}</span>
        ${rating ? `<span class="row__meta">★ ${rating} your rating</span>` : ''}
      </span>
      <span class="row__num">${plural(t.plays, t.type === 'movie' ? 'play' : 'episode play')}</span>
    </a>`;
  }).join('');
}

/* ---------- wrapped layout ---------- */

export function figures(list) {
  return `<dl class="figures">${list.filter(Boolean).map(([value, label, sub]) => `
    <div class="figures__i">
      <dt>${label}</dt>
      <dd>${value}</dd>
      ${sub ? `<dd class="figures__sub">${sub}</dd>` : ''}
    </div>`).join('')}</dl>`;
}

export function chapter(title, body, { note = '', reveal = true } = {}) {
  return `<section class="section wrap-chapter" ${reveal ? 'data-reveal' : ''}>
    <div class="section__head">
      <h2 class="section__title">${title}</h2>
      ${note ? `<span class="section__count">${note}</span>` : ''}
    </div>
    ${body}
  </section>`;
}

export function wrapNav({ unit, older, newer, options, link }) {
  return `<div class="review-nav">
    <button type="button" class="review-nav__btn" id="rev-prev" aria-label="Older ${unit}" title="Older ${unit}" ${older ? '' : 'disabled'}>‹</button>
    <button type="button" class="review-nav__btn" id="rev-next" aria-label="Newer ${unit}" title="Newer ${unit}" ${newer ? '' : 'disabled'}>›</button>
    <select class="select review-nav__select" id="rev-select" aria-label="Jump to ${unit}">
      ${options.map(o => `<option value="${o.value}" ${o.selected ? 'selected' : ''}>${o.label}</option>`).join('')}
    </select>
    <div class="review-nav__spacer"></div>
    <a class="btn btn--sm btn--ghost" href="${link.href}">${link.label} →</a>
  </div>`;
}

export function bindWrapNav(route, ctx, go) {
  const to = value => value && go(`/${route}/${value}`);
  document.getElementById('rev-select')?.addEventListener('change', e => to(e.target.value));
  document.getElementById('rev-prev')?.addEventListener('click', () => to(ctx.older));
  document.getElementById('rev-next')?.addEventListener('click', () => to(ctx.newer));
}

/** The big "your most-watched" spread. */
export function feature(t, art, ratings) {
  if (!t) return '';
  const cached = art.get(t.key);
  const backdrop = backdropUrl(cached);
  const poster = posterUrl(cached);
  const rating = ratingOf(ratings, t.key);

  return `<a class="wrap-feature" href="${hrefOf(t)}">
    ${backdrop ? `<img class="wrap-feature__bg" src="${backdrop}" alt="" loading="lazy">` : ''}
    <span class="wrap-feature__body">
      ${poster ? `<img class="wrap-feature__poster" src="${poster}" alt="" loading="lazy">` : ''}
      <span>
        <span class="wrap-feature__title">${escapeHtml(t.title)}</span>
        <span class="wrap-feature__meta">${plural(t.plays, t.type === 'movie' ? 'play' : 'episode play')}${
          rating ? ` · ★ ${rating} your rating` : ''}</span>
      </span>
    </span>
  </a>`;
}

export function posterGrid(titles, art, ratings) {
  return `<div class="grid grid--tight">${titles.map(t => card({
    href: hrefOf(t),
    image: posterUrl(art.get(t.key)),
    title: t.title,
    sub: plural(t.plays, t.type === 'movie' ? 'play' : 'episode'),
    rating: ratingOf(ratings, t.key),
    reveal: false,
  })).join('')}</div>`;
}

/** Titles rated 9+, or failing that the six best-rated. */
export function highestRated(titles, ratings) {
  const rated = titles
    .filter(t => ratingOf(ratings, t.key))
    .sort((a, b) => ratingOf(ratings, b.key) - ratingOf(ratings, a.key) || b.plays - a.plays);
  const loved = rated.filter(t => ratingOf(ratings, t.key) >= 9);
  return loved.length ? { list: loved, note: 'rated 9+' } : { list: rated.slice(0, 6), note: 'your top scores' };
}

export function discoveriesAndRewatches({ titles, watches, history, counts, art, ratings }) {
  const firsts = firstPlays(history, titleKeyOf);
  const newKeys = new Set(watches.filter(h => firsts.has(h)).map(titleKeyOf));
  const found = titles.filter(t => newKeys.has(t.key));

  const again = collectTitles(counts.repeats);
  const byKey = new Map(titles.map(t => [t.key, t]));

  return `<div class="wrap-cols">
    <div>
      <h3 class="wrap-sub">${plural(found.length, 'discovery', 'discoveries')}</h3>
      <p class="muted">Watched for the first time · ${titles.length - found.length} returning</p>
      ${found.length ? rankedList(found, art, ratings, { limit: 5 }) : ''}
    </div>
    <div>
      <h3 class="wrap-sub">${plural(counts.rewatches, 'rewatch', 'rewatches')}</h3>
      <p class="muted">${counts.rewatches ? 'Plays of something you had seen before' : 'All fresh viewing'}</p>
      ${rankedList(again.map(t => ({ ...byKey.get(t.key), plays: t.plays })), art, ratings, { limit: 5, empty: '' })}
    </div>
  </div>`;
}

export function genresAndSplit(genres, counts, rt) {
  return `<div class="wrap-cols">
    <div>
      <h3 class="wrap-sub">Genres</h3>
      ${genres.length ? genreList(genres, counts.plays, 6) : '<p class="muted">No genre details on file yet.</p>'}
    </div>
    <div>
      <h3 class="wrap-sub">Movies and television</h3>
      ${splitBar(rt, counts.moviePlays, counts.episodePlays)}
    </div>
  </div>`;
}
