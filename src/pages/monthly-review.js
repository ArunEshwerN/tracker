/* Monthly Review — the story of one month of watching. */

import * as store from '../core/store.js';
import { navigate } from '../core/router.js';
import { applyArtAccent } from '../core/palette.js';
import { escapeHtml, plural, formatTime } from '../core/utils.js';
import { emptyState } from '../ui/card.js';
import {
  MONTH_NAMES, DOW_SHORT, dayOf, formatDay, titleKeyOf, collectTitles, countWatches,
  loadArt, posterUrl, runtimeMinutes, hoursLabel, estimateNote, genreTally,
  ratingsBetween, ratingOf, average, heatLevel, byDay, biggestDay, longestStreak,
  dayInfo, columnChart, bindCharts, rankedList, figures, chapter, wrapNav, bindWrapNav,
  feature, posterGrid, highestRated, discoveriesAndRewatches, genresAndSplit,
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
    const ym = dayOf(h).slice(0, 7);
    if (ym) counts[ym] = (counts[ym] || 0) + 1;
  }
  const months = Object.keys(counts).sort().reverse();

  const requested = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month || '') ? params.month : null;
  const month = requested
    || (counts[currentMonth()] ? currentMonth() : months[0])
    || currentMonth();

  const older = months.find(m => m < month) || null;
  const newer = [...months].reverse().find(m => m > month) || null;
  const listed = counts[month] ? months : [...months, month].sort().reverse();

  const watches = history.filter(h => dayOf(h).startsWith(month));
  ctx = { month, older, newer, days: null, art: null, poster: null };

  const year = month.slice(0, 4);
  const name = MONTH_NAMES[Number(month.slice(5)) - 1];
  const nav = wrapNav({
    unit: 'month',
    older,
    newer,
    options: listed.map(m => ({
      value: m,
      selected: m === month,
      label: `${monthLabel(m)} · ${counts[m] || 0}`,
    })),
    link: { href: `#/yearly-review/${year}`, label: `${year} wrap` },
  });

  if (watches.length === 0) {
    return `<div class="page review">${nav}
      <h1 class="sr-only">${monthLabel(month)}</h1>
      ${emptyState({
        title: `Nothing watched in ${monthLabel(month)}`,
        text: 'Pick another month above — or go watch something great.',
        iconName: 'film',
      })}
    </div>`;
  }

  const titles = collectTitles(watches);
  const art = await loadArt(titles);
  const days = byDay(watches);
  const tally = countWatches(watches, history);
  const rt = runtimeMinutes(watches, art);
  const movies = titles.filter(t => t.type === 'movie');
  const shows = titles.filter(t => t.type === 'tv');

  const [from, to] = [`${month}-01`, `${month}-31`];
  const scores = ratingsBetween(ratings, from, to);
  const avg = average(scores);

  const top = titles[0];
  const best = highestRated(titles, ratings);
  const peak = biggestDay(days);

  ctx.days = days;
  ctx.art = art;
  ctx.poster = posterUrl(art.get(top.key));

  const weekdays = DOW_SHORT.map(() => 0);
  for (const [key, list] of days) {
    weekdays[(new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7] += list.length;
  }

  /* ---------- calendar ---------- */

  const [yy, mm] = month.split('-').map(Number);
  const daysInMonth = new Date(yy, mm, 0).getDate();
  const lead = (new Date(Date.UTC(yy, mm - 1, 1)).getUTCDay() + 6) % 7; // Mon = 0

  const cells = Array.from({ length: lead }, () => '<div class="cal__day cal__day--empty"></div>');
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${month}-${String(d).padStart(2, '0')}`;
    const list = days.get(key);
    cells.push(list
      ? `<button type="button" class="cal__day cal__day--l${heatLevel(list.length)}" data-day="${key}"
           aria-pressed="false" aria-label="${escapeHtml(dayInfo(key, list))}">
           ${d}<span class="cal__n">${list.length}</span></button>`
      : `<div class="cal__day">${d}</div>`);
  }

  /* ---------- page ---------- */

  return `<div class="page review">
    ${nav}

    <header class="wrap-hero" data-reveal>
      <h1 class="wrap-hero__title">Your ${name}</h1>
      <p class="wrap-hero__lede">${plural(titles.length, 'title')} · ${hoursLabel(rt.total)} hours</p>
      ${figures([
        [tally.plays, 'Plays'],
        [tally.films, 'Films'],
        [tally.shows, 'Shows', plural(tally.episodes, 'episode')],
        [days.size, 'Active days'],
        avg ? [`★ ${avg.toFixed(1)}`, 'Average rating', `${scores.length} rated`] : null,
      ])}
      <p class="wrap-note">${estimateNote(rt)}</p>
    </header>

    ${chapter('Most watched', `${feature(top, art, ratings)}
      <div class="wrap-cols">
        <div><h3 class="wrap-sub">Movies</h3>${rankedList(movies, art, ratings, { limit: 5, empty: 'No movies this month.' })}</div>
        <div><h3 class="wrap-sub">Shows</h3>${rankedList(shows, art, ratings, { limit: 5, empty: 'No shows this month.' })}</div>
      </div>`)}

    ${best.list.length ? chapter('Highest rated', posterGrid(best.list, art, ratings), { note: best.note }) : ''}

    ${chapter('Your viewing rhythm', `<div class="wrap-cols">
      <div>${columnChart(weekdays.map((value, i) => ({
        label: DOW_SHORT[i], value, info: `${DOW_SHORT[i]} · ${plural(value, 'play')}`,
      })), { label: 'Plays by weekday' })}</div>
      <div>${figures([
        [plural(peak.count, 'play'), 'Biggest day', formatDay(peak.key, { weekday: 'long', month: 'short', day: 'numeric' })],
        [plural(longestStreak(days.keys()), 'day'), 'Longest streak'],
        [DOW_SHORT[weekdays.indexOf(Math.max(...weekdays))], 'Favourite weekday'],
      ])}</div>
    </div>`)}

    ${chapter('What you watched', genresAndSplit(genreTally(watches, art), tally, rt))}

    ${chapter('New and familiar', discoveriesAndRewatches({ titles, watches, history, counts: tally, art, ratings }))}

    ${chapter('Day by day', `<div class="cal">
        <div class="cal__grid">
          ${DOW_SHORT.map(d => `<div class="cal__dow">${d}</div>`).join('')}
          ${cells.join('')}
        </div>
        <div id="day-detail" class="day-detail" aria-live="polite"></div>
      </div>`, { note: 'select a day for details', reveal: false })}

    ${chapter('Everything watched', posterGrid(titles, art, ratings), { note: plural(titles.length, 'title'), reveal: false })}
  </div>`;
}

/* ---------- interactions ---------- */

function closeDayDetail() {
  document.getElementById('day-detail')?.replaceChildren();
  document.querySelectorAll('.cal__day[aria-pressed="true"]').forEach(el => el.setAttribute('aria-pressed', 'false'));
}

async function renderDayDetail(dayKey) {
  const slot = document.getElementById('day-detail');
  const items = [...(ctx.days.get(dayKey) || [])]
    .sort((a, b) => a.watchedAt.localeCompare(b.watchedAt));
  if (!slot || !items.length) return;

  const ratings = await store.getRatings();

  slot.innerHTML = `
    <div class="day-detail__head">
      <strong>${formatDay(dayKey, { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
      <span>${plural(items.length, 'play')}</span>
      <button type="button" class="day-detail__close" id="day-detail-close" aria-label="Close day details">✕</button>
    </div>
    ${items.map(h => {
      const isEp = h.mediaType === 'episode';
      const key = titleKeyOf(h);
      const poster = posterUrl(ctx.art.get(key));
      const href = isEp
        ? `#/episode/${h.showTmdbId}/${h.seasonNumber}/${h.episodeNumber}`
        : `#/movie/${h.tmdbId}`;
      const title = isEp
        ? `${h.showTitle || ''} · ${h.seasonNumber}x${String(h.episodeNumber).padStart(2, '0')}${h.title ? ' ' + h.title : ''}`
        : h.title || '';
      const rating = ratingOf(ratings, isEp ? `${key}_s${h.seasonNumber}_e${h.episodeNumber}` : key);

      return `<a class="row" href="${href}">
        <span class="row__art">${poster ? `<img src="${poster}" alt="" loading="lazy">` : ''}</span>
        <span class="row__body">
          <span class="row__title">${escapeHtml(title)}</span>
          <span class="row__meta">${isEp ? 'Episode' : 'Movie'}${rating ? ` · ★ ${rating}` : ''}</span>
        </span>
        <span class="row__num">${h.watchedAt.length > 10 ? formatTime(h.watchedAt) : ''}</span>
      </a>`;
    }).join('')}`;

  slot.querySelector('#day-detail-close').addEventListener('click', () => {
    const day = document.querySelector(`.cal__day[data-day="${dayKey}"]`);
    closeDayDetail();
    day?.focus();
  });

  slot.scrollIntoView({ block: 'nearest' });
}

export function init() {
  if (!ctx) return;

  bindWrapNav('monthly-review', ctx, navigate);
  if (ctx.poster) applyArtAccent(ctx.poster);
  bindCharts(document);

  document.querySelectorAll('.cal__day[data-day]').forEach(el => {
    el.addEventListener('click', () => {
      closeDayDetail();
      el.setAttribute('aria-pressed', 'true');
      renderDayDetail(el.dataset.day);
    });
  });
}
