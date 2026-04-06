import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, escapeHtml } from '../utils.js';
import { renderRating, initRating, ratingDisplay } from '../components/rating.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

export async function render(params) {
  const showId = parseInt(params.showId), sn = parseInt(params.season), en = parseInt(params.episode);
  let show = store.getCached(showId, 'tv');
  if (!show) { try { show = await api.getTV(showId); store.setCache(showId, 'tv', show); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Show not found</div></div></div>`; } }
  let season;
  try { season = await api.getSeason(showId, sn); } catch { return `<div class="page"><div class="empty-state"><div class="empty-state__title">Season not found</div></div></div>`; }
  const ep = season.episodes?.find(e => e.episode_number === en);
  if (!ep) return `<div class="page"><div class="empty-state"><div class="empty-state__title">Episode not found</div></div></div>`;

  // External IDs
  let extIds = {};
  try { extIds = await api.getEpisodeExternalIds(showId, sn, en); } catch {}
  const showImdb = show.external_ids?.imdb_id;

  // Images: season poster (portrait) for left, episode still for hero bg
  const custom = store.getCustomMedia(`${showId}_s${sn}e${en}`, 'episode');
  const bgImg = custom.background || (ep.still_path ? api.IMG.still(ep.still_path) : (show.backdrop_path ? api.IMG.backdrop(show.backdrop_path) : ''));
  const seasonPoster = season.poster_path ? api.IMG.poster(season.poster_path) : (show.poster_path ? api.IMG.poster(show.poster_path) : '');
  const posterImg = custom.poster || seasonPoster;

  const rating = store.getRating(showId, 'tv', sn, en);
  const notes = store.getNotes(`${showId}_s${sn}e${en}`, 'episode');
  const watches = store.getHistory().filter(h => h.showTmdbId == showId && h.seasonNumber === sn && h.episodeNumber === en);
  const plays = watches.length;
  const showYear = show.first_air_date?.slice(0,4) || '';
  const endYear = show.status === 'Ended' ? show.last_air_date?.slice(0,4) : '';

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
    ${bgImg ? `<div class="detail-hero" style="background-image:url('${bgImg}')">` : '<div>'}
      <div class="detail-header">
        <div class="detail-poster">${posterImg ? `<img src="${posterImg}">` : '<div class="no-poster" style="height:300px">No Poster</div>'}</div>
        <div class="detail-info">
          <div style="font-size:13px;color:var(--text-muted);margin-bottom:4px"><a href="#/show/${showId}">${escapeHtml(show.name)}</a> (${showYear}${endYear?'–'+endYear:''}) › Season ${sn}</div>
          <h1 class="detail-title">${sn}x${String(en).padStart(2,'0')} · ${escapeHtml(ep.name || '')}</h1>
          <div class="detail-meta">
            ${ep.air_date ? `<span>${formatDate(ep.air_date)}</span>` : ''}
            ${ep.runtime ? `<span>${formatRuntime(ep.runtime)}</span>` : ''}
            <span>TMDB: ${ep.vote_average?.toFixed(1) || '—'}</span>
          </div>
          <div class="detail-actions">
            <button class="btn btn--primary" id="log-watch">${plays>0?'✓ ':'▶ '}Log Watch${plays>0?` (${plays})`:''}</button>
            <button class="btn" id="rate-btn">★ ${rating?rating+'/10':'Rate'}</button>
          </div>
          ${plays>0?`<div style="font-size:13px;color:var(--text-sec);margin-top:4px">Played <strong>${plays}</strong> time${plays>1?'s':''} · Last: ${formatDate(watches[0].watchedAt)} at ${new Date(watches[0].watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div>`:''}
          <div class="ext-links">
            ${extIds.imdb_id?`<a href="https://www.imdb.com/title/${extIds.imdb_id}" target="_blank" class="ext-link">IMDb</a>`:''}
            ${showImdb?`<a href="https://trakt.tv/search/imdb/${showImdb}" target="_blank" class="ext-link">Trakt</a>`:''}
          </div>
          <div class="detail-overview" style="margin-top:12px">${escapeHtml(ep.overview || '')}</div>
        </div>
      </div>
    </div>

    <div class="ep-nav">
      ${prevLink?`<a href="${prevLink}" class="ep-nav__btn">← ${prevLabel}</a>`:`<span class="ep-nav__btn ep-nav__btn--disabled">← No previous</span>`}
      <span class="ep-nav__center"><a href="#/show/${showId}">All Episodes</a></span>
      ${nextLink?`<a href="${nextLink}" class="ep-nav__btn">${nextLabel} →</a>`:`<span class="ep-nav__btn ep-nav__btn--disabled">No next →</span>`}
    </div>

    <div class="detail-section"><div class="detail-section__title">Notes</div>
      <textarea class="form-textarea" id="ep-notes">${escapeHtml(notes)}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:8px">Save</button></div>

    <div class="detail-section"><div class="detail-section__title">Watch History</div>
      <div id="ep-hist">${watches.length===0?'<div style="padding:12px;color:var(--text-muted);font-size:13px">No watches</div>':
        watches.map(h=>`<div class="media-row"><div class="media-row__info"><div class="media-row__meta">${formatDate(h.watchedAt)} at ${new Date(h.watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div></div><button class="btn btn--sm btn--danger" data-rm="${h.id}">✕</button></div>`).join('')}</div></div>

    <div class="detail-section"><div class="detail-section__title">Customize</div>
      <div class="custom-media-row">
        <button class="btn btn--sm" id="set-poster">Change Poster</button>
        <button class="btn btn--sm" id="set-bg">Change Background</button>
        ${custom.poster||custom.background?'<button class="btn btn--sm btn--danger" id="reset-custom">Reset</button>':''}
      </div></div>

    ${ep.guest_stars?.length?`<div class="detail-section"><div class="detail-section__title">Guest Stars</div>
      <div class="cast-grid">${ep.guest_stars.slice(0,15).map(c=>`<div class="cast-card">
        ${c.profile_path?`<img src="${api.IMG.profile(c.profile_path)}">`:`<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect fill='%23252530' width='80' height='80'/%3E%3Ctext x='40' y='45' text-anchor='middle' fill='%2375758a' font-size='24'%3E?%3C/text%3E%3C/svg%3E">`}
        <div class="cast-card__name">${escapeHtml(c.name)}</div><div class="cast-card__char">${escapeHtml(c.character)}</div>
      </div>`).join('')}</div></div>`:''}
  </div>`;
}

export function init(params) {
  const showId=parseInt(params.showId),sn=parseInt(params.season),en=parseInt(params.episode);
  const epKey=`${showId}_s${sn}e${en}`;

  // Remove watch
  document.querySelectorAll('[data-rm]').forEach(b=>b.addEventListener('click',()=>{store.removeWatch(b.dataset.rm);showToast('Removed','success');location.hash=`/episode/${showId}/${sn}/${en}`;}));

  document.getElementById('log-watch')?.addEventListener('click',()=>{
    const now=new Date().toISOString().slice(0,16);const show=store.getCached(showId,'tv');
    showModal('Log Episode Watch',`<div class="form-group"><div class="btn-group" style="margin-bottom:12px"><button class="btn btn--primary" id="log-now">Now</button></div><label class="form-label">Or pick a date:</label><input type="datetime-local" class="form-input" id="log-date" value="${now}"></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="log-custom">Log at Date</button>`);
    const doLog=(watchedAt)=>{store.addWatch({tmdbId:0,mediaType:'episode',showTmdbId:showId,showTitle:show?.name||'',seasonNumber:sn,episodeNumber:en,title:'',posterPath:show?.poster_path||'',watchedAt});hideModal();showToast('Logged!','success');location.hash=`/episode/${showId}/${sn}/${en}`;};
    document.getElementById('log-now')?.addEventListener('click',()=>doLog(undefined));
    document.getElementById('log-custom')?.addEventListener('click',()=>{const d=document.getElementById('log-date')?.value;doLog(d?new Date(d).toISOString():undefined);});
    document.getElementById('mc')?.addEventListener('click',hideModal);
  });

  document.getElementById('rate-btn')?.addEventListener('click',()=>{
    const cur=store.getRating(showId,'tv',sn,en);
    showModal('Rate Episode',renderRating(cur,{id:'er'}),`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    let sel=cur;initRating('er',v=>sel=v);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click',()=>{if(sel)store.setRating(showId,'tv',sel,sn,en);hideModal();showToast(`Rated ${sel}/10`,'success');location.hash=`/episode/${showId}/${sn}/${en}`;});
  });

  document.getElementById('save-notes')?.addEventListener('click',()=>{store.setNotes(epKey,'episode',document.getElementById('ep-notes').value);showToast('Saved','success');});

  document.getElementById('set-poster')?.addEventListener('click',()=>{
    showModal('Custom Poster',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click',()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){store.setCustomMedia(epKey,'episode',{poster:u});hideModal();location.hash=`/episode/${showId}/${sn}/${en}`;}});
  });
  document.getElementById('set-bg')?.addEventListener('click',()=>{
    showModal('Custom Background',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click',()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){store.setCustomMedia(epKey,'episode',{background:u});hideModal();location.hash=`/episode/${showId}/${sn}/${en}`;}});
  });
  document.getElementById('reset-custom')?.addEventListener('click',()=>{store.clearCustomMedia(epKey,'episode','poster');store.clearCustomMedia(epKey,'episode','background');location.hash=`/episode/${showId}/${sn}/${en}`;});
}
