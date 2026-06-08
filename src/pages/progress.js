import * as store from '../store.js';
import * as api from '../api.js';
import { escapeHtml, getYear } from '../utils.js';
import { showToast } from '../components/toast.js';

let filterStatus = 'watching';

export async function render() {
  return `<div class="page">
    <h1 class="page-title">TV Progress</h1>
    <div class="tabs" id="progress-tabs">
      <button class="tab ${filterStatus==='watching'?'active':''}" data-s="watching">Watching</button>
      <button class="tab ${filterStatus==='archived'?'active':''}" data-s="archived">Archived</button>
      <button class="tab ${filterStatus==='dropped'?'active':''}" data-s="dropped">Dropped</button>
    </div>
    <div id="progress-list"></div>
  </div>`;
}

export function init() {
  renderList();
  document.getElementById('progress-tabs')?.addEventListener('click', e => {
    const tab = e.target.closest('[data-s]'); if (!tab) return;
    filterStatus = tab.dataset.s;
    document.querySelectorAll('#progress-tabs .tab').forEach(t => t.classList.toggle('active', t.dataset.s === filterStatus));
    renderList();
  });
}

async function renderList() {
  const all = await store.getAllProgress();
  const items = Object.entries(all).filter(([, p]) => p.status === filterStatus);
  const container = document.getElementById('progress-list');

  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-state__icon">${filterStatus==='watching'?'📺':filterStatus==='archived'?'📦':'🚫'}</div><div class="empty-state__title">No ${filterStatus} shows</div></div>`;
    return;
  }

  // Two-tier sort:
  // Tier 1: In-progress (watchedEps is NOT a clean multiple of totalEps) — sorted by last played
  // Tier 2: Completed rounds (watchedEps IS a clean multiple of totalEps: 100%, 200%, etc.) — sorted by last played
  const history = await store.getHistory();

  // Pre-compute tier data for each show
  const tierData = [];
  for (const [showId, p] of items) {
    const eps = await store.getShowWatchedEpisodes(showId);
    const cached = await store.getCached(parseInt(showId), 'tv');
    const totalEps = cached?.number_of_episodes || 0;
    const watchedCount = eps.length;
    // A show is "completed" if watchedCount > 0 AND is an exact multiple of totalEps
    const isCompleted = totalEps > 0 && watchedCount > 0 && (watchedCount % totalEps === 0);
    const lastWatch = history.find(h => h.showTmdbId == showId || (h.mediaType !== 'episode' && h.tmdbId == showId));
    const lastTime = lastWatch ? new Date(lastWatch.watchedAt).getTime() : 0;
    tierData.push({ entry: [showId, p], isCompleted, lastTime });
  }

  // Sort: Tier 1 (in-progress) first, then Tier 2 (completed). Within each tier, by lastTime desc.
  tierData.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1; // in-progress first
    return b.lastTime - a.lastTime; // within same tier, most recent first
  });

  const sortedItems = tierData.map(d => d.entry);
  await renderItems(container, sortedItems);

  const toFetch = [];
  for (const [id] of items) {
    const cached = await store.getCached(parseInt(id), 'tv');
    if (!cached) toFetch.push(id);
  }
  if (toFetch.length > 0) {
    const statusEl = document.createElement('div');
    statusEl.className = 'progress-fetch-status';
    statusEl.style.cssText = 'padding:8px 12px;font-size:12px;color:var(--text-muted);background:var(--elevated);border-radius:var(--radius);margin-bottom:12px';
    statusEl.textContent = `Loading details for ${toFetch.length} shows...`;
    container.prepend(statusEl);

    let loaded = 0;
    for (const id of toFetch) {
      try {
        const data = await api.getTV(parseInt(id));
        await store.setCache(parseInt(id), 'tv', data);
        loaded++;
        statusEl.textContent = `Loading: ${loaded}/${toFetch.length} shows...`;
      } catch {}
      await new Promise(r => setTimeout(r, 350));
    }
    statusEl.remove();
    await renderItems(container, items);
  }
}

