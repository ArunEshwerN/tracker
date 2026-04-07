import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, getYear, escapeHtml } from '../utils.js';
import { renderRating, initRating, ratingDisplay } from '../components/rating.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

export async function render(params) {
  const id = parseInt(params.id);
  let movie = await store.getCached(id, 'movie');
  if (!movie || !movie.imdb_id) { try { movie = await api.getMovie(id); await store.setCache(id, 'movie', movie); } catch { if (!movie) return `<div class="page"><div class="empty-state"><div class="empty-state__title">Movie not found</div></div></div>`; } }
  const custom = await store.getCustomMedia(id, 'movie');
  const bgImg = custom.background || (movie.backdrop_path ? api.IMG.backdrop(movie.backdrop_path) : '');
  const posterImg = custom.poster || (movie.poster_path ? api.IMG.poster(movie.poster_path) : '');
  const plays = await store.getPlayCount(id, 'movie');
  const history = await store.getHistory();
  const lastWatch = plays > 0 ? history.find(h => h.tmdbId == id && h.mediaType === 'movie') : null;
  const rating = await store.getRating(id, 'movie');
  const notes = await store.getNotes(id, 'movie');
  const lists = await store.getLists();
  const inLists = lists.filter(l => l.items.some(i => i.tmdbId == id && i.mediaType === 'movie'));
  const dir = movie.credits?.crew?.find(c => c.job === 'Director');
  const cast = (movie.credits?.cast || []).slice(0, 20);

  return `<div class="page">
    ${bgImg ? `<div class="detail-hero" style="background-image:url('${bgImg}')"><button class="bg-edit-overlay" id="edit-bg">🖼 Change Background</button>` : '<div>'}
      <div class="detail-header">
        <div class="detail-poster">${posterImg ? `<img src="${posterImg}">` : '<div class="no-poster" style="height:300px">No Poster</div>'}<div class="poster-edit-overlay" id="edit-poster"><span>📷 Change</span></div></div>
        <div class="detail-info">
          <h1 class="detail-title">${escapeHtml(movie.title)} <span style="font-weight:400;color:var(--text-sec)">(${getYear(movie.release_date)})</span></h1>
          ${movie.tagline ? `<div class="detail-tagline">${escapeHtml(movie.tagline)}</div>` : ''}
          <div class="detail-meta">
            <span>${getYear(movie.release_date)}</span><span>${formatRuntime(movie.runtime)}</span>
            ${dir?`<span>Dir: ${escapeHtml(dir.name)}</span>`:''}<span>TMDB: ${movie.vote_average?.toFixed(1)||'—'}</span>
          </div>
          <div class="detail-genres">${(movie.genres||[]).map(g=>`<span class="badge badge--movie">${g.name}</span>`).join('')}</div>
          <div class="detail-actions">
            <button class="btn btn--primary" id="log-watch">▶ Log Watch${plays>0?` (${plays})`:''}</button>
            <button class="btn" id="rate-btn">★ <span id="movie-rating-display">${rating?rating+'/10':'Rate'}</span></button>
            <button class="btn" id="add-to-list">+ List</button>
          </div>
          ${plays>0?`<div style="font-size:13px;color:var(--text-sec)">Played <strong>${plays}</strong> time${plays>1?'s':''} · Last: ${formatDate(lastWatch.watchedAt)} at ${new Date(lastWatch.watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div>`:''}
          ${inLists.length>0?`<div style="font-size:12px;color:var(--text-muted);margin-top:4px">In: ${inLists.map(l=>`<a href="#/lists/${l.id}">${escapeHtml(l.name)}</a>`).join(', ')}</div>`:''}
          <div class="ext-links">
            ${movie.imdb_id?`<a href="https://www.imdb.com/title/${movie.imdb_id}" target="_blank" class="ext-link">IMDb</a>`:''}
            ${movie.imdb_id?`<a href="https://trakt.tv/search/imdb/${movie.imdb_id}" target="_blank" class="ext-link">Trakt</a>`:''}
            ${movie.imdb_id?`<a href="https://letterboxd.com/imdb/${movie.imdb_id}" target="_blank" class="ext-link">Letterboxd</a>`:''}
          </div>
          <div class="detail-overview" style="margin-top:12px">${escapeHtml(movie.overview)}</div>
        </div>
      </div>
    </div>
    ${cast.length>0?`<div class="detail-section"><div class="detail-section__title">Cast</div>
      <div class="cast-grid">${cast.map(c=>`<div class="cast-card">
        ${c.profile_path?`<img src="${api.IMG.profile(c.profile_path)}">`:`<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect fill='%23252530' width='80' height='80'/%3E%3Ctext x='40' y='45' text-anchor='middle' fill='%2375758a' font-size='24'%3E?%3C/text%3E%3C/svg%3E">`}
        <div class="cast-card__name">${escapeHtml(c.name)}</div><div class="cast-card__char">${escapeHtml(c.character)}</div>
      </div>`).join('')}</div></div>`:''}
    <div class="detail-section"><div class="detail-section__title">Notes</div>
      <textarea class="form-textarea" id="item-notes">${escapeHtml(notes)}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:8px">Save</button></div>
    <div class="detail-section"><div class="detail-section__title">Watch History</div><div id="watch-hist"></div></div>
  </div>`;
}

export async function init(params) {
  const id = parseInt(params.id);
  const movie = await store.getCached(id, 'movie');
  const custom = await store.getCustomMedia(id, 'movie');
  renderHist(id);

  document.getElementById('log-watch')?.addEventListener('click', () => {
    const now = new Date().toISOString().slice(0,16);
    showModal('Log Watch',
      `<div class="form-group"><div class="btn-group" style="margin-bottom:12px"><button class="btn btn--primary" id="log-now">Now</button></div>
        <label class="form-label">Or pick a date:</label><input type="datetime-local" class="form-input" id="log-date" value="${now}"></div>`,
      `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="log-custom">Log at Date</button>`);
    document.getElementById('log-now')?.addEventListener('click', async () => {
      await store.addWatch({ tmdbId: id, mediaType:'movie', title: movie?.title||'', posterPath: movie?.poster_path||'' });
      hideModal(); showToast('Logged!','success'); location.hash=`/movie/${id}`;
    });
    document.getElementById('log-custom')?.addEventListener('click', async () => {
      const dt = document.getElementById('log-date')?.value;
      await store.addWatch({ tmdbId: id, mediaType:'movie', title: movie?.title||'', posterPath: movie?.poster_path||'', watchedAt: dt ? new Date(dt).toISOString() : undefined });
      hideModal(); showToast('Logged!','success'); location.hash=`/movie/${id}`;
    });
    document.getElementById('mc')?.addEventListener('click', hideModal);
  });

  document.getElementById('rate-btn')?.addEventListener('click', async () => {
    const cur = await store.getRating(id,'movie');
    showModal('Rate Movie', renderRating(cur,{id:'mr'}), `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    let sel=cur; initRating('mr',v=>sel=v);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click', async ()=>{
      if(sel) await store.setRating(id,'movie',sel);
      hideModal(); showToast(`Rated ${sel}/10`,'success');
      const el = document.getElementById('movie-rating-display');
      if (el) el.textContent = sel ? sel+'/10' : 'Rate';
    });
  });

  document.getElementById('add-to-list')?.addEventListener('click', async () => {
    const ls = await store.getLists();
    showModal('Add to List', ls.map(l=>`<div class="media-row" style="cursor:pointer" data-la="${l.id}"><div class="media-row__info"><div class="media-row__title">${escapeHtml(l.name)}</div></div></div>`).join(''));
    document.querySelectorAll('[data-la]').forEach(el=>{ el.addEventListener('click', async ()=>{ await store.addToList(el.dataset.la,{tmdbId:id,mediaType:'movie',title:movie?.title||''}); hideModal(); showToast('Added!','success'); }); });
  });

  document.getElementById('save-notes')?.addEventListener('click', async () => { await store.setNotes(id,'movie',document.getElementById('item-notes').value); showToast('Saved','success'); });

  document.getElementById('edit-poster')?.addEventListener('click',()=>{
    showModal('Custom Poster URL',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>${custom.poster?'<button class="btn btn--sm btn--danger" id="reset-p" style="margin-top:8px">Reset to Default</button>':''}`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('reset-p')?.addEventListener('click', async ()=>{await store.clearCustomMedia(id,'movie','poster');hideModal();location.hash=`/movie/${id}`;});
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(id,'movie',{poster:u});hideModal();location.hash=`/movie/${id}`;}});
  });
  document.getElementById('edit-bg')?.addEventListener('click',()=>{
    showModal('Custom Background URL',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>${custom.background?'<button class="btn btn--sm btn--danger" id="reset-b" style="margin-top:8px">Reset to Default</button>':''}`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('reset-b')?.addEventListener('click', async ()=>{await store.clearCustomMedia(id,'movie','background');hideModal();location.hash=`/movie/${id}`;});
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(id,'movie',{background:u});hideModal();location.hash=`/movie/${id}`;}});
  });
}

async function renderHist(tmdbId) {
  const c=document.getElementById('watch-hist'); if(!c) return;
  const all = await store.getHistory();
  const w=all.filter(h=>h.tmdbId==tmdbId&&h.mediaType==='movie');
  if(!w.length){ c.innerHTML='<div style="padding:12px;color:var(--text-muted);font-size:13px">No watches</div>'; return; }
  c.innerHTML=w.map((h,i)=>`<div class="media-row"><div class="media-row__info"><div class="media-row__meta">Watch #${w.length-i} · ${formatDate(h.watchedAt)} at ${new Date(h.watchedAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true})}</div></div><button class="btn btn--sm btn--danger" data-rm="${h.id}">✕</button></div>`).join('');
  c.querySelectorAll('[data-rm]').forEach(b=>b.addEventListener('click', async ()=>{await store.removeWatch(b.dataset.rm);showToast('Removed','success');renderHist(tmdbId);}));
}
