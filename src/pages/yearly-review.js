/* Yearly Review — the story of one year of watching. */

import * as store from '../core/store.js';
import { navigate } from '../core/router.js';
import { applyArtAccent } from '../core/palette.js';
import { plural } from '../core/utils.js';
import { emptyState } from '../ui/card.js';
import {
  MONTH_NAMES, DOW_SHORT, dayOf, formatDay, collectTitles, countWatches, loadArt,
  posterUrl, runtimeMinutes, hoursLabel, estimateNote, genreTally, ratingsBetween,
  average, byDay, biggestDay, longestStreak, columnChart, heatmap, ratingChart,
  bindCharts, rankedList, figures, chapter, wrapNav, bindWrapNav, feature, posterGrid,
  highestRated, discoveriesAndRewatches, genresAndSplit,
} from './review-shared.js';

let ctx = null;

export async function render(params = {}) {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  const counts = {};
  for (const h of history) {
    const y = dayOf(h).slice(0, 4);
    if (y) counts[y] = (counts[y] || 0) + 1;
  }
  const years = Object.keys(counts).sort().reverse();

  const nowYear = String(new Date().getFullYear());
  const requested = /^\d{4}$/.test(params.year || '') ? params.year : null;
  const year = requested || (counts[nowYear] ? nowYear : years[0]) || nowYear;

  const older = years.find(y => y < year) || null;
  const newer = [...years].reverse().find(y => y > year) || null;
  const listed = counts[year] ? years : [...years, year].sort().reverse();
  ctx = { year, older, newer, poster: null };

  const nav = wrapNav({
    unit: 'year',
    older,
    newer,
    options: listed.map(y => ({ value: y, selected: y === year, label: `${y} · ${counts[y] || 0}` })),
    link: { href: '#/monthly-review', label: 'Monthly wraps' },
  });

  const watches = history.filter(h => dayOf(h).startsWith(year));

  if (watches.length === 0) {
    return `<div class="page review">${nav}
      <h1 class="sr-only">${year}</h1>
      ${emptyState({ title: `No activity in ${year}`, text: 'Pick another year above.', iconName: 'film' })}
    </div>`;
  }

  const titles = collectTitles(watches);
  const art = await loadArt(titles);
  const days = byDay(watches);
  const tally = countWatches(watches, history);
  const rt = runtimeMinutes(watches, art);
  const movies = titles.filter(t => t.type === 'movie');
  const shows = titles.filter(t => t.type === 'tv');

  const scores = ratingsBetween(ratings, `${year}-01-01`, `${year}-12-31`);
  const avg = average(scores);

  const top = titles[0];
  const best = highestRated(titles, ratings);
  const peak = biggestDay(days);
  ctx.poster = posterUrl(art.get(top.key));

  const byMonth = MONTH_NAMES.map(() => 0);
  const weekdays = DOW_SHORT.map(() => 0);
  for (const [key, list] of days) {
    byMonth[Number(key.slice(5, 7)) - 1] += list.length;
    weekdays[(new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7] += list.length;
  }
  const peakMonth = byMonth.indexOf(Math.max(...byMonth));

  return `<div class="page review">
    ${nav}

    <header class="wrap-hero" data-reveal>
      <h1 class="wrap-hero__title">Your ${year}</h1>
      <p class="wrap-hero__lede">${plural(titles.length, 'title')} · ${hoursLabel(rt.total)} hours</p>
      ${figures([
        [tally.plays, 'Plays', `${tally.moviePlays} film · ${tally.episodePlays} episode`],
        [tally.films, 'Films'],
        [tally.shows, 'Shows', plural(tally.episodes, 'episode')],
        [days.size, 'Active days'],
        avg ? [`★ ${avg.toFixed(1)}`, 'Average rating', `${scores.length} rated`] : null,
      ])}
      <p class="wrap-note">${estimateNote(rt)}</p>
    </header>

    ${chapter('Most watched', `${feature(top, art, ratings)}
      <div class="wrap-cols">
        <div><h3 class="wrap-sub">Movies</h3>${rankedList(movies, art, ratings, { empty: 'No movies this year.' })}</div>
        <div><h3 class="wrap-sub">Shows</h3>${rankedList(shows, art, ratings, { empty: 'No shows this year.' })}</div>
      </div>`)}

    ${best.list.length ? chapter('Highest rated', `${posterGrid(best.list, art, ratings)}
      ${scores.length ? `<h3 class="wrap-sub">How you rated</h3>${ratingChart(scores)}` : ''}`, { note: best.note, reveal: false }) : ''}
    ${!best.list.length && scores.length ? chapter('How you rated', ratingChart(scores)) : ''}

    ${chapter('Your viewing rhythm', `<h3 class="wrap-sub">By month</h3>
      ${columnChart(byMonth.map((value, i) => ({
        label: MONTH_NAMES[i].slice(0, 3),
        value,
        info: `${MONTH_NAMES[i]} · ${plural(value, 'play')}${value ? ' · opens monthly wrap' : ''}`,
        data: value ? `data-month="${year}-${String(i + 1).padStart(2, '0')}"` : '',
      })), { label: 'Plays by month', hint: 'Select a month to open its wrap', className: 'cols--months' })}
      <div class="wrap-cols">
        <div>
          <h3 class="wrap-sub">By weekday</h3>
          ${columnChart(weekdays.map((value, i) => ({
            label: DOW_SHORT[i], value, info: `${DOW_SHORT[i]} · ${plural(value, 'play')}`,
          })), { label: 'Plays by weekday' })}
        </div>
        <div>${figures([
          [MONTH_NAMES[peakMonth], 'Busiest month', plural(byMonth[peakMonth], 'play')],
          [plural(peak.count, 'play'), 'Biggest day', formatDay(peak.key, { month: 'short', day: 'numeric' })],
          [plural(longestStreak(days.keys()), 'day'), 'Longest streak'],
          [DOW_SHORT[weekdays.indexOf(Math.max(...weekdays))], 'Favourite weekday'],
        ])}</div>
      </div>`)}

    ${chapter('What you watched', genresAndSplit(genreTally(watches, art), tally, rt))}

    ${chapter('New and familiar', discoveriesAndRewatches({ titles, watches, history, counts: tally, art, ratings }))}

    ${chapter(`Every day of ${year}`, heatmap(days, `${year}-01-01`, `${year}-12-31`, { label: `Every day of ${year}` }), { reveal: false })}

    ${chapter('Everything watched', posterGrid(titles, art, ratings), { note: plural(titles.length, 'title'), reveal: false })}
  </div>`;
}

export function init() {
  if (!ctx) return;

  bindWrapNav('yearly-review', ctx, navigate);
  if (ctx.poster) applyArtAccent(ctx.poster);
  bindCharts(document);

  // A full year opens on January, not on the empty weeks at its end.
  const scroller = document.querySelector('.hm__scroll');
  if (scroller) scroller.scrollLeft = 0;

  document.querySelectorAll('.cols__c[data-month]').forEach(el => {
    el.addEventListener('click', () => navigate(`/monthly-review/${el.dataset.month}`));
  });
}
