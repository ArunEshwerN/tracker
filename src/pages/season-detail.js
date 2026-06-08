import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, getYear, escapeHtml, buildTraktSeasonUrl } from '../utils.js';
import { renderRating, initRating, ratingDisplay } from '../components/rating.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';
import { mergeCastMembers, renderCastSection } from '../components/cast.js';
import { navigate, refreshRoute } from '../router.js';

export async function render(params) {
  const showId = parseInt(params.showId), sn = parseInt(params.sn);
  let show = await store.getCached(showId, 'tv');
  if (!show) { try { show = await api.getTV(showId); await store.setCache(showId, 'tv', show); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Show not found</div></div></div>`; } }
  let season;
  try { season = await api.getSeason(showId, sn); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Season not found</div></div></div>`; }

  const custom = await store.getCustomMedia(`${showId}_s${sn}`, 'season');
  const bgImg = custom.background || (show.backdrop_path ? api.IMG.backdrop(show.backdrop_path) : '');
  const seasonMeta = show.seasons?.find(s => s.season_number === sn);
  const posterImg = custom.poster || (seasonMeta?.poster_path ? api.IMG.poster(seasonMeta.poster_path) : (show.poster_path ? api.IMG.poster(show.poster_path) : ''));
  const rating = await store.getRating(showId, 'tv', sn);
  const episodes = season.episodes || [];
  const allShowWatched = await store.getShowWatchedEpisodes(showId);
  const watchedEps = allShowWatched.filter(e => e.seasonNumber === sn);
  const totalEps = episodes.length;
  const pct = totalEps > 0 ? Math.round((watchedEps.length / totalEps) * 100) : 0;
  const showYear = getYear(show.first_air_date);
  const endYear = show.status === 'Ended' ? getYear(show.last_air_date) : '';
  const seasonCast = mergeCastMembers(season.aggregate_credits?.cast || [], season.credits?.cast || []);
  const traktSeasonUrl = buildTraktSeasonUrl(show, sn);

  // Prev/Next season
  const allSeasons = (show.seasons || []).filter(s => s.season_number > 0);
  const curIdx = allSeasons.findIndex(s => s.season_number === sn);
  const prevS = curIdx > 0 ? allSeasons[curIdx - 1] : null;
  const nextS = curIdx < allSeasons.length - 1 ? allSeasons[curIdx + 1] : null;

  // Total runtime
  let totalMin = 0; episodes.forEach(e => { totalMin += e.runtime || 45; });

  return `<div class="page">
    ${bgImg ? `<div class="detail-hero" style="background-image:url('${bgImg}')"><button class="bg-edit-overlay" id="edit-bg">🖼 Change Background</button>` : '<div>'}
      <div class="detail-header">
        <div class="detail-poster">${posterImg ? `<img src="${posterImg}">` : '<div class="no-poster" style="height:300px">No Poster</div>'}<div class="poster-edit-overlay" id="edit-poster"><span>📷 Change</span></div></div>
        <div class="detail-info">
          <div style="font-size:13px;color:var(--text-muted);margin-bottom:4px"><a href="#/show/${showId}">${escapeHtml(show.name)}</a> (${showYear}${endYear ? '–' + endYear : '–'})</div>
          <h1 class="detail-title">Season ${sn}</h1>
          <div class="detail-meta">
            ${season.air_date ? `<span>${formatDate(season.air_date)}</span>` : ''}
            <span>${totalEps} Episodes</span>
            <span>${formatRuntime(totalMin)}</span>
            <span>TMDB: ${season.vote_average?.toFixed(1) || '—'}</span>
          </div>
          <div class="detail-actions">
            <button class="btn" id="rate-season">★ ${rating ? rating + '/10' : 'Rate'}</button>
            <button class="btn" id="add-to-list">+ List</button>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin:12px 0">
            <div class="progress-bar" style="max-width:300px"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
            <span style="font-family:var(--mono);font-size:13px">${watchedEps.length}/${totalEps} (${pct}%)</span>
          </div>
          <div class="ext-links">
            ${show.external_ids?.imdb_id ? `<a href="https://www.imdb.com/title/${show.external_ids.imdb_id}/episodes?season=${sn}" target="_blank" class="ext-link">IMDb</a>` : ''}
            ${traktSeasonUrl ? `<a href="${traktSeasonUrl}" target="_blank" class="ext-link">Trakt</a>` : (show.external_ids?.imdb_id ? `<a href="https://trakt.tv/search/imdb/${show.external_ids.imdb_id}" target="_blank" class="ext-link">Trakt</a>` : '')}
          </div>
          <div class="detail-overview" style="margin-top:12px">${escapeHtml(season.overview || show.overview || '')}</div>
        </div>
      </div>
    </div>

    <div class="ep-nav">
      ${prevS ? `<a href="#/show/${showId}/season/${prevS.season_number}" class="ep-nav__btn">← Season ${prevS.season_number}</a>` : `<span class="ep-nav__btn ep-nav__btn--disabled">← No previous</span>`}
      <span class="ep-nav__center"><a href="#/show/${showId}">All Seasons</a></span>
      ${nextS ? `<a href="#/show/${showId}/season/${nextS.season_number}" class="ep-nav__btn">Season ${nextS.season_number} →</a>` : `<span class="ep-nav__btn ep-nav__btn--disabled">No next →</span>`}
    </div>

    <div class="detail-section"><div class="detail-section__title">Episodes</div>
      <div id="season-episodes">${await (async()=>{ const cards=[]; for(const ep of episodes){
        const watched = await store.getEpisodeWatched(showId, sn, ep.episode_number);
        const epR = await store.getRating(showId, 'tv', sn, ep.episode_number);
        const still = ep.still_path ? api.IMG.still(ep.still_path) : '';
        cards.push(`<div class="episode-row">
          <input type="checkbox" class="episode-row__check" ${watched ? 'checked' : ''} data-ep="${ep.episode_number}" data-ep-title="${escapeHtml(ep.name || '')}">
          <span class="episode-row__num">${sn}x${String(ep.episode_number).padStart(2, '0')}</span>
          ${still ? `<img src="${still}" style="width:100px;height:56px;object-fit:cover;border-radius:3px;flex-shrink:0" loading="lazy">` : ''}
          <a href="#/episode/${showId}/${sn}/${ep.episode_number}" class="episode-row__title" style="color:var(--text)">${escapeHtml(ep.name || '')}</a>
          <span class="episode-row__rating" id="eprating-${sn}-${ep.episode_number}">${ratingDisplay(epR)}</span>
          <span class="episode-row__date">${ep.runtime ? formatRuntime(ep.runtime) : ''} ${ep.air_date ? '· ' + formatDate(ep.air_date) : ''}</span>
          <div class="episode-row__actions">
            <button class="btn btn--sm btn--ghost" data-rate-ep="${ep.episode_number}" title="Rate">★</button>
            <button class="btn btn--sm btn--ghost" data-log-ep="${ep.episode_number}" data-ep-title="${escapeHtml(ep.name || '')}" title="Log">📅</button>
          </div>
        </div>`); } return cards.join('');})()}</div>
    </div>

    ${renderCastSection('Cast', seasonCast)}

    <div class="detail-section"><div class="detail-section__title">Notes</div>
      <textarea class="form-textarea" id="season-notes">${escapeHtml(await store.getNotes(`${showId}_s${sn}`, 'season'))}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:8px">Save</button></div>

  </div>`;
}

export async function init(params) {
  const showId = parseInt(params.showId), sn = parseInt(params.sn);
  const show = await store.getCached(showId, 'tv');
  const seasonKey = `${showId}_s${sn}`;

  document.getElementById('rate-season')?.addEventListener('click', async () => {
    const cur = await store.getRating(showId, 'tv', sn);
    showModal(`Rate Season ${sn}`, renderRating(cur, { id: 'sr' }), `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    let sel = cur; initRating('sr', v => sel = v);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => {
      if (sel) await store.setRating(showId, 'tv', sel, sn);
      hideModal(); showToast(`Rated ${sel}/10`, 'success');
      document.getElementById('rate-season').innerHTML = `★ ${sel}/10`;
    });
  });

  document.getElementById('add-to-list')?.addEventListener('click', async () => {
    const lists = await store.getLists();
    showModal('Add Season to List', `<div class="form-group">${lists.map(l => `<button class="btn btn--sm" style="margin:4px" data-lid="${l.id}">${escapeHtml(l.name)}</button>`).join('')}</div>`, `<button class="btn" id="mc">Close</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.querySelectorAll('[data-lid]').forEach(b => b.addEventListener('click', async () => {
      const yr = show?.first_air_date?.slice(0,4) || '';
      await store.addToList(b.dataset.lid, { tmdbId: showId, mediaType: 'season', title: `${show?.name || ''} (${yr}) Season ${sn}`, posterPath: show?.poster_path || '', seasonNumber: sn, showTmdbId: showId });
      hideModal(); showToast('Added!', 'success');
    }));
  });

  document.getElementById('save-notes')?.addEventListener('click', async () => { await store.setNotes(seasonKey, 'season', document.getElementById('season-notes').value); showToast('Saved', 'success'); });

  document.getElementById('edit-poster')?.addEventListener('click', () => {
    showModal('Custom Poster', `<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`, `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => { const u = document.getElementById('cust-url')?.value.trim(); if (u) { await store.setCustomMedia(seasonKey, 'season', { poster: u }); hideModal(); navigate(`/show/${showId}/season/${sn}`); } });
  });
  document.getElementById('edit-bg')?.addEventListener('click', () => {
    showModal('Custom Background', `<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`, `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click', hideModal);
    document.getElementById('ms')?.addEventListener('click', async () => { const u = document.getElementById('cust-url')?.value.trim(); if (u) { await store.setCustomMedia(seasonKey, 'season', { background: u }); hideModal(); navigate(`/show/${showId}/season/${sn}`); } });
  });

  const epsContainer = document.getElementById('season-episodes');
  epsContainer?.querySelectorAll('.episode-row__check[data-ep]').forEach(cb => {
    cb.addEventListener('change', async () => {
      const en = parseInt(cb.dataset.ep);
      const epTitle = cb.dataset.epTitle || '';
      if (cb.checked) {
        await store.addWatch({ tmdbId: 0, mediaType: 'episode', showTmdbId: showId, showTitle: show?.name || '', seasonNumber: sn, episodeNumber: en, title: epTitle, posterPath: show?.poster_path || '' });
        showToast(`${sn}x${String(en).padStart(2, '0')} watched`, 'success');
        await refreshRoute({ preserveScroll: true });
      } else {
        const hist = await store.getHistory();
        const h = hist.find(e => e.showTmdbId == showId && e.seasonNumber === sn && e.episodeNumber === en);
        if (h) await store.removeWatch(h.id);
        await refreshRoute({ preserveScroll: true });
      }
    });
  });

  epsContainer?.querySelectorAll('[data-log-ep]').forEach(btn => {
    btn.addEventListener('click', () => {
      const en = parseInt(btn.dataset.logEp); const now = new Date().toISOString().slice(0, 16);
      const epTitle = btn.dataset.epTitle || '';
      showModal(`Log ${sn}x${String(en).padStart(2, '0')}`,
        `<div class="form-group"><div class="btn-group" style="margin-bottom:12px"><button class="btn btn--primary" id="log-now">Now</button></div><label class="form-label">Or pick a date:</label><input type="datetime-local" class="form-input" id="log-date" value="${now}"></div>`,
        `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="log-custom">Log at Date</button>`);
      const doLog = async (watchedAt) => { await store.addWatch({ tmdbId: 0, mediaType: 'episode', showTmdbId: showId, showTitle: show?.name || '', seasonNumber: sn, episodeNumber: en, title: epTitle, posterPath: show?.poster_path || '', watchedAt }); hideModal(); showToast('Logged!', 'success'); await refreshRoute({ preserveScroll: true }); };
      document.getElementById('log-now')?.addEventListener('click', () => doLog(undefined));
      document.getElementById('log-custom')?.addEventListener('click', () => { const d = document.getElementById('log-date')?.value; doLog(d ? new Date(d).toISOString() : undefined); });
      document.getElementById('mc')?.addEventListener('click', hideModal);
    });
  });

  epsContainer?.querySelectorAll('[data-rate-ep]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const en = parseInt(btn.dataset.rateEp); const cur = await store.getRating(showId, 'tv', sn, en);
      showModal(`Rate ${sn}x${String(en).padStart(2, '0')}`, renderRating(cur, { id: 'er' }), `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      let sel = cur; initRating('er', v => sel = v);
      document.getElementById('mc')?.addEventListener('click', hideModal);
      document.getElementById('ms')?.addEventListener('click', async () => {
        if (sel) await store.setRating(showId, 'tv', sel, sn, en);
        hideModal(); showToast(`Rated ${sel}/10`, 'success');
        const el = document.getElementById(`eprating-${sn}-${en}`);
        if (el) el.innerHTML = ratingDisplay(sel);
      });
    });
  });
}
