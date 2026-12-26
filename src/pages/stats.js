/* Statistics — totals and shapes for a chosen period. */

import * as store from '../core/store.js';
import { localDay } from '../core/progress.js';
import { plural } from '../core/utils.js';
import { emptyState } from '../ui/card.js';
import {
  DOW_SHORT, dayOf, addDays, formatDay, collectTitles, countWatches, loadArt,
  runtimeMinutes, hoursLabel, estimateNote, genreTally, ratingsBetween, average,
  byDay, longestStreak, columnChart, heatmap, ratingChart, bindCharts, rankedList,
  genreList, splitBar, figures, chapter,
} from './review-shared.js';

const PERIODS = [
  ['all', 'All time'],
  ['year', 'This year'],
  ['month', 'This month'],
  ['30', 'Last 30 days'],
  ['custom', 'Custom'],
];

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = value => ISO_DAY.test(value || '') && !Number.isNaN(Date.parse(value));

let state = { period: 'all', from: '', to: '' };

function readState(params) {
  const today = localDay(new Date().toISOString());
  return {
    period: PERIODS.some(([id]) => id === params.period) ? params.period : 'all',
    from: validDay(params.from) ? params.from : addDays(today, -89),
    to: validDay(params.to) ? params.to : today,
  };
}

/** Inclusive local-day bounds; null bounds mean the whole library. */
function rangeOf({ period, from, to }) {
  const today = localDay(new Date().toISOString());
  if (period === 'year') return { from: `${today.slice(0, 4)}-01-01`, to: today, label: 'this year' };
  if (period === 'month') return { from: `${today.slice(0, 7)}-01`, to: today, label: 'this month' };
  if (period === '30') return { from: addDays(today, -29), to: today, label: 'in the last 30 days' };
  if (period === 'custom') {
    const [start, end] = from <= to ? [from, to] : [to, from];
    return { from: start, to: end, label: `from ${formatDay(start)} to ${formatDay(end)}` };
  }
  return { from: null, to: null, label: 'all time' };
}

