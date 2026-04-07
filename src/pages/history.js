import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, escapeHtml, isWithinDays } from '../utils.js';
import { showToast } from '../components/toast.js';

const DAYS_PER_PAGE = 14;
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
  renderList();
  document.getElementById('h-search')?.addEventListener('input', e => { searchQ = e.target.value.trim().toLowerCase(); currentPage = 1; renderList(); });
  document.getElementById('h-type')?.addEventListener('change', e => { filterType = e.target.value; currentPage = 1; renderList(); });
  document.getElementById('h-sort')?.addEventListener('change', e => { sortBy = e.target.value; currentPage = 1; renderList(); });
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
    items.sort((a, b) => sortDir === 'desc' ? b._rating - a._rating : a._rating - b._rating);
  } else {
    items.sort((a, b) => sortDir === 'desc' ? new Date(b.watchedAt) - new Date(a.watchedAt) : new Date(a.watchedAt) - new Date(b.watchedAt));
  }
  return items;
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

async function renderList() {
  const filtered = await getFiltered();
  const days = groupByDay(filtered);
  const totalPages = Math.ceil(days.length / DAYS_PER_PAGE) || 1;
  if (currentPage > totalPages) currentPage = totalPages;
  const pageDays = days.slice((currentPage - 1) * DAYS_PER_PAGE, currentPage * DAYS_PER_PAGE);
  const container = document.getElementById('h-list');

  if (filtered.length === 0) {
    container.innerHTML = '<div class="empty-state"><div class="empty-state__icon">📋</div><div class="empty-state__title">No history found</div></div>';
    document.getElementById('h-pagination').innerHTML = '';
    return;
  }

  container.className = showDividers ? '' : 'history-no-dividers';
  const dayBlocks = [];
  for (const [dayKey, items] of pageDays) {
    let dayMins = 0;
    items.forEach(h => { dayMins += h.mediaType === 'movie' ? 120 : 45; });

    const cards = [];
    for (const h of items) {
      const isEp = h.mediaType === 'episode';
      const route = isEp ? `/episode/${h.showTmdbId}/${h.seasonNumber}/${h.episodeNumber}` : `/movie/${h.tmdbId}`;
      const rating = await store.getRating(isEp ? h.showTmdbId : h.tmdbId, isEp ? 'tv' : 'movie', isEp ? h.seasonNumber : null, isEp ? h.episodeNumber : null);

      let title, subtitle;
      if (isEp) {
        const epName = h.title || '';
        title = `${h.seasonNumber}x${String(h.episodeNumber).padStart(2,'0')} ${escapeHtml(epName)}`;
        const showCache = await store.getCached(h.showTmdbId, 'tv');
        const yr = showCache?.first_air_date?.slice(0,4) || '';
        const endYr = showCache?.status === 'Ended' ? showCache?.last_air_date?.slice(0,4) : '';
        subtitle = `${escapeHtml(h.showTitle||'')} (${yr}${endYr?'–'+endYr:'–'})`;
      } else {
        const movieCache = await store.getCached(h.tmdbId, 'movie');
        const yr = movieCache?.release_date?.slice(0,4) || '';
        title = `${escapeHtml(h.title || 'Unknown')}${yr ? ' ('+yr+')' : ''}`;
        subtitle = '';
      }

      let posterHtml = '', isLandscape = false;
      if (isEp) {
        isLandscape = true;
        const showCache = await store.getCached(h.showTmdbId, 'tv');
        if (h.stillPath) {
          posterHtml = `<img src="${api.IMG.still(h.stillPath)}">`;
        } else if (showCache?.backdrop_path) {
          posterHtml = `<img src="${api.IMG.backdrop(showCache.backdrop_path)}">`;
        } else if (h.posterPath) {
          posterHtml = `<img src="${api.IMG.poster(h.posterPath, 'w342')}">`; isLandscape = false;
        } else { posterHtml = `<div class="no-poster" style="aspect-ratio:16/9;font-size:10px">${escapeHtml(h.showTitle || '?')}</div>`; }
      } else {
        const movieCache = await store.getCached(h.tmdbId, 'movie');
        const poster = movieCache?.poster_path || h.posterPath;
        if (poster) { posterHtml = `<img src="${api.IMG.poster(poster, 'w342')}">`; }
        else { posterHtml = `<div class="no-poster" style="aspect-ratio:2/3;font-size:10px">${escapeHtml(h.title || '?')}</div>`; }
      }

      cards.push(`<div class="history-card ${isLandscape ? 'history-card--landscape' : ''}" data-href="#${route}" data-watch-id="${h.id}">
        <div class="history-card__img ${isLandscape ? 'history-card__img--landscape' : 'history-card__img--portrait'}">
          ${posterHtml}
          ${rating ? `<span class="history-card__rating">★${rating}</span>` : ''}
          <button class="history-card__remove" data-rm="${h.id}" title="Remove">✕</button>
        </div>
        <div class="history-card__details">
          <div class="history-card__title">${title}</div>
          ${subtitle ? `<div class="history-card__badge">${subtitle}</div>` : ''}
          <div class="history-card__time">${fmtTime(h.watchedAt)}</div>
        </div>
      </div>`);
    }

    dayBlocks.push(`<div class="history-day">
      <div class="history-day__divider">
        <span class="history-day__date">${fmtDayLabel(dayKey)}</span>
        <span class="history-day__runtime">${formatRuntime(dayMins)}</span>
      </div>
      <div class="history-day__items">${cards.join('')}</div>
    </div>`);
  }
  container.innerHTML = dayBlocks.join('');

  container.querySelectorAll('.history-card[data-href]').forEach(card => {
    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => { if (!e.target.closest('[data-rm]')) location.hash = card.dataset.href.replace('#',''); });
  });
  container.querySelectorAll('[data-rm]').forEach(btn => {
    btn.addEventListener('click', async (e) => { e.stopPropagation(); await store.removeWatch(btn.dataset.rm); showToast('Removed','success'); renderList(); });
  });

  const pagEl = document.getElementById('h-pagination');
  if (totalPages <= 1) { pagEl.innerHTML = ''; return; }
  let pag = `<button class="pagination__btn" ${currentPage===1?'disabled':''} data-p="${currentPage-1}">‹ Prev</button>`;
  pag += `<span style="font-size:13px;color:var(--text-sec);padding:0 8px">Page ${currentPage} of ${totalPages}</span>`;
  pag += `<button class="pagination__btn" ${currentPage===totalPages?'disabled':''} data-p="${currentPage+1}">Next ›</button>`;
  pagEl.innerHTML = pag;
  pagEl.querySelectorAll('[data-p]').forEach(btn => {
    btn.addEventListener('click', () => { currentPage = parseInt(btn.dataset.p); renderList(); window.scrollTo(0, 0); });
  });
}
