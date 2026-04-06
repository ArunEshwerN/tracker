import * as store from '../store.js';
import * as api from '../api.js';
import { escapeHtml, formatDate, getYear } from '../utils.js';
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

function renderList() {
  const all = store.getAllProgress();
  const items = Object.entries(all).filter(([, p]) => p.status === filterStatus);
  const container = document.getElementById('progress-list');

  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-state__icon">${filterStatus==='watching'?'📺':filterStatus==='archived'?'📦':'🚫'}</div><div class="empty-state__title">No ${filterStatus} shows</div></div>`;
    return;
  }

  container.innerHTML = items.map(([showId, p]) => {
    const eps = store.getShowWatchedEpisodes(showId);
    const cached = store.getCached(parseInt(showId), 'tv');
    const totalEps = cached?.number_of_episodes || 0;
    const pct = totalEps > 0 ? Math.round((eps.length / totalEps) * 100) : 0;
    const lastEp = eps.length > 0 ? eps.sort((a,b) => new Date(b.watchedAt) - new Date(a.watchedAt))[0] : null;
    const poster = cached?.poster_path ? api.IMG.poster(cached.poster_path, 'w92') : null;
    const title = cached?.name || p.title || `Show #${showId}`;
    const year = getYear(cached?.first_air_date);

    return `<div class="media-row" style="padding:12px">
      ${poster ? `<a href="#/show/${showId}"><img src="${poster}" class="media-row__poster"></a>` : '<div class="media-row__poster no-poster">?</div>'}
      <div class="media-row__info" style="flex:2">
        <div class="media-row__title"><a href="#/show/${showId}">${escapeHtml(title)}</a> <span style="color:var(--text-muted);font-weight:400">(${year})</span></div>
        <div class="media-row__meta">
          <span class="badge badge--${p.status}">${p.status}</span>
          ${eps.length} episodes watched${totalEps ? ` / ${totalEps}` : ''}
          ${lastEp ? ` · Last: S${String(lastEp.seasonNumber).padStart(2,'0')}E${String(lastEp.episodeNumber).padStart(2,'0')}` : ''}
        </div>
      </div>
      <div style="min-width:200px;display:flex;align-items:center;gap:8px">
        <div class="progress-bar"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
        <span style="font-family:var(--mono);font-size:12px;color:var(--text-sec);min-width:36px">${pct}%</span>
      </div>
      <div class="media-row__actions">
        ${filterStatus!=='watching'?`<button class="btn btn--sm" data-action="watching|${showId}">Resume</button>`:''}
        ${filterStatus!=='archived'?`<button class="btn btn--sm" data-action="archived|${showId}">Archive</button>`:''}
        ${filterStatus!=='dropped'?`<button class="btn btn--sm btn--danger" data-action="dropped|${showId}">Drop</button>`:''}
      </div>
    </div>`;
  }).join('');

  container.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', () => { const [status, showId] = btn.dataset.action.split('|'); store.setProgress(showId, status); showToast(`Show ${status}`, 'success'); renderList(); });
  });
}
