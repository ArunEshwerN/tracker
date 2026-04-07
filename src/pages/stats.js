import * as store from '../store.js';
import { formatRuntimeLong, isWithinDays, groupBy, formatDate } from '../utils.js';

export async function render() {
  const history = await store.getHistory();
  const ratings = await store.getRatings();

  // Split by type
  const movieWatches = history.filter(h => h.mediaType === 'movie');
  const episodeWatches = history.filter(h => h.mediaType === 'episode');

  // Runtime calculations (estimate if no cache)
  let movieMinutes = 0, epMinutes = 0;
  for (const h of movieWatches) {
    const c = await store.getCached(h.tmdbId, 'movie');
    movieMinutes += c?.runtime || 120;
  }
  for (const h of episodeWatches) {
    epMinutes += 45; // avg episode
  }
  const totalMinutes = movieMinutes + epMinutes;
  const movieRT = formatRuntimeLong(movieMinutes);
  const epRT = formatRuntimeLong(epMinutes);
  const totalRT = formatRuntimeLong(totalMinutes);

  // Period stats
  const periods = [7, 30];
  const periodStats = periods.map(days => {
    const m = movieWatches.filter(h => isWithinDays(h.watchedAt, days));
    const e = episodeWatches.filter(h => isWithinDays(h.watchedAt, days));
    return { days, movies: m.length, episodes: e.length, total: m.length + e.length };
  });

  // Rating distribution
  const allRatings = Object.values(ratings).map(r => r.rating).filter(Boolean);
  const ratingDist = Array.from({ length: 10 }, (_, i) => ({ val: i + 1, count: allRatings.filter(r => r === i + 1).length }));
  const maxRCount = Math.max(...ratingDist.map(r => r.count), 1);

  // Most watched (by unique tmdbId)
  const movieCounts = {};
  movieWatches.forEach(h => { movieCounts[h.tmdbId] = movieCounts[h.tmdbId] || { title: h.title, count: 0 }; movieCounts[h.tmdbId].count++; });
  const topMovies = Object.entries(movieCounts).sort((a, b) => b[1].count - a[1].count).slice(0, 10);

  const showCounts = {};
  episodeWatches.forEach(h => { showCounts[h.showTmdbId] = showCounts[h.showTmdbId] || { title: h.showTitle, count: 0 }; showCounts[h.showTmdbId].count++; });
  const topShows = Object.entries(showCounts).sort((a, b) => b[1].count - a[1].count).slice(0, 10);

  // Heatmap data (past 365 days)
  const heatmapData = {};
  history.forEach(h => { const d = h.watchedAt?.slice(0, 10); if (d) heatmapData[d] = (heatmapData[d] || 0) + 1; });
  const heatmapWeeks = [];
  const today = new Date();
  for (let w = 52; w >= 0; w--) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(today);
      date.setDate(date.getDate() - (w * 7 + (6 - d)));
      const key = date.toISOString().slice(0, 10);
      const count = heatmapData[key] || 0;
      const level = count === 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 2 : count <= 5 ? 3 : count <= 8 ? 4 : 5;
      week.push({ key, count, level });
    }
    heatmapWeeks.push(week);
  }

  return `<div class="page">
    <h1 class="page-title">Stats</h1>

    <div class="section">
      <div class="section__title">All-Time Watch Time</div>
      <div class="stats-row" style="margin-top:12px">
        <div class="stat-card stat-card--accent"><div class="stat-card__label">Total</div><div class="stat-card__value">${totalRT.hours}h</div><div class="stat-card__sub">${totalRT.days} days · ${totalRT.weeks} weeks · ${totalRT.months} months</div></div>
        <div class="stat-card stat-card--blue"><div class="stat-card__label">Movies</div><div class="stat-card__value">${movieRT.hours}h</div><div class="stat-card__sub">${movieWatches.length} plays · ${new Set(movieWatches.map(h=>h.tmdbId)).size} unique</div></div>
        <div class="stat-card" style="border-left:3px solid var(--purple)"><div class="stat-card__label">TV Episodes</div><div class="stat-card__value">${epRT.hours}h</div><div class="stat-card__sub">${episodeWatches.length} episodes · ${new Set(episodeWatches.map(h=>h.showTmdbId)).size} shows</div></div>
      </div>
    </div>

    <div class="section">
      <div class="section__title">Period Stats</div>
      <div class="stats-row" style="margin-top:12px">
        ${periodStats.map(p => `<div class="stat-card"><div class="stat-card__label">Past ${p.days} Days</div><div class="stat-card__value">${p.total}</div><div class="stat-card__sub">${p.movies} movies · ${p.episodes} episodes</div></div>`).join('')}
      </div>
      <div style="margin-top:8px">
        <label class="form-label">Custom period (days):</label>
        <input type="number" class="form-input" id="custom-period" min="1" max="3650" value="90" style="width:120px;display:inline-block">
        <span id="custom-result" style="margin-left:12px;font-size:13px;color:var(--text-sec)"></span>
      </div>
    </div>

    <div class="section">
      <div class="section__title">Activity (Past Year)</div>
      <div class="heatmap" style="margin-top:8px">
        ${heatmapWeeks.map(week => `<div class="heatmap__week">${week.map(d => `<div class="heatmap__day heatmap__day--${d.level}" title="${d.key}: ${d.count} watches"></div>`).join('')}</div>`).join('')}
      </div>
    </div>

    <div class="section">
      <div class="section__title">Rating Distribution</div>
      <div style="display:flex;gap:4px;align-items:flex-end;height:100px;margin-top:12px">
        ${ratingDist.map(r => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px">
          <span style="font-size:11px;color:var(--text-sec)">${r.count}</span>
          <div style="width:100%;background:var(--accent);border-radius:2px;height:${(r.count/maxRCount)*80}px;min-height:${r.count>0?4:0}px"></div>
          <span style="font-size:11px;font-family:var(--mono);color:var(--text-muted)">${r.val}</span>
        </div>`).join('')}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px">
      <div class="section">
        <div class="section__title">Most Watched Movies</div>
        ${topMovies.length === 0 ? '<div class="empty-state" style="padding:20px"><div class="empty-state__text">No data yet</div></div>' :
          topMovies.map(([id, d], i) => `<div class="media-row"><div class="media-row__info"><div class="media-row__title"><span style="color:var(--text-muted);font-family:var(--mono);margin-right:8px">${i+1}</span><a href="#/movie/${id}">${d.title || '#'+id}</a></div></div><div class="media-row__plays">×${d.count}</div></div>`).join('')}
      </div>
      <div class="section">
        <div class="section__title">Most Watched Shows</div>
        ${topShows.length === 0 ? '<div class="empty-state" style="padding:20px"><div class="empty-state__text">No data yet</div></div>' :
          topShows.map(([id, d], i) => `<div class="media-row"><div class="media-row__info"><div class="media-row__title"><span style="color:var(--text-muted);font-family:var(--mono);margin-right:8px">${i+1}</span><a href="#/show/${id}">${d.title || '#'+id}</a></div></div><div class="media-row__plays">${d.count} eps</div></div>`).join('')}
      </div>
    </div>
  </div>`;
}

export function init() {
  const input = document.getElementById('custom-period');
  const result = document.getElementById('custom-result');
  if (input && result) {
    const calc = async () => {
      const days = parseInt(input.value) || 0;
      const history = await store.getHistory();
      const m = history.filter(h => h.mediaType === 'movie' && isWithinDays(h.watchedAt, days)).length;
      const e = history.filter(h => h.mediaType === 'episode' && isWithinDays(h.watchedAt, days)).length;
      result.textContent = `${m + e} watches (${m} movies, ${e} episodes)`;
    };
    calc();
    input.addEventListener('input', calc);
  }
}
