import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, getYear, plural, relativeDay, episodeCode, yearRangeLabel } from '../core/utils.js';
import { showToast } from '../ui/toast.js';
import { emptyState, meter, stat } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { enhance } from '../ui/motion.js';

const TABS = [
  { key: 'watching', label: 'Watching', icon: 'eye' },
  { key: 'archived', label: 'Archived', icon: 'archive' },
  { key: 'dropped', label: 'Dropped', icon: 'ban' },
];

let activeTab = 'watching';
let sortMode = 'recent';

export async function render() {
  const all = await store.getAllProgress();
  const counts = Object.fromEntries(TABS.map(tab => [
    tab.key,
    Object.values(all).filter(entry => entry.status === tab.key).length,
  ]));

  return `<div class="page">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">Show <em>progress</em></h1>
        <p class="page-sub">Where you are in every series you have started.</p>
      </div>
      <select class="select" id="progress-sort" style="width:auto">
        <option value="recent">Most recently watched</option>
        <option value="closest">Closest to finishing</option>
        <option value="left">Most episodes left</option>
        <option value="alpha">Title A–Z</option>
      </select>
    </div>

    <div class="tabs" id="progress-tabs" data-reveal>
      ${TABS.map(tab => `
        <button class="tab ${tab.key === activeTab ? 'is-active' : ''}" data-tab="${tab.key}">
          ${tab.label} <span class="muted">${counts[tab.key]}</span>
        </button>`).join('')}
    </div>

    <div id="progress-summary"></div>
    <div id="progress-list"></div>
  </div>`;
}

export function init() {
  activeTab = 'watching';
  sortMode = 'recent';

  paint();

  document.getElementById('progress-tabs')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (!tab) return;

    activeTab = tab.dataset.tab;
    document.querySelectorAll('#progress-tabs .tab').forEach(item =>
      item.classList.toggle('is-active', item.dataset.tab === activeTab));

    paint();
  });

  document.getElementById('progress-sort')?.addEventListener('change', event => {
    sortMode = event.target.value;
    paint();
  });
}

