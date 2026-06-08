import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, escapeHtml, isWithinDays } from '../utils.js';
import { showToast } from '../components/toast.js';

const DAYS_PER_PAGE = 14;
const ITEMS_PER_PAGE = 60;
let currentPage = 1, filterType = 'all', searchQ = '', sortBy = 'date', sortDir = 'desc', showDividers = true;

export async function render() {
  return `<div class="page">
    <h1 class="page-title">History</h1>
    <div class="filters-bar">
      <input type="text" class="form-input" id="h-search" placeholder="Search…" style="width:200px">
      <select class="form-select" id="h-type"><option value="all">All</option><option value="movie">Movies</option><option value="episode">Episodes</option></select>
      <select class="form-select" id="h-sort"><option value="date">Last Watched</option><option value="rating">Rating</option></select>
      <select class="form-select" id="h-dir"><option value="desc">Newest First</option><option value="asc">Oldest First</option></select>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--text-sec);margin-left:auto;cursor:pointer">
        <input type="checkbox" id="h-dividers" checked style="accent-color:var(--accent)"> Day Dividers
      </label>
    </div>
    <div id="h-list"></div>
    <div id="h-pagination" class="pagination"></div>
  </div>`;
}

export function init() {
  currentPage = 1; filterType = 'all'; searchQ = ''; sortBy = 'date'; sortDir = 'desc'; showDividers = true;
  syncSortDirectionLabels();
  renderList();
  document.getElementById('h-search')?.addEventListener('input', e => { searchQ = e.target.value.trim().toLowerCase(); currentPage = 1; renderList(); });
  document.getElementById('h-type')?.addEventListener('change', e => { filterType = e.target.value; currentPage = 1; renderList(); });
  document.getElementById('h-sort')?.addEventListener('change', e => { sortBy = e.target.value; currentPage = 1; syncSortDirectionLabels(); renderList(); });
  document.getElementById('h-dir')?.addEventListener('change', e => { sortDir = e.target.value; currentPage = 1; renderList(); });
  document.getElementById('h-dividers')?.addEventListener('change', e => { showDividers = e.target.checked; renderList(); });
}

async function getFiltered() {
  let items = await store.getHistory();
  if (filterType !== 'all') items = items.filter(h => h.mediaType === filterType);
  if (searchQ) items = items.filter(h => (h.title || h.showTitle || '').toLowerCase().includes(searchQ));
  if (sortBy === 'rating') {
    for (let i = 0; i < items.length; i++) {
      const h = items[i];
      const isEp = h.mediaType === 'episode';
      const r = await store.getRating(isEp ? h.showTmdbId : h.tmdbId, isEp ? 'tv' : 'movie', isEp ? h.seasonNumber : null, isEp ? h.episodeNumber : null);
      items[i] = { ...h, _rating: r || 0 };
    }
    items.sort((a, b) => {
      if (sortDir === 'desc') return b._rating - a._rating || new Date(b.watchedAt) - new Date(a.watchedAt);
      return a._rating - b._rating || new Date(a.watchedAt) - new Date(b.watchedAt);
    });
  } else {
    items.sort((a, b) => sortDir === 'desc' ? new Date(b.watchedAt) - new Date(a.watchedAt) : new Date(a.watchedAt) - new Date(b.watchedAt));
  }
  return items;
}

function syncSortDirectionLabels() {
  const dirSelect = document.getElementById('h-dir');
  if (!dirSelect) return;
  const descOption = dirSelect.querySelector('option[value="desc"]');
  const ascOption = dirSelect.querySelector('option[value="asc"]');
  if (!descOption || !ascOption) return;

  if (sortBy === 'rating') {
    descOption.textContent = 'Highest Rated';
    ascOption.textContent = 'Lowest Rated';
  } else {
    descOption.textContent = 'Newest First';
    ascOption.textContent = 'Oldest First';
  }
}

function groupByDay(items) {
  const days = {};
  for (const h of items) {
    const key = h.watchedAt?.slice(0, 10) || '1970-01-01';
    if (!days[key]) days[key] = [];
    days[key].push(h);
  }
  return Object.entries(days).sort((a, b) => sortDir === 'desc' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]));
}

