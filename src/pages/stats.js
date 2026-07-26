import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatRuntimeSmart, formatRuntimeLong, isWithinDays, escapeHtml, plural, formatDate,
} from '../core/utils.js';
import { stat, section, emptyState } from '../ui/card.js';

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function runtimeOf(entry, cached) {
  if (entry.mediaType === 'movie') return Number(cached?.runtime) || 120;
  const hint = Array.isArray(cached?.episode_run_time)
    ? cached.episode_run_time.find(value => Number(value) > 0)
    : null;
  return Number(hint) || 45;
}

export async function render() {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  if (history.length === 0) {
    return `<div class="page">${emptyState({
      title: 'No numbers yet',
      text: 'Log a few watches and this page fills with your own charts.',
      iconName: 'chart',
    })}</div>`;
  }

  const movies = history.filter(entry => entry.mediaType === 'movie');
  const episodes = history.filter(entry => entry.mediaType === 'episode');

  // Imports without a real date land on the Unix epoch — ignore those when
  // working out when this library actually starts.
  const firstDated = [...history]
    .map(entry => entry.watchedAt)
    .filter(value => typeof value === 'string' && !value.startsWith('1970-01-01'))
    .sort()[0] || null;

  let movieMinutes = 0;
  for (const entry of movies) {
    movieMinutes += runtimeOf(entry, await store.getCached(entry.tmdbId, 'movie'));
  }

  let episodeMinutes = 0;
  for (const entry of episodes) {
    episodeMinutes += runtimeOf(entry, await store.getCached(entry.showTmdbId, 'tv'));
  }

  const totalMinutes = movieMinutes + episodeMinutes;
  const total = formatRuntimeLong(totalMinutes);

  /* ---- rating distribution ---- */
  const scores = Object.values(ratings).map(row => row.rating).filter(Boolean);
  const distribution = Array.from({ length: 10 }, (_, index) => ({
    value: index + 1,
    count: scores.filter(score => score === index + 1).length,
  }));
  const peakCount = Math.max(...distribution.map(row => row.count), 1);
  const averageScore = scores.length
    ? (scores.reduce((sum, value) => sum + value, 0) / scores.length).toFixed(1)
    : '—';

  /* ---- year of activity ---- */
  const perDay = {};
  for (const entry of history) {
    const key = entry.watchedAt?.slice(0, 10);
    if (key) perDay[key] = (perDay[key] || 0) + 1;
  }

  const weeks = [];
  const monthMarks = [];
  const today = new Date();

  for (let weekIndex = 52; weekIndex >= 0; weekIndex--) {
    const week = [];

    for (let day = 0; day < 7; day++) {
      const date = new Date(today);
      date.setDate(date.getDate() - (weekIndex * 7 + (6 - day)));

      const key = date.toISOString().slice(0, 10);
      const count = perDay[key] || 0;

      week.push({
        key,
        count,
        level: count === 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : count <= 8 ? 4 : 5,
      });
    }

    const first = new Date(`${week[0].key}T12:00:00`);
    monthMarks.push(first.getDate() <= 7 ? first.toLocaleDateString('en-US', { month: 'short' }) : '');
    weeks.push(week);
  }

  /* ---- weekday shape ---- */
  const weekday = [0, 0, 0, 0, 0, 0, 0];
  for (const entry of history) {
    const key = entry.watchedAt?.slice(0, 10);
    if (!key) continue;
    weekday[(new Date(`${key}T12:00:00`).getDay() + 6) % 7] += 1;
  }
  const weekdayPeak = Math.max(...weekday, 1);

  /* ---- streaks ---- */
  const days = Object.keys(perDay).sort();
  let best = 0;
  let run = 0;
  let previous = null;

  for (const day of days) {
    if (previous) {
      const next = new Date(`${previous}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      run = next.toISOString().slice(0, 10) === day ? run + 1 : 1;
    } else {
      run = 1;
    }

    best = Math.max(best, run);
    previous = day;
  }

  /* ---- most watched ---- */
  const movieCounts = {};
  for (const entry of movies) {
    movieCounts[entry.tmdbId] = movieCounts[entry.tmdbId] || { title: entry.title, count: 0 };
    movieCounts[entry.tmdbId].count += 1;
  }

  const showCounts = {};
  for (const entry of episodes) {
    showCounts[entry.showTmdbId] = showCounts[entry.showTmdbId] || { title: entry.showTitle, count: 0 };
    showCounts[entry.showTmdbId].count += 1;
  }

  const topMovies = await decorate(Object.entries(movieCounts), 'movie');
  const topShows = await decorate(Object.entries(showCounts), 'tv');

  /* ---- split ---- */
  const moviePct = totalMinutes ? (movieMinutes / totalMinutes) * 100 : 0;

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Your <em>numbers</em></h1>
        <p class="page-sub">
          ${plural(history.length, 'play')} logged${firstDated ? ` since ${formatDate(firstDated)}` : ''}.
        </p>
      </div>
    </div>

    <div class="stat-grid" data-reveal>
      ${stat({
        label: 'Total screen time',
        value: formatRuntimeSmart(totalMinutes),
        sub: `${total.days} days · ${total.weeks} weeks · ${total.months} months`,
        tone: 'accent',
      })}
      ${stat({
        label: 'Films',
        value: formatRuntimeSmart(movieMinutes),
        sub: `${plural(movies.length, 'play')} · ${new Set(movies.map(e => e.tmdbId)).size} unique`,
        tone: 'sky',
      })}
      ${stat({
        label: 'Television',
        value: formatRuntimeSmart(episodeMinutes),
        sub: `${plural(episodes.length, 'episode')} · ${new Set(episodes.map(e => e.showTmdbId)).size} shows`,
        tone: 'iris',
      })}
      ${stat({
        label: 'Longest streak',
        value: plural(best, 'day'),
        sub: `${plural(days.length, 'day')} with something watched`,
        tone: 'coral',
      })}
    </div>

    ${section({
      title: 'Films vs television',
      body: `<div class="panel">
        <div class="split">
          ${movieMinutes > 0 ? `<div class="split__m" style="width:${moviePct.toFixed(1)}%">${moviePct >= 9 ? `${moviePct.toFixed(0)}%` : ''}</div>` : ''}
          ${episodeMinutes > 0 ? `<div class="split__t" style="width:${(100 - moviePct).toFixed(1)}%">${(100 - moviePct) >= 9 ? `${(100 - moviePct).toFixed(0)}%` : ''}</div>` : ''}
        </div>
        <div class="split-legend">
          <span><span class="split-dot" style="background:var(--sky)"></span>Films · ${formatRuntimeSmart(movieMinutes)}</span>
          <span><span class="split-dot" style="background:var(--iris)"></span>Television · ${formatRuntimeSmart(episodeMinutes)}</span>
        </div>
      </div>`,
    })}

    ${section({
      title: 'A year of watching',
      body: `<div class="panel">
        <div class="heat-frame">
          <div class="heat-dows">
            ${DOW.map((day, index) => `<span>${index % 2 === 1 ? day : ''}</span>`).join('')}
          </div>
          <div class="heat-scroll">
            <div class="heat-months">
              ${monthMarks.map(mark => `<span style="width:17px;flex:0 0 17px">${mark}</span>`).join('')}
            </div>
            <div class="heat">
              ${weeks.map(week => `<div class="heat__w">
                ${week.map(day => `<span class="heat__d heat__d--${day.level}"
                        data-tip="${day.key}&#10;${plural(day.count, 'play')}"></span>`).join('')}
              </div>`).join('')}
            </div>
          </div>
        </div>
        <div class="heat-legend">
          Quiet
          ${[0, 1, 2, 3, 4, 5].map(level => `<span class="heat__d heat__d--${level}"></span>`).join('')}
          Binge
        </div>
      </div>`,
    })}

    <div class="two-col">
      ${section({
        title: 'How you score things',
        body: `<div class="panel">
          <div class="histo">
            ${distribution.map((row, index) => `
              <div class="histo__c ${row.count === peakCount && row.count > 0 ? 'histo__c--peak' : ''}">
                <span class="histo__n">${row.count || ''}</span>
                <span class="histo__b" style="height:${(row.count / peakCount) * 100}%;animation-delay:${index * 40}ms"></span>
                <span class="histo__x">${row.value}</span>
              </div>`).join('')}
          </div>
          <div class="split-legend" style="margin-top:16px">
            <span>${plural(scores.length, 'rating')} given</span>
            <span>Average <b>${averageScore}</b></span>
          </div>
        </div>`,
      })}

      ${section({
        title: 'Your week',
        body: `<div class="panel">
          <div class="histo">
            ${weekday.map((count, index) => `
              <div class="histo__c ${count === weekdayPeak ? 'histo__c--peak' : ''}">
                <span class="histo__n">${count || ''}</span>
                <span class="histo__b" style="height:${(count / weekdayPeak) * 100}%;background:linear-gradient(to top,color-mix(in srgb,var(--iris) 70%,#1a1050),var(--iris));animation-delay:${index * 45}ms"></span>
                <span class="histo__x">${DOW[index]}</span>
              </div>`).join('')}
          </div>
          <div class="split-legend" style="margin-top:16px">
            <span>Busiest day <b>${DOW[weekday.indexOf(weekdayPeak)]}</b></span>
            <span>${plural(weekdayPeak, 'play')}</span>
          </div>
        </div>`,
      })}
    </div>

    <div class="two-col">
      ${section({
        title: 'Most watched films',
        body: topMovies.length
          ? topMovies.map((row, index) => rankRow(row, index, `#/movie/${row.id}`, plural(row.count, 'play')))
            .join('')
          : '<p class="muted">Nothing yet.</p>',
      })}

      ${section({
        title: 'Most watched shows',
        body: topShows.length
          ? topShows.map((row, index) => rankRow(row, index, `#/show/${row.id}`, `${row.count} eps`))
            .join('')
          : '<p class="muted">Nothing yet.</p>',
      })}
    </div>

    ${section({
      title: 'Pick a window',
      body: `<div class="panel">
        <div class="field-row" style="align-items:flex-end">
          <div class="field" style="margin:0;max-width:200px">
            <label class="label" for="custom-period">Look back this many days</label>
            <input type="number" class="input" id="custom-period" min="1" max="3650" value="90">
          </div>
          <div id="custom-result" style="font-size:14px;color:var(--text-2);padding-bottom:10px"></div>
        </div>
      </div>`,
    })}
  </div>`;
}

function rankRow(row, index, href, meta) {
  return `<a class="row ${index < 3 ? 'row--top' : ''}" href="${href}" data-reveal>
    <span class="row__rank">${index + 1}</span>
    <span class="row__art">
      ${row.poster ? `<img src="${row.poster}" alt="" loading="lazy">` : `<span class="noart">${escapeHtml((row.title || '?').slice(0, 2))}</span>`}
    </span>
    <span class="row__body">
      <span class="row__title">${escapeHtml(row.title || `#${row.id}`)}</span>
      ${row.year ? `<span class="row__meta">${row.year}</span>` : ''}
    </span>
    <span class="row__num">${meta}</span>
  </a>`;
}

async function decorate(entries, type) {
  const top = entries.sort((a, b) => b[1].count - a[1].count).slice(0, 10);
  const out = [];

  for (const [id, data] of top) {
    const cached = await store.getCached(id, type);

    out.push({
      id,
      count: data.count,
      title: cached?.title || cached?.name || data.title,
      year: (cached?.release_date || cached?.first_air_date || '').slice(0, 4),
      poster: cached?.poster_path ? tmdb.IMG.poster(cached.poster_path, 'w185') : null,
    });
  }

  return out;
}

export function init() {
  const input = document.getElementById('custom-period');
  const output = document.getElementById('custom-result');
  if (!input || !output) return;

  const calculate = async () => {
    const days = parseInt(input.value, 10) || 0;
    const history = await store.getHistory();
    const inRange = history.filter(entry => isWithinDays(entry.watchedAt, days));

    const films = inRange.filter(entry => entry.mediaType === 'movie').length;
    const eps = inRange.filter(entry => entry.mediaType === 'episode').length;

    output.innerHTML = `<b>${plural(inRange.length, 'play')}</b> in the last ${plural(days, 'day')} —
      ${plural(films, 'film')} and ${plural(eps, 'episode')}.`;
  };

  calculate();
  input.addEventListener('input', calculate);
}