async function paint() {
  const container = document.getElementById('progress-list');
  const summaryHost = document.getElementById('progress-summary');
  if (!container) return;

  container.innerHTML = '<div class="loading"><span class="spinner"></span> Reading your progress…</div>';

  const all = await store.getAllProgress();
  const entries = Object.entries(all).filter(([, entry]) => entry.status === activeTab);

  if (entries.length === 0) {
    summaryHost.innerHTML = '';
    container.innerHTML = emptyState({
      title: `No ${activeTab} shows`,
      iconName: activeTab === 'watching' ? 'tv' : activeTab === 'archived' ? 'archive' : 'ban',
      text: activeTab === 'watching'
        ? 'Open any series and hit Track to start following it here.'
        : 'Nothing has landed in this bucket yet.',
    });
    return;
  }

  // Fill in metadata for shows we have never fetched.
  const missing = [];
  for (const [showId] of entries) {
    if (!await store.getCached(parseInt(showId, 10), 'tv')) missing.push(showId);
  }

  if (missing.length > 0) {
    container.innerHTML = `<div class="loading"><span class="spinner"></span> Fetching details for ${plural(missing.length, 'show')}…</div>`;

    for (const showId of missing) {
      try {
        const data = await tmdb.getTV(parseInt(showId, 10));
        await store.setCache(parseInt(showId, 10), 'tv', data);
      } catch { /* keep going; the row falls back to stored titles */ }

      await new Promise(resolve => setTimeout(resolve, 300));
    }
  }

  const history = await store.getHistory();
  const rows = [];

  for (const [showId, entry] of entries) {
    const id = parseInt(showId, 10);
    const cached = await store.getCached(id, 'tv');
    const watched = await store.getShowWatchedEpisodes(id);

    const total = cached?.number_of_episodes || 0;
    const lastByTime = history.find(row => row.showTmdbId == id && row.mediaType === 'episode');

    let position = 0;
    if (lastByTime?.seasonNumber != null && cached?.seasons) {
      for (const season of cached.seasons.filter(item => item.season_number > 0)) {
        if (season.season_number < lastByTime.seasonNumber) position += season.episode_count || 0;
        else if (season.season_number === lastByTime.seasonNumber) { position += lastByTime.episodeNumber; break; }
      }
    }

    const complete = total > 0 && watched.length > 0 && watched.length % total === 0;
    const rounds = total > 0 ? Math.floor(watched.length / total) : 0;
    const percent = total > 0 ? Math.round(((complete ? total : position) / total) * 100) : 0;

    rows.push({
      id,
      entry,
      cached,
      title: cached?.name || entry.title || `Show #${showId}`,
      year: getYear(cached?.first_air_date),
      watchedCount: watched.length,
      total,
      remaining: Math.max(0, total - watched.length),
      percent,
      complete,
      rounds,
      lastByTime,
      lastTime: lastByTime ? new Date(lastByTime.watchedAt).getTime() : 0,
    });
  }

  rows.sort((a, b) => {
    if (sortMode === 'alpha') return a.title.localeCompare(b.title);
    if (sortMode === 'closest') return b.percent - a.percent || b.lastTime - a.lastTime;
    if (sortMode === 'left') return b.remaining - a.remaining;
    return (a.complete === b.complete ? 0 : a.complete ? 1 : -1) || b.lastTime - a.lastTime;
  });

  const episodesLeft = rows.reduce((sum, row) => sum + row.remaining, 0);
  const finished = rows.filter(row => row.complete).length;

  summaryHost.innerHTML = `<div class="stat-grid" data-reveal>
    ${stat({ label: 'Shows', value: rows.length, count: rows.length, tone: 'accent' })}
    ${stat({ label: 'Episodes to go', value: episodesLeft, count: episodesLeft, tone: 'coral' })}
    ${stat({ label: 'Finished runs', value: finished, count: finished, tone: 'mint' })}
    ${stat({
      label: 'Average completion',
      value: `${Math.round(rows.reduce((sum, row) => sum + row.percent, 0) / rows.length)}%`,
      tone: 'iris',
    })}
  </div>`;

  container.innerHTML = rows.map(row => `
    <div class="row" data-reveal>
      <a class="row__art" href="#/show/${row.id}">
        ${row.cached?.poster_path
          ? `<img src="${tmdb.IMG.poster(row.cached.poster_path, 'w185')}" alt="" loading="lazy">`
          : `<span class="noart">${escapeHtml(row.title.slice(0, 2))}</span>`}
      </a>

      <div class="row__body">
        <div class="row__title">
          <a href="#/show/${row.id}">${escapeHtml(row.title)}</a>
          ${row.year ? `<span class="muted"> (${escapeHtml(yearRangeLabel(row.cached) || row.year)})</span>` : ''}
        </div>
        <div class="row__meta">
          <span class="badge badge--${row.complete ? 'completed' : row.entry.status}">
            ${row.complete ? 'complete' : row.entry.status}
          </span>
          <span>${row.watchedCount}${row.total ? ` / ${row.total}` : ''} episodes</span>
          ${row.lastByTime
            ? `<span>Last ${episodeCode(row.lastByTime.seasonNumber, row.lastByTime.episodeNumber)} · ${relativeDay(row.lastByTime.watchedAt)}</span>`
            : ''}
          ${row.rounds > 1 ? `<span class="badge badge--gold">×${row.rounds} rewatch</span>` : ''}
        </div>
      </div>

      <div class="row__meter">
        ${meter(row.percent, { tone: row.complete ? 'mint' : '' })}
        <span class="row__num">${row.percent}%</span>
      </div>

      <div class="row__actions">
        ${TABS.filter(tab => tab.key !== activeTab).map(tab => `
          <button class="btn btn--sm ${tab.key === 'dropped' ? 'btn--danger' : ''}"
                  data-move="${tab.key}|${row.id}" title="${tab.label}">
            ${icon(tab.icon)}
          </button>`).join('')}
      </div>
    </div>`).join('');

  container.querySelectorAll('[data-move]').forEach(button => {
    button.addEventListener('click', async () => {
      const [status, showId] = button.dataset.move.split('|');
      await store.setProgress(showId, status);
      showToast(`Moved to ${status}`, 'success');
      paint();
    });
  });

  enhance(container);
  enhance(summaryHost);
}