function fmtDayLabel(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' +
    d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

function getHistoryEntryRuntimeMinutes(entry, cached) {
  if (entry.mediaType === 'episode') {
    const hintedRuntime = Array.isArray(cached?.episode_run_time)
      ? cached.episode_run_time.map(value => Number(value)).find(value => Number.isFinite(value) && value > 0)
      : Number(cached?.last_episode_to_air?.runtime) || Number(cached?.next_episode_to_air?.runtime) || 0;
    return hintedRuntime || 45;
  }
  return Number(cached?.runtime) || 120;
}

async function renderHistoryCard(entry) {
  const isEpisode = entry.mediaType === 'episode';
  const route = isEpisode ? `/episode/${entry.showTmdbId}/${entry.seasonNumber}/${entry.episodeNumber}` : `/movie/${entry.tmdbId}`;
  const cacheKey = isEpisode ? entry.showTmdbId : entry.tmdbId;
  const cacheType = isEpisode ? 'tv' : 'movie';
  const cached = await store.getCached(cacheKey, cacheType);
  const display = await store.getHistoryEntryDisplay(entry, cached);
  const rating = await store.getRating(isEpisode ? entry.showTmdbId : entry.tmdbId, isEpisode ? 'tv' : 'movie', isEpisode ? entry.seasonNumber : null, isEpisode ? entry.episodeNumber : null);

  const title = isEpisode ? escapeHtml(display.detailLabel) : escapeHtml(display.itemTitle);
  const subtitle = isEpisode ? escapeHtml(display.itemTitle) : (display.detailLabel ? escapeHtml(display.detailLabel) : '');

  let posterHtml = '';
  let isLandscape = false;
  if (isEpisode) {
    isLandscape = true;
    if (entry.stillPath) {
      posterHtml = `<img src="${api.IMG.still(entry.stillPath)}">`;
    } else if (cached?.backdrop_path) {
      posterHtml = `<img src="${api.IMG.backdrop(cached.backdrop_path)}">`;
    } else if (entry.posterPath) {
      posterHtml = `<img src="${api.IMG.poster(entry.posterPath, 'w342')}">`;
      isLandscape = false;
    } else {
      posterHtml = `<div class="no-poster" style="aspect-ratio:16/9;font-size:10px">${escapeHtml(entry.showTitle || '?')}</div>`;
    }
  } else {
    const poster = cached?.poster_path || entry.posterPath;
    if (poster) posterHtml = `<img src="${api.IMG.poster(poster, 'w342')}">`;
    else posterHtml = `<div class="no-poster" style="aspect-ratio:2/3;font-size:10px">${escapeHtml(entry.title || '?')}</div>`;
  }

  return {
    runtimeMinutes: getHistoryEntryRuntimeMinutes(entry, cached),
    html: `<div class="history-card ${isLandscape ? 'history-card--landscape' : ''}" data-href="#${route}" data-watch-id="${entry.id}">
      <div class="history-card__img ${isLandscape ? 'history-card__img--landscape' : 'history-card__img--portrait'}">
        ${posterHtml}
        ${rating ? `<span class="history-card__rating">★${rating}</span>` : ''}
        <button class="history-card__remove" data-rm="${entry.id}" title="Remove">✕</button>
      </div>
      <div class="history-card__details">
        <div class="history-card__title">${title}</div>
        ${subtitle ? `<div class="history-card__badge">${subtitle}</div>` : ''}
        <div class="history-card__time">${fmtTime(entry.watchedAt)}</div>
      </div>
    </div>`,
  };
}

async function renderList() {
  const filtered = await getFiltered();
  const container = document.getElementById('h-list');
  const pagEl = document.getElementById('h-pagination');
  const useDayGroups = showDividers && sortBy === 'date';

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-state__icon">📋</div><div class="empty-state__title">No history found</div></div>';
    pagEl.innerHTML = '';
    return;
  }

  let totalPages = 1;
  if (useDayGroups) {
    const days = groupByDay(filtered);
    totalPages = Math.ceil(days.length / DAYS_PER_PAGE) || 1;
    if (currentPage > totalPages) currentPage = totalPages;
    const pageDays = days.slice((currentPage - 1) * DAYS_PER_PAGE, currentPage * DAYS_PER_PAGE);
    const dayBlocks = [];

    for (const [dayKey, items] of pageDays) {
      let dayMins = 0;
      const cards = [];

      for (const entry of items) {
        const card = await renderHistoryCard(entry);
        dayMins += card.runtimeMinutes;
        cards.push(card.html);
      }

      dayBlocks.push(`<div class="history-day">
        <div class="history-day__divider">
          <span class="history-day__date">${fmtDayLabel(dayKey)}</span>
          <span class="history-day__runtime">${formatRuntime(dayMins)}</span>
        </div>
        <div class="history-day__items">${cards.join('')}</div>
      </div>`);
    }

    container.className = '';
    container.innerHTML = dayBlocks.join('');
  } else {
    totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE) || 1;
    if (currentPage > totalPages) currentPage = totalPages;
    const pageItems = filtered.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);
    const cards = [];

    for (const entry of pageItems) {
      const card = await renderHistoryCard(entry);
      cards.push(card.html);
    }

    container.className = 'history-grid';
    container.innerHTML = cards.join('');
  }

  container.querySelectorAll('.history-card[data-href]').forEach(card => {
    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => { if (!e.target.closest('[data-rm]')) location.hash = card.dataset.href.replace('#',''); });
  });
  container.querySelectorAll('[data-rm]').forEach(btn => {
    btn.addEventListener('click', async (e) => { e.stopPropagation(); await store.removeWatch(btn.dataset.rm); showToast('Removed','success'); renderList(); });
  });

  if (totalPages <= 1) { pagEl.innerHTML = ''; return; }
  let pag = `<button class="pagination__btn" ${currentPage===1?'disabled':''} data-p="${currentPage-1}">‹ Prev</button>`;
  pag += `<span style="font-size:13px;color:var(--text-sec);padding:0 8px">Page ${currentPage} of ${totalPages}</span>`;
  pag += `<button class="pagination__btn" ${currentPage===totalPages?'disabled':''} data-p="${currentPage+1}">Next ›</button>`;
  pagEl.innerHTML = pag;
  pagEl.querySelectorAll('[data-p]').forEach(btn => {
    btn.addEventListener('click', () => { currentPage = parseInt(btn.dataset.p); renderList(); window.scrollTo(0, 0); });
  });
}
