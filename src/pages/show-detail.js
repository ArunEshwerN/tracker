import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, getYear, escapeHtml } from '../utils.js';
import { renderRating, initRating, ratingDisplay } from '../components/rating.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

export async function render(params) {
  const id = parseInt(params.id);
  let show = await store.getCached(id, 'tv');
  if (!show || !show.external_ids) { try { show = await api.getTV(id); await store.setCache(id, 'tv', show); } catch { if (!show) return `<div class="page"><div class="empty-state"><div class="empty-state__title">Show not found</div></div></div>`; } }
  const custom = await store.getCustomMedia(id, 'tv');
  const bgImg = custom.background || (show.backdrop_path ? api.IMG.backdrop(show.backdrop_path) : '');
  const posterImg = custom.poster || (show.poster_path ? api.IMG.poster(show.poster_path) : '');
  const rating = await store.getRating(id, 'tv');
  const notes = await store.getNotes(id, 'tv');
  const watchedEps = await store.getShowWatchedEpisodes(id);
  const totalEps = show.number_of_episodes || 0;
  const pct = totalEps > 0 ? Math.round((watchedEps.length / totalEps) * 100) : 0;
  const progress = await store.getProgress(id);
  const lists = await store.getLists();
  const inLists = lists.filter(l => l.items.some(i => i.tmdbId == id && i.mediaType === 'tv'));
  const cast = (show.credits?.cast || []).slice(0, 20);

  // Pre-resolve season ratings
  const seasonRatings = {};
  for (const s of (show.seasons||[])) {
    if (s.season_number > 0) seasonRatings[s.season_number] = await store.getRating(id,'tv',s.season_number);
  }

  return `<div class="page">
    ${bgImg ? `<div class="detail-hero" style="background-image:url('${bgImg}')"><button class="bg-edit-overlay" id="edit-bg">🖼 Change Background</button>` : '<div>'}
      <div class="detail-header">
        <div class="detail-poster">${posterImg ? `<img src="${posterImg}">` : '<div class="no-poster" style="height:300px">No Poster</div>'}<div class="poster-edit-overlay" id="edit-poster"><span>📷 Change</span></div></div>
        <div class="detail-info">
          <h1 class="detail-title">${escapeHtml(show.name)} <span style="font-weight:400;color:var(--text-sec)">(${getYear(show.first_air_date)}${show.status==='Ended'?'–'+getYear(show.last_air_date):'–'})</span></h1>
          <div class="detail-meta">
            <span>${getYear(show.first_air_date)}–${show.status==='Ended'?getYear(show.last_air_date):'Present'}</span>
            <span>${show.number_of_seasons} Season${show.number_of_seasons!==1?'s':''}</span>
            <span>${totalEps} Episodes</span><span>TMDB: ${show.vote_average?.toFixed(1)||'—'}</span>
          </div>
          <div class="detail-genres">${(show.genres||[]).map(g=>`<span class="badge badge--tv">${g.name}</span>`).join('')}</div>
          <div class="detail-actions">
            <button class="btn" id="rate-show">★ <span id="show-rating-display">${rating?rating+'/10':'Rate Show'}</span></button>
            <button class="btn" id="add-to-list">+ List</button>
            <button class="btn ${progress?.status==='watching'?'btn--primary':''}" id="track-show">${progress?progress.status:'Track'}</button>
          </div>
          <div style="display:flex;align-items:center;gap:12px;margin:12px 0">
            <div class="progress-bar" style="max-width:300px"><div class="progress-bar__fill" style="width:${pct}%"></div></div>
            <span style="font-family:var(--mono);font-size:13px">${watchedEps.length}/${totalEps} (${pct}%)</span>
          </div>
          ${inLists.length?`<div style="font-size:12px;color:var(--text-muted)">In: ${inLists.map(l=>`<a href="#/lists/${l.id}">${escapeHtml(l.name)}</a>`).join(', ')}</div>`:''}
          <div class="ext-links">
            ${show.external_ids?.imdb_id?`<a href="https://www.imdb.com/title/${show.external_ids.imdb_id}" target="_blank" class="ext-link">IMDb</a>`:''}
            ${show.external_ids?.imdb_id?`<a href="https://trakt.tv/search/imdb/${show.external_ids.imdb_id}" target="_blank" class="ext-link">Trakt</a>`:''}
          </div>
          <div class="detail-overview" style="margin-top:12px">${escapeHtml(show.overview)}</div>
        </div>
      </div>
    </div>
    ${cast.length>0?`<div class="detail-section"><div class="detail-section__title">Cast</div>
      <div class="cast-grid">${cast.map(c=>`<div class="cast-card">
        ${c.profile_path?`<img src="${api.IMG.profile(c.profile_path)}">`:`<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'%3E%3Crect fill='%23252530' width='80' height='80'/%3E%3Ctext x='40' y='45' text-anchor='middle' fill='%2375758a' font-size='24'%3E?%3C/text%3E%3C/svg%3E">`}
        <div class="cast-card__name">${escapeHtml(c.name)}</div><div class="cast-card__char">${escapeHtml(c.character)}</div>
      </div>`).join('')}</div></div>`:''}
    <div class="detail-section"><div class="detail-section__title">Notes</div>
      <textarea class="form-textarea" id="show-notes">${escapeHtml(notes)}</textarea>
      <button class="btn btn--sm" id="save-notes" style="margin-top:8px">Save</button></div>
    <div class="detail-section"><div class="detail-section__title">Seasons</div>
      <div id="seasons-container">${(show.seasons||[]).filter(s=>s.season_number>0).map(s=>{
        const sW=watchedEps.filter(e=>e.seasonNumber===s.season_number).length;
        const sT=s.episode_count||0;const sPct=sT>0?Math.round((sW/sT)*100):0;
        const sR=seasonRatings[s.season_number];
        const sPoster=s.poster_path?api.IMG.poster(s.poster_path,'w92'):'';
        return `<div class="season-block">
          <div class="season-header" data-season="${s.season_number}">
            <span class="season-header__arrow" id="arrow-${s.season_number}">▶</span>
            ${sPoster?`<img src="${sPoster}" class="season-header__poster">`:'' }
            <a href="#/show/${id}/season/${s.season_number}" class="season-header__name" style="color:var(--text)">Season ${s.season_number}</a>
            <div class="season-header__progress"><div class="progress-bar"><div class="progress-bar__fill" style="width:${sPct}%"></div></div><span>${sW}/${sT}</span></div>
            <span class="season-header__rating" id="srating-${s.season_number}">${sR?`★ ${sR}`:''}</span>
            <button class="btn btn--sm" data-rate-season="${s.season_number}" onclick="event.stopPropagation()">Rate</button>
          </div>
          <div class="season-episodes" id="eps-${s.season_number}"></div>
        </div>`;
      }).join('')}</div>
    </div>
  </div>`;
}

export async function init(params) {
  const id = parseInt(params.id);
  const show = await store.getCached(id, 'tv');
  const custom = await store.getCustomMedia(id, 'tv');

  document.querySelectorAll('.season-header[data-season]').forEach(header => {
    header.addEventListener('click', async () => {
      const sn=parseInt(header.dataset.season);
      const epsEl=document.getElementById(`eps-${sn}`);
      const arrow=document.getElementById(`arrow-${sn}`);
      if(epsEl.classList.contains('open')){epsEl.classList.remove('open');arrow.classList.remove('open');return;}
      epsEl.classList.add('open');arrow.classList.add('open');
      if(epsEl.dataset.loaded)return;
      epsEl.innerHTML='<div class="loading">Loading episodes</div>';
      try{const season=await api.getSeason(id,sn);epsEl.dataset.loaded='1';await renderEpisodes(epsEl,id,sn,season.episodes||[],show);}
      catch{epsEl.innerHTML='<div style="padding:12px;color:#ef5350">Failed to load</div>';}
    });
  });

  document.querySelectorAll('[data-rate-season]').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      const sn=parseInt(btn.dataset.rateSeason);const cur=await store.getRating(id,'tv',sn);
      showModal(`Rate Season ${sn}`,renderRating(cur,{id:'sr'}),`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      let sel=cur;initRating('sr',v=>sel=v);
      document.getElementById('mc')?.addEventListener('click',hideModal);
      document.getElementById('ms')?.addEventListener('click', async ()=>{
        if(sel) await store.setRating(id,'tv',sel,sn);
        hideModal();showToast(`Season ${sn}: ${sel}/10`,'success');
        const sRel = document.getElementById(`srating-${sn}`);
        if (sRel) sRel.textContent = sel ? `★ ${sel}` : '';
      });
    });
  });

  document.getElementById('rate-show')?.addEventListener('click', async ()=>{
    const cur=await store.getRating(id,'tv');
    showModal('Rate Show',renderRating(cur,{id:'shr'}),`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    let sel=cur;initRating('shr',v=>sel=v);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('ms')?.addEventListener('click', async ()=>{
      if(sel) await store.setRating(id,'tv',sel);
      hideModal();showToast(`Rated ${sel}/10`,'success');
      const el = document.getElementById('show-rating-display');
      if (el) el.textContent = sel ? sel+'/10' : 'Rate Show';
    });
  });

  document.getElementById('add-to-list')?.addEventListener('click', async ()=>{
    const ls=await store.getLists();
    showModal('Add to List',ls.map(l=>`<div class="media-row" style="cursor:pointer" data-la="${l.id}"><div class="media-row__info"><div class="media-row__title">${escapeHtml(l.name)}</div></div></div>`).join(''));
    document.querySelectorAll('[data-la]').forEach(el=>{el.addEventListener('click', async ()=>{await store.addToList(el.dataset.la,{tmdbId:id,mediaType:'tv',title:show?.name||''});hideModal();showToast('Added!','success');});});
  });

  document.getElementById('track-show')?.addEventListener('click', async ()=>{
    const p=await store.getProgress(id);const next=!p?'watching':p.status==='watching'?'archived':p.status==='archived'?'dropped':'watching';
    await store.setProgress(id,next,show?.name||'');showToast(`Show: ${next}`,'success');location.hash=`/show/${id}`;
  });

  document.getElementById('save-notes')?.addEventListener('click', async ()=>{await store.setNotes(id,'tv',document.getElementById('show-notes').value);showToast('Saved','success');});

  document.getElementById('edit-poster')?.addEventListener('click',()=>{
    showModal('Custom Poster URL',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>${custom.poster?'<button class="btn btn--sm btn--danger" id="reset-p" style="margin-top:8px">Reset to Default</button>':''}`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('reset-p')?.addEventListener('click', async ()=>{await store.clearCustomMedia(id,'tv','poster');hideModal();location.hash=`/show/${id}`;});
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(id,'tv',{poster:u});hideModal();location.hash=`/show/${id}`;}});
  });
  document.getElementById('edit-bg')?.addEventListener('click',()=>{
    showModal('Custom Background URL',`<div class="form-group"><label class="form-label">Image URL</label><input class="form-input" id="cust-url" placeholder="https://..."></div>${custom.background?'<button class="btn btn--sm btn--danger" id="reset-b" style="margin-top:8px">Reset to Default</button>':''}`,`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
    document.getElementById('mc')?.addEventListener('click',hideModal);
    document.getElementById('reset-b')?.addEventListener('click', async ()=>{await store.clearCustomMedia(id,'tv','background');hideModal();location.hash=`/show/${id}`;});
    document.getElementById('ms')?.addEventListener('click', async ()=>{const u=document.getElementById('cust-url')?.value.trim();if(u){await store.setCustomMedia(id,'tv',{background:u});hideModal();location.hash=`/show/${id}`;}});
  });
}

async function renderEpisodes(container,showId,sn,episodes,show) {
  const epCards = [];
  for (const ep of episodes) {
    const watched = await store.getEpisodeWatched(showId,sn,ep.episode_number);
    const epR = await store.getRating(showId,'tv',sn,ep.episode_number);
    const still=ep.still_path?api.IMG.still(ep.still_path):'';
    epCards.push(`<div class="episode-row">
      <input type="checkbox" class="episode-row__check" ${watched?'checked':''} data-ep="${ep.episode_number}">
      <span class="episode-row__num">E${String(ep.episode_number).padStart(2,'0')}</span>
      ${still?`<img src="${still}" style="width:80px;height:45px;object-fit:cover;border-radius:3px;flex-shrink:0" loading="lazy">`:'' }
      <a href="#/episode/${showId}/${sn}/${ep.episode_number}" class="episode-row__title" style="color:var(--text)">${escapeHtml(ep.name||'')}</a>
      <span class="episode-row__rating" id="eprating-${sn}-${ep.episode_number}">${ratingDisplay(epR)}</span>
      <span class="episode-row__date">${ep.runtime?formatRuntime(ep.runtime):''}</span>
      <div class="episode-row__actions">
        <button class="btn btn--sm btn--ghost" data-rate-ep="${ep.episode_number}" title="Rate">★</button>
        <button class="btn btn--sm btn--ghost" data-log-ep="${ep.episode_number}" title="Log at date">📅</button>
      </div>
    </div>`);
  }
  container.innerHTML = epCards.join('');

  container.querySelectorAll('.episode-row__check[data-ep]').forEach(cb=>{
    cb.addEventListener('change', async ()=>{
      const en=parseInt(cb.dataset.ep);
      if(cb.checked){
        const ep=episodes.find(e=>e.episode_number===en);
        await store.addWatch({tmdbId:ep.id,mediaType:'episode',showTmdbId:showId,showTitle:show?.name||'',seasonNumber:sn,episodeNumber:en,title:ep?.name||'',posterPath:show?.poster_path||'',stillPath:ep.still_path||''});
        showToast(`S${String(sn).padStart(2,'0')}E${String(en).padStart(2,'0')} watched`,'success');
      } else {
        const hist = await store.getHistory();
        const h=hist.find(e=>e.showTmdbId==showId&&e.seasonNumber===sn&&e.episodeNumber===en);
        if(h) await store.removeWatch(h.id);
      }
    });
  });

  container.querySelectorAll('[data-log-ep]').forEach(btn=>{
    btn.addEventListener('click',()=>{
      const en=parseInt(btn.dataset.logEp);const ep=episodes.find(e=>e.episode_number===en);const now=new Date().toISOString().slice(0,16);
      showModal(`Log S${String(sn).padStart(2,'0')}E${String(en).padStart(2,'0')}`,
        `<div class="form-group"><label class="form-label">When?</label><input type="datetime-local" class="form-input" id="log-date" value="${now}"></div>`,
        `<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Log</button>`);
      document.getElementById('mc')?.addEventListener('click',hideModal);
      document.getElementById('ms')?.addEventListener('click', async ()=>{
        const dt=document.getElementById('log-date')?.value;
        await store.addWatch({tmdbId:ep.id,mediaType:'episode',showTmdbId:showId,showTitle:show?.name||'',seasonNumber:sn,episodeNumber:en,title:ep?.name||'',posterPath:show?.poster_path||'',stillPath:ep.still_path||'',watchedAt:dt?new Date(dt).toISOString():undefined});
        hideModal();showToast('Logged!','success');await renderEpisodes(container,showId,sn,episodes,show);
      });
    });
  });

  container.querySelectorAll('[data-rate-ep]').forEach(btn=>{
    btn.addEventListener('click', async ()=>{
      const en=parseInt(btn.dataset.rateEp);const cur=await store.getRating(showId,'tv',sn,en);
      showModal(`Rate S${sn}E${en}`,renderRating(cur,{id:'er'}),`<button class="btn" id="mc">Cancel</button><button class="btn btn--primary" id="ms">Save</button>`);
      let sel=cur;initRating('er',v=>sel=v);
      document.getElementById('mc')?.addEventListener('click',hideModal);
      document.getElementById('ms')?.addEventListener('click', async ()=>{
        if(sel) await store.setRating(showId,'tv',sel,sn,en);
        hideModal();showToast(`Rated ${sel}/10`,'success');
        const el = document.getElementById(`eprating-${sn}-${en}`);
        if (el) el.innerHTML = ratingDisplay(sel);
      });
    });
  });
}