async function renderItems(container, items) {
  // Get history once for all items (sorted by watchedAt desc)
  const history = await store.getHistory();
  const cards = [];
  for (const [showId, p] of items) {
    const eps = await store.getShowWatchedEpisodes(showId);
    const cached = await store.getCached(parseInt(showId), 'tv');
    const totalEps = cached?.number_of_episodes || 0;
    const pct = totalEps > 0 ? Math.round((eps.length / totalEps) * 100) : 0;
    
    // Find last episode by TIME (most recently watched), not by highest ep number
    const lastByTime = history.find(h => h.showTmdbId == showId && h.mediaType === 'episode');
    const lastSn = lastByTime?.seasonNumber;
    const lastEn = lastByTime?.episodeNumber;
    
    // Compute current position in show based on last-watched-by-time episode
    let currentPos = 0;
    if (lastSn != null && lastEn != null && cached?.seasons) {
      for (const s of (cached.seasons || []).filter(s => s.season_number > 0)) {
        if (s.season_number < lastSn) currentPos += s.episode_count || 0;
        else if (s.season_number === lastSn) { currentPos += lastEn; break; }
      }
    }
    const currentPct = totalEps > 0 ? Math.round((currentPos / totalEps) * 100) : 0;
    
    const poster = cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w92') : null;
    const title = cached?.name || p.title || `Show #${showId}`;
    const year = getYear(cached?.first_air_date);

    const isCompleted = totalEps > 0 && eps.length > 0 && (eps.length % totalEps === 0);
    const rewatchNum = totalEps > 0 ? Math.floor(eps.length / totalEps) : 0;
    // Progress bar shows CURRENT POSITION (where you are right now based on last watched by time)
    const barFill = isCompleted ? 100 : currentPct;
    const pctLabel = rewatchNum > 0 
      ? (isCompleted ? `${pct}% (×${rewatchNum} done)` : `${currentPct}% (rewatch ${rewatchNum + 1})`)
      : `${currentPct}%`;

    cards.push(`<div class="progress-row">
      <a href="#/show/${showId}" class="progress-row__poster">
        ${poster ? `<img src="${poster}" alt="${escapeHtml(title)}">` : `<div class="progress-row__noposter">${escapeHtml(title.slice(0,2))}</div>`}
      </a>
      <div class="progress-row__info">
        <div class="progress-row__title"><a href="#/show/${showId}">${escapeHtml(title)}</a>${year ? ` <span class="progress-row__year">(${year})</span>` : ''}</div>
        <div class="progress-row__meta">
          <span class="badge badge--${p.status}">${p.status}</span>
          <span>${eps.length} eps${totalEps ? ` / ${totalEps}` : ''}</span>
          ${lastByTime ? `<span>Last: S${String(lastSn).padStart(2,'0')}E${String(lastEn).padStart(2,'0')}</span>` : ''}
        </div>
      </div>
      <div class="progress-row__bar">
        <div class="progress-bar"><div class="progress-bar__fill" style="width:${barFill}%"></div></div>
        <span class="progress-row__pct">${pctLabel}</span>
      </div>
      <div class="progress-row__actions">
        ${filterStatus!=='watching'?`<button class="btn btn--sm" data-action="watching|${showId}">Resume</button>`:''}
        ${filterStatus!=='archived'?`<button class="btn btn--sm" data-action="archived|${showId}">Archive</button>`:''}
        ${filterStatus!=='dropped'?`<button class="btn btn--sm btn--danger" data-action="dropped|${showId}">Drop</button>`:''}
      </div>
    </div>`);
  }
  container.innerHTML = cards.join('');

  container.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const [status, showId] = btn.dataset.action.split('|');
      await store.setProgress(showId, status);
      showToast(`Show ${status}`, 'success');
      renderList();
    });
  });
}