async function body() {
  const history = await store.getHistory();
  const ratings = await store.getRatings();
  const range = rangeOf(state);

  const watches = range.from
    ? history.filter(h => {
      const day = dayOf(h);
      return day && day >= range.from && day <= range.to;
    })
    : history;

  const scores = ratingsBetween(ratings, range.from, range.to);

  if (!watches.length && !scores.length) {
    return emptyState({
      title: 'Nothing in this period',
      text: `No watches or ratings ${range.label}. Try a wider window.`,
      iconName: 'chart',
    });
  }

  const titles = collectTitles(watches);
  const art = await loadArt(titles);
  const tally = countWatches(watches, history);
  const rt = runtimeMinutes(watches, art);
  const days = byDay(watches);
  const undated = watches.filter(h => !dayOf(h)).length;

  const weekdays = DOW_SHORT.map(() => 0);
  for (const [key, list] of days) {
    weekdays[(new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7] += list.length;
  }

  // The calendar shows at most the last year of the period.
  const today = localDay(new Date().toISOString());
  const first = [...days.keys()].sort()[0];
  const end = range.to || today;
  const start = range.from || first || end;
  const yearBack = addDays(end, -370);
  const calendarFrom = start > yearBack ? (range.from ? start : addDays(end, -364)) : yearBack;

  const genres = genreTally(watches, art);
  const avg = average(scores);

  return `
    <div class="stats-hero">
      <p class="stats-hero__n">${hoursLabel(rt.total)} <span>hours</span></p>
      <p class="stats-hero__sub">watched ${range.label}${
        rt.total >= 1440 ? ` · about ${(rt.total / 1440).toFixed(1)} days` : ''}</p>
      <p class="wrap-note">${estimateNote(rt)}${
        undated ? ` ${plural(undated, 'play')} with no watch date count towards all-time totals only.` : ''}</p>
    </div>

    ${figures([
      [tally.films, 'Films', `${plural(tally.moviePlays, 'play')} · ${hoursLabel(rt.movie)} h`],
      [tally.shows, 'Shows', `${hoursLabel(rt.tv)} h of television`],
      [tally.episodes, 'Episodes', plural(tally.episodePlays, 'play')],
      [tally.plays, 'Plays'],
      [tally.rewatches, 'Rewatches'],
      [days.size, 'Active days'],
      [plural(longestStreak(days.keys()), 'day'), 'Longest streak'],
    ])}

    ${days.size ? chapter('Viewing activity', `
      <div class="panel">${heatmap(days, calendarFrom, end)}</div>
      <h3 class="wrap-sub">By weekday</h3>
      <div class="panel">${columnChart(weekdays.map((value, i) => ({
        label: DOW_SHORT[i], value, info: `${DOW_SHORT[i]} · ${plural(value, 'play')}`,
      })), { label: 'Plays by weekday' })}</div>`, {
      note: calendarFrom > start ? 'calendar shows the latest 12 months' : '',
      reveal: false,
    }) : ''}

    ${watches.length ? chapter('Movies and television', splitBar(rt, tally.moviePlays, tally.episodePlays), { reveal: false }) : ''}

    ${scores.length ? chapter('Your ratings', `<div class="panel">${ratingChart(scores)}</div>`, {
      note: `${plural(scores.length, 'rating')} · average ★ ${avg.toFixed(1)}`,
      reveal: false,
    }) : ''}

    ${watches.length ? chapter('Most watched', `<div class="wrap-cols">
      <div><h3 class="wrap-sub">Films</h3>${rankedList(titles.filter(t => t.type === 'movie'), art, ratings, { empty: 'No films in this period.' })}</div>
      <div><h3 class="wrap-sub">Shows</h3>${rankedList(titles.filter(t => t.type === 'tv'), art, ratings, { empty: 'No shows in this period.' })}</div>
    </div>`, { reveal: false }) : ''}

    ${genres.length ? chapter('Favourite genres', genreList(genres, tally.plays), { reveal: false }) : ''}`;
}

export async function render(params = {}) {
  const history = await store.getHistory();

  if (history.length === 0) {
    return `<div class="page">
      <h1 class="sr-only">Statistics</h1>
      ${emptyState({
        title: 'No numbers yet',
        text: 'Log a few watches and this page fills with your own charts.',
        iconName: 'chart',
      })}
    </div>`;
  }

  state = readState(params);
  const first = history.map(dayOf).filter(Boolean).sort()[0];

  return `<div class="page stats">
    <div class="page-head">
      <div>
        <h1 class="page-title">Statistics</h1>
        <p class="page-sub">${plural(history.length, 'play')} logged${first ? ` since ${formatDay(first)}` : ''}.</p>
      </div>
    </div>

    <div class="stats-controls">
      <fieldset class="segmented stats-periods">
        <legend class="sr-only">Period</legend>
        ${PERIODS.map(([id, label]) => `
          <label><input type="radio" name="stats-period" value="${id}" ${state.period === id ? 'checked' : ''}><span>${label}</span></label>`).join('')}
      </fieldset>
      <div class="stats-range" id="stats-range" ${state.period === 'custom' ? '' : 'hidden'}>
        <label class="field"><span class="label">From</span><input type="date" class="input" id="stats-from" value="${state.from}"></label>
        <label class="field"><span class="label">To</span><input type="date" class="input" id="stats-to" value="${state.to}"></label>
      </div>
    </div>

    <div id="stats-body">${await body()}</div>
  </div>`;
}

export function init() {
  const host = document.getElementById('stats-body');
  if (!host) return;

  bindCharts(host);
  let latest = 0;

  const update = async () => {
    const query = new URLSearchParams();
    if (state.period !== 'all') query.set('period', state.period);
    if (state.period === 'custom') {
      query.set('from', state.from);
      query.set('to', state.to);
    }
    // Keeps the period across reloads without adding history entries.
    const search = query.toString();
    history.replaceState(history.state, '', `#/stats${search ? `?${search}` : ''}`);

    const request = ++latest;
    const html = await body();
    if (request !== latest || !host.isConnected) return;
    host.innerHTML = html;
    bindCharts(host);
  };

  document.querySelectorAll('input[name="stats-period"]').forEach(input => {
    input.addEventListener('change', () => {
      state.period = input.value;
      document.getElementById('stats-range').hidden = state.period !== 'custom';
      update();
    });
  });

  for (const key of ['from', 'to']) {
    document.getElementById(`stats-${key}`)?.addEventListener('change', event => {
      if (!validDay(event.target.value) || event.target.value < '1970-01-02') return;
      state[key] = event.target.value;
      update();
    });
  }
}
