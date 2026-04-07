import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, escapeHtml } from '../utils.js';
import { renderRating, initRating, ratingDisplay } from '../components/rating.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

export async function render(params) {
  const showId = parseInt(params.showId), sn = parseInt(params.season), en = parseInt(params.episode);
  let show = await store.getCached(showId, 'tv');
  if (!show) { try { show = await api.getTV(showId); await store.setCache(showId, 'tv', show); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Show not found</div></div></div>`; } }
  let season;
  try { season = await api.getSeason(showId, sn); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Season not found</div></div></div>`; }
  const ep = season.episodes?.find(e => e.episode_number === en);
  if (!ep) return `<div class="page"><div class="empty-state"><div class="empty-state__title">Episode not found</div></div></div>`;

  // External IDs
  let extIds = {};
  try { extIds = await api.getEpisodeExternalIds(showId, sn, en); } catch {}
  const showImdb = show.external_ids?.imdb_id;

  // Images: season poster (portrait) for left, episode still for hero bg
  const custom = await store.getCustomMedia(`${showId}_s${sn}e${en}`, 'episode');
  const bgImg = custom.background || (ep.still_path ? api.IMG.still(ep.still_path) : (show.backdrop_path ? api.IMG.backdrop(show.backdrop_path) : ''));
  const seasonPoster = season.poster_path ? api.IMG.poster(season.poster_path) : (show.poster_path ? api.IMG.poster(show.poster_path) : '');
  const posterImg = custom.poster || seasonPoster;

  const rating = await store.getRating(showId, 'tv', sn, en);
  const notes = await store.getNotes(`${showId}_s${sn}e${en}`, 'episode');
  const allHistory = await store.getHistory();
  const watches = allHistory.filter(h => h.showTmdbId == showId && h.seasonNumber === sn && h.episodeNumber === en);
  const plays = watches.length;
  const showYear = show.first_air_date?.slice(0,4) || '';
  const endYear = show.status === 'Ended' ? show.last_air_date?.slice(0,4) : '';

  // Series progress timeline
  const allWatched = await store.getShowWatchedEpisodes(showId);
  const totalShowEps = show.number_of_episodes || 0;
  const allSeasons = (show.seasons || []).filter(s => s.season_number > 0);
  // Count consecutive episodes watched from S1E1
  let consecutiveCount = 0;
  for (const season of allSeasons) {
    for (let e = 1; e <= (season.episode_count || 0); e++) {
      if (allWatched.some(w => w.seasonNumber === season.season_number && w.episodeNumber === e)) consecutiveCount++;
      else break;
    }
    // If this season wasn't fully watched, stop counting
    const seasonWatched = allWatched.filter(w => w.seasonNumber === season.season_number).length;
    if (seasonWatched < (season.episode_count || 0)) break;
  }
  // Current episode's position in the series
  let currentEpPos = 0;
  for (const season of allSeasons) {
    if (season.season_number < sn) currentEpPos += season.episode_count || 0;
    else if (season.season_number === sn) { currentEpPos += en; break; }
  }
  const seriesPct = totalShowEps > 0 ? Math.round((consecutiveCount / totalShowEps) * 100) : 0;
  const currentPct = totalShowEps > 0 ? Math.round((currentEpPos / totalShowEps) * 100) : 0;

  // Prev/Next episode navigation
  const allEps = season.episodes || [];
  const prevEp = allEps.find(e => e.episode_number === en - 1);
  const nextEp = allEps.find(e => e.episode_number === en + 1);
  let prevLink = '', nextLink = '', prevLabel = '', nextLabel = '';
  if (prevEp) { prevLink = `#/episode/${showId}/${sn}/${en-1}`; prevLabel = `S${String(sn).padStart(2,'0')}E${String(en-1).padStart(2,'0')} ${escapeHtml(prevEp.name||'')}`; }
  else if (sn > 1) {
    const prevS = show.seasons?.find(s => s.season_number === sn - 1);
    if (prevS) { prevLink = `#/episode/${showId}/${sn-1}/${prevS.episode_count}`; prevLabel = `S${String(sn-1).padStart(2,'0')}E${String(prevS.episode_count).padStart(2,'0')} (prev season finale)`; }
  }
  if (nextEp) { nextLink = `#/episode/${showId}/${sn}/${en+1}`; nextLabel = `S${String(sn).padStart(2,'0')}E${String(en+1).padStart(2,'0')} ${escapeHtml(nextEp.name||'')}`; }
  else {
    const nextS = show.seasons?.find(s => s.season_number === sn + 1 && s.episode_count > 0);
    if (nextS) { nextLink = `#/episode/${showId}/${sn+1}/1`; nextLabel = `S${String(sn+1).padStart(2,'0')}E01 (next season)`; }
  }

  return `<div class="page">
    ${bgImg ? `<div class="detail-hero" style="background-image:url('${bgImg}')"><button class="bg-edit-overlay" id="edit-bg">🖼 Change Background</button>` : '<div>'}
      <div class="detail-header">
        <div class="detail-poster">${posterImg ? `<img src="${posterImg}">` : '<div class="no-poster" style="height:300px">No Poster</div>'}<div class="poster-edit-overlay" id="edit-poster"><span>📷 Change</span></div></div>
        <div class="detail-info">
          <div style="font-size:13px;color:var(--text-muted);margin-bottom:4px"><a href="#/show/${showId}">${escapeHtml(show.name)}</a> (${showYear}${endYear?'–'+endYear:''}) › <a href="#/show/${showId}/season/${sn}">Season ${sn}</a></div>
          <h1 class="detail-title">${sn}x${String(en).padStart(2,'0')} · ${escapeHtml(ep.name || '')}</h1>
          <div class="detail-meta">
            ${ep.air_date ? `<span>${formatDate(ep.air_date)}</span>` : ''}
            ${ep.runtime ? `<span>${formatRuntime(ep.runtime)}</span>` : ''}
            <span>TMDB: ${ep.vote_average?.toFixed(1) || '—'}</span>
          </div>
          <div class="detail-actions">
            <button class="btn btn--primary" id="log-watch">${plays>0?'✓ ':'▶ '}Log Watch${plays>0?` (${plays})`:''}</button>
            <button class="btn" id="rate-btn">★ ${rating?rating+'/10':'Rate'}</button>
            <button class="btn" id="add-to-list">+ List</button>
          </div>
          ${plays>0?`<div style="font-size:13px;color:var(--text-sec);margin-top:4px">Played <strong>${plays}</strong> time${plays>1?'s':''} · Last: ${formatDate(watches[0].watchedAt)} at ${new Date(watches[0].watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div>`:''}
          <div class="ext-links">
            ${extIds.imdb_id?`<a href="https://www.imdb.com/title/${extIds.imdb_id}" target="_blank" class="ext-link">IMDb</a>`:''}
            ${showImdb?`<a href="https://trakt.tv/search/imdb/${showImdb}" target="_blank" class="ext-link">Trakt</a>`:''}
          </div>
          <div class="detail-overview" style="margin-top:12px">${escapeHtml(ep.overview || '')}</div>

          <div class="series-timeline" style="margin-top:16px">
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px">Series Progress · ${consecutiveCount}/${totalShowEps} episodes watched</div>
            <div class="progress-bar" style="height:8px;position:relative">
              <div class="progress-bar__fill" style="width:${seriesPct}%"></div>
              <div class="timeline-marker" style="left:${currentPct}%;position:absolute;top:-4px;width:3px;height:16px;background:var(--yellow);border-radius:2px" title="You are here: Episode ${currentEpPos} of ${totalShowEps}"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);margin-top:4px">
              <span>S01E01</span><span style="color:var(--yellow)">${sn}x${String(en).padStart(2,'0')} (Ep ${currentEpPos})</span><span>S${String(allSeasons[allSeasons.length-1]?.season_number||sn).padStart(2,'0')} finale</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="ep-nav">
      ${prevLink?`<a href="${prevLink}" class="ep-nav__btn">← ${prevLabel}</a>`:`<span class="ep-nav__btn ep-nav__btn--disabled">← No previous</span>`}
      <span class="ep-nav__center"><a href="#/show/${showId}">All Episodes</a></span>
      ${nextLink?`<a href="${nextLink}" class="ep-nav__btn">${nextLabel} →</a>`:`<span class="ep-nav__btn ep-nav__btn--disabled">No next →</span>`}
    </div>

    <div id="ep-data" data-ep-name="${escapeHtml(ep.name||'')}" style="display:none"></div>
    <div class="detail-section"><div class="detail-section__title">Notes</div>
      <textarea class="form-textarea" id="ep-notes">${escapeHtml(notes)}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:8px">Save</button></div>

    <div class="detail-section"><div class="detail-section__title">Watch History</div>
      <div id="ep-hist">${watches.length===0?'<div style="padding:12px;color:var(--text-muted);font-size:13px">No watches</div>':
        watches.map(h=>`<div class="media-row"><div class="media-row__info"><div class="media-row__meta">${formatDate(h.watchedAt)} at ${new Date(h.watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div></div><button class="btn btn--sm btn--danger" data-rm="${h.id}">✕</button></div>`).join('')}</div></div>


    ${ep.guest_stars?.length?`<div class="detail-section"><div class="detail-section__title">Guest Stars</div>
      <div class="cast-grid">${ep.guest_stars.slice(0,15).map(c=>`<div class="cast-card">
        ${c.profile_path?`<img src="${api.IMG.profile(c.profile_path)}">`:`<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect fill='%23252530' width='80' height='80'/%3E%3Ctext x='40' y='45' text-anchor='middle' fill='%2375758a' font-size='24'%3E?%3C/text%3E%3C/svg%3E">`}
        <div class="cast-card__name">${escapeHtml(c.name)}</div><div class="cast-card__char">${escapeHtml(c.character)}</div>
      </div>`).join('')}</div></div>`:''}
  </div>`;
}

export async function init(params) {
  const showId=parseInt(params.showId),sn=parseInt(params.season),en=parseInt(params.episode);
  const epKey=`${showId}_s${sn}e${en}`;

  // Remove watch
  document.querySelectorAll('[data-rm]').forEach(b=>b.addEventListener('click', async ()=>{await store.removeWatch(b.dataset.rm);showToast('Removed','success');location.hash=`/episode/${showId}/${sn}/${en}`;}));

  document.getElementById('log-watch')?.addEventListener('click', async ()=>{
    const now=new Date().toISOString().slice(0,16);const show=await store.getCached(showId,'tv');
    showModal('Log Episode Watch',`<div class="form-group"><div class="btn-group" style="margin-bottom:12px"><button class="btn btn--primary" id="log-now">Now</button></div><label class="form-label">Or pick a date:</label><input type="datetime-local" class="form-input" id="log-date" value="${now}"></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="log-custom">Log at Date</button>`);
    const doLog=async (watchedAt)=>{await store.addWatch({tmdbId:0,mediaType:'episode',showTmdbId:showId,showTitle:show?.name||'',seasonNumber:sn,episodeNumber:en,title:'',posterPath:show?.poster_path||'',watchedAt});hideModal();showToast('Logged!','success');location.hash=`/episode/${showId}/${sn}/${en}`;};
    document.getElementById('log-now')?.addEventListener('click',()=>doLog(undefined));
    document.getElementById('log-custom')?.addEventListener('click',()=>{const d=document.getElementById('log-date')?.value;doLog(d?new Date(d).toISOString():undefined);});
    document.getElementById('mc')?.addEventListener('click',hideModal);
  });

  document.getElementById('rate-btn')?.addEventListener('click', async ()=>{
    const cur=await store.getRating(showId,'tv',sn,en);
    showModal('Rate Episode',renderRating(cur,{id:'er'}),`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    let sel=cur;initRating('er',v=>sel=v);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click', async ()=>{if(sel) await store.setRating(showId,'tv',sel,sn,en);hideModal();showToast(`Rated ${sel}/10`,'success');location.hash=`/episode/${showId}/${sn}/${en}`;});
  });

  document.getElementById('save-notes')?.addEventListener('click', async ()=>{await store.setNotes(epKey,'episode',document.getElementById('ep-notes').value);showToast('Saved','success');});

  // Add to list
  document.getElementById('add-to-list')?.addEventListener('click', async ()=>{
    const lists=await store.getLists();
    const show=await store.getCached(showId,'tv');
    showModal('Add Episode to List',`<div class="form-group">${lists.map(l=>`<button class="btn btn--sm" style="margin:4px" data-lid="${l.id}">${escapeHtml(l.name)}${l.items.some(i=>i.tmdbId==showId&&i.mediaType==='episode'&&i.seasonNumber===sn&&i.episodeNumber===en)?' ✓':''}</button>`).join('')}</div>`,`<button class="btn" id="mc">Close</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    const epName = document.getElementById('ep-data')?.dataset.epName || '';
    document.querySelectorAll('[data-lid]').forEach(b=>b.addEventListener('click', async ()=>{
      await store.addToList(b.dataset.lid,{tmdbId:showId,mediaType:'episode',title:`${show?.name||''} (${show?.first_air_date?.slice(0,4)||''}) ${sn}x${String(en).padStart(2,'0')} ${epName}`.trim(),posterPath:show?.poster_path||'',seasonNumber:sn,episodeNumber:en,showTmdbId:showId});hideModal();showToast('Added!','success');
    }));
  });

  // Hover poster/bg edit
  document.getElementById('edit-poster')?.addEventListener('click',()=>{
    showModal('Custom Poster',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(epKey,'episode',{poster:u});hideModal();location.hash=`/episode/${showId}/${sn}/${en}`;}});
  });
  document.getElementById('edit-bg')?.addEventListener('click',()=>{
    showModal('Custom Background',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(epKey,'episode',{background:u});hideModal();location.hash=`/episode/${showId}/${sn}/${en}`;}});
  });
}
