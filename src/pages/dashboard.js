import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, formatRuntime, formatRuntimeLong, getYear, escapeHtml, isWithinDays } from '../utils.js';
import { ratingDisplay } from '../components/rating.js';

const GENRE_COLORS = {'Action':'#e53935','Adventure':'#ff7043','Animation':'#42a5f5','Comedy':'#66bb6a','Crime':'#78909c','Documentary':'#8d6e63','Drama':'#ab47bc','Family':'#26c6da','Fantasy':'#7e57c2','History':'#d4e157','Horror':'#ef5350','Music':'#ec407a','Mystery':'#5c6bc0','Romance':'#f06292','Science Fiction':'#29b6f6','Thriller':'#ffa726','War':'#8d6e63','Western':'#a1887f'};
function gc(n){return GENRE_COLORS[n]||'#78909c';}
function fmtDHM(m){const d=Math.floor(m/1440),h=Math.floor((m%1440)/60),mn=m%60;return `${d}d ${h}h ${mn}m`;}
function fmtTime(iso){if(!iso)return '';const d=new Date(iso);return d.toLocaleDateString('en-US',{day:'numeric',month:'short'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});}

export async function render() {
  const history = await store.getHistory();
  const progress = await store.getAllProgress();
  const lists = await store.getLists();
  const watchlist = lists.find(l => l.isDefault);

  const movieW = history.filter(h => h.mediaType === 'movie');
  const epW = history.filter(h => h.mediaType === 'episode');
  const uniqueMovies = new Set(movieW.map(h => h.tmdbId)).size;
  const uniqueShows = new Set(epW.map(h => h.showTmdbId).filter(Boolean)).size;
  let movieMins = 0, epMins = 0;
  for (const h of movieW) { const c = await store.getCached(h.tmdbId, 'movie'); movieMins += c?.runtime || 120; }
  for (const h of epW) { epMins += 45; }

  // Up Next — two-tier sort matching Progress page
  const watchingEntries = Object.entries(progress).filter(([,p]) => p.status === 'watching');
  
  // Pre-compute tier data for sorting
  const upNextCandidates = [];
  for (const [sid] of watchingEntries) {
    let show = await store.getCached(parseInt(sid), 'tv');
    if (!show) { try { show = await api.getTV(parseInt(sid)); await store.setCache(parseInt(sid), 'tv', show); } catch { continue; } }
    const watched = await store.getShowWatchedEpisodes(sid);
    const totalEps = show.number_of_episodes || 0;
    const watchedCount = watched.length;
    const isCompleted = totalEps > 0 && watchedCount > 0 && (watchedCount % totalEps === 0);
    const lastWatch = history.find(h => h.showTmdbId == sid);
    const lastTime = lastWatch ? new Date(lastWatch.watchedAt).getTime() : 0;
    
    // Determine next episode based on MOST RECENTLY WATCHED by TIME (not highest ep number)
    // This correctly handles rewatches — if rewatching from S01, last-by-time is the rewatch position
    let nextEp = null;
    if (watched.length === 0) { nextEp = { sn: 1, en: 1 }; }
    else {
      // Find the most recently watched episode by time from history (already sorted newest-first)
      const lastByTime = history.find(h => h.showTmdbId == sid && h.mediaType === 'episode');
      const lastSn = lastByTime?.seasonNumber;
      const lastEn = lastByTime?.episodeNumber;
      if (lastSn != null && lastEn != null) {
        const curS = show.seasons?.find(s => s.season_number === lastSn);
        if (curS && lastEn < curS.episode_count) {
          nextEp = { sn: lastSn, en: lastEn + 1 };
        } else {
          // End of season — try next season
          const nxt = show.seasons?.find(s => s.season_number === lastSn + 1 && s.episode_count > 0);
          if (nxt) nextEp = { sn: nxt.season_number, en: 1 };
          // else: end of show — no next ep (unless completed, handled below)
        }
      }
    }
    // For shows at end with no next ep: wrap around to S1E1 for rewatch
    if (!nextEp && watched.length > 0) nextEp = { sn: 1, en: 1 };
    if (!nextEp) continue;
    
    upNextCandidates.push({ show, ...nextEp, isCompleted, lastTime });
  }
  
  // Sort: in-progress first, then completed; within each tier by last played
  upNextCandidates.sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
    return b.lastTime - a.lastTime;
  });
  
  const upNext = upNextCandidates.slice(0, 5);
  // Fetch episode names for Up Next
  for (const u of upNext) {
    try { const season = await api.getSeason(u.show.id, u.sn); const ep = season.episodes?.find(e => e.episode_number === u.en); u.epName = ep?.name || ''; } catch { u.epName = ''; }
  }

  // Upcoming
  const upcoming = [];
  for (const [sid] of watchingEntries) {
    const show = await store.getCached(parseInt(sid), 'tv');
    if (!show?.next_episode_to_air) continue;
    if (new Date(show.next_episode_to_air.air_date) > new Date()) upcoming.push({ show, ep: show.next_episode_to_air });
  }
  upcoming.sort((a,b) => new Date(a.ep.air_date) - new Date(b.ep.air_date));

  // Last 30 days
  const last30w = history.filter(h => isWithinDays(h.watchedAt, 30));
  const l30m = last30w.filter(h => h.mediaType === 'movie').length;
  const l30e = last30w.filter(h => h.mediaType === 'episode').length;
  let l30mins = 0; last30w.forEach(h => { l30mins += h.mediaType === 'movie' ? 120 : 45; });
  const dailyData = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate()-i); const ds = d.toISOString().slice(0,10); const dw = history.filter(h => h.watchedAt?.slice(0,10)===ds); let mins=0; dw.forEach(h=>{mins+=h.mediaType==='movie'?120:45;}); const dayMovies=dw.filter(h=>h.mediaType==='movie').length; const dayEps=dw.filter(h=>h.mediaType==='episode').length; const dayShows=new Set(dw.filter(h=>h.mediaType==='episode').map(h=>h.showTmdbId).filter(Boolean)).size; dailyData.push({date:ds,movies:dayMovies,episodes:dayEps,shows:dayShows,mins,label:d.toLocaleDateString('en-US',{day:'numeric'})}); }
  const maxMins = Math.max(...dailyData.map(d=>d.mins), 1);

  // Genre breakdown
  const genreCounts = {};
  for (const h of last30w) { const cK=h.mediaType==='episode'?h.showTmdbId:h.tmdbId; const cT=h.mediaType==='episode'?'tv':'movie'; const cached=await store.getCached(cK,cT); if(cached?.genres) cached.genres.forEach(g=>{if(!genreCounts[g.name])genreCounts[g.name]={name:g.name,movies:0,episodes:0,shows:new Set()};if(h.mediaType==='movie')genreCounts[g.name].movies++;else{genreCounts[g.name].episodes++;genreCounts[g.name].shows.add(h.showTmdbId);}}); }
  const genres = Object.values(genreCounts).map(g=>({...g,shows:g.shows?.size||0,total:g.movies+g.episodes})).sort((a,b)=>b.total-a.total).slice(0,10);
  const maxGenre = genres[0]?.total || 1;

  const wlItems = watchlist?.items?.slice(0, 10) || [];
  const recent = history.slice(0, 10);

  if (history.length === 0) {
    return `<div class="page"><div class="empty-state" style="padding:80px 20px"><div class="empty-state__icon">🎬</div><div class="empty-state__title">Welcome to Watch History Ultimatum</div><div class="empty-state__text">Search for a movie or TV show above to start tracking, or import your data from Trakt.</div><a href="#/settings" class="btn btn--primary" style="margin-top:12px">Import from Trakt →</a></div></div>`;
  }

  // Helper: poster card with details below + rating badge
  function posterCard(href, imgHtml, title, sub, rating, landscape = false) {
    return `<a href="${href}" class="poster-scroll__card ${landscape?'poster-scroll__card--landscape':''}">
      ${imgHtml}
      ${rating ? `<span class="poster-scroll__rating">★${rating}</span>` : ''}
      <div class="poster-scroll__overlay"><div class="poster-scroll__title">${title}</div><div class="poster-scroll__sub">${sub}</div></div>
    </a>`;
  }

  return `<div class="page">
    <div class="stats-row">
      <div class="stat-card stat-card--accent"><div class="stat-card__label">Movies</div><div class="stat-card__value">${fmtDHM(movieMins)}</div><div class="stat-card__sub">${uniqueMovies} movies (${movieW.length} plays)</div></div>
      <div class="stat-card" style="border-top:3px solid var(--purple)"><div class="stat-card__label">TV Shows</div><div class="stat-card__value">${fmtDHM(epMins)}</div><div class="stat-card__sub">${epW.length} episodes (${epW.length} plays of ${uniqueShows} shows)</div></div>
      <div class="stat-card stat-card--blue"><div class="stat-card__label">Total Watch Time</div><div class="stat-card__value">${fmtDHM(movieMins+epMins)}</div><div class="stat-card__sub">${formatRuntimeLong(movieMins+epMins).days} days</div></div>
    </div>

    ${upNext.length > 0 ? `<div class="section">
      <div class="section__header"><div class="section__title">Up Next</div><a href="#/progress" class="btn btn--sm btn--ghost">View all →</a></div>
        <div class="poster-scroll">${await (async()=>{ const cards=[]; for(const u of upNext){
          const bg = u.show.backdrop_path ? api.IMG.backdrop(u.show.backdrop_path) : null;
          const img = bg ? `<img src="${bg}" alt="${escapeHtml(u.show.name)}">` : (u.show.poster_path ? `<img src="${api.IMG.poster(u.show.poster_path)}">` : '<div class="no-poster" style="aspect-ratio:16/9">?</div>');
          const r = await store.getRating(u.show.id, 'tv');
          const yr = getYear(u.show.first_air_date);
          const endYr = u.show.status === 'Ended' ? getYear(u.show.last_air_date) : '';
          const showLabel = `${escapeHtml(u.show.name)} (${yr}${endYr?'\u2013'+endYr:'\u2013'})`;
          cards.push(posterCard(`#/episode/${u.show.id}/${u.sn}/${u.en}`, img, showLabel, `${u.sn}x${String(u.en).padStart(2,'0')} ${escapeHtml(u.epName||'')}`, r, !!bg));
        } return cards.join('');})()}</div>
    </div>` : ''}

    ${upcoming.length > 0 ? `<div class="section">
      <div class="section__header"><div class="section__title">Upcoming Schedule</div></div>
      <div class="show-more-wrap ${upcoming.length>4?'collapsed':''}" id="upcoming-wrap">
        <div class="poster-scroll">${upcoming.map(u => {
          const bg = u.show.backdrop_path ? api.IMG.backdrop(u.show.backdrop_path) : null;
          const img = bg ? `<img src="${bg}">` : '<div class="no-poster" style="aspect-ratio:16/9">?</div>';
          const yr = getYear(u.show.first_air_date);
          const endYr = u.show.status === 'Ended' ? getYear(u.show.last_air_date) : '';
          const showLabel = `${escapeHtml(u.show.name)} (${yr}${endYr?'\u2013'+endYr:'\u2013'})`;
          const epLabel = u.ep.name ? `${u.ep.season_number}x${String(u.ep.episode_number).padStart(2,'0')} ${escapeHtml(u.ep.name)}` : `S${String(u.ep.season_number).padStart(2,'0')}E${String(u.ep.episode_number).padStart(2,'0')}`;
          return posterCard(`#/show/${u.show.id}`, img, showLabel, `${epLabel} · ${formatDate(u.ep.air_date)}`, null, true);
        }).join('')}</div>
      </div>${upcoming.length>4?'<button class="show-more-btn" data-toggle="upcoming-wrap">Show more</button>':''}
    </div>` : ''}

    ${wlItems.length > 0 ? `<div class="section">
      <div class="section__header"><div class="section__title">Watchlist</div><a href="#/lists/${watchlist.id}" class="btn btn--sm btn--ghost">View all (${watchlist.items.length}) →</a></div>
      <div class="poster-scroll">${await (async()=>{ const cards=[]; for(const item of wlItems){
        const isSeason = item.mediaType === 'season';
        const isEp = item.mediaType === 'episode';
        const cacheId = (isSeason || isEp) ? (item.showTmdbId || item.tmdbId) : item.tmdbId;
        const cacheType = (isSeason || isEp) ? 'tv' : item.mediaType;
        const cached = await store.getCached(cacheId, cacheType);
        let poster = cached?.poster_path ? api.IMG.poster(cached.poster_path,'w342') : null;
        if (!poster && item.posterPath) poster = api.IMG.poster(item.posterPath, 'w342');
        const title = cached?.title||cached?.name||item.title||'#'+item.tmdbId;
        const route = isEp ? `/episode/${item.showTmdbId||item.tmdbId}/${item.seasonNumber}/${item.episodeNumber}` : isSeason ? `/show/${item.showTmdbId||item.tmdbId}/season/${item.seasonNumber}` : item.mediaType==='movie'?`/movie/${item.tmdbId}`:`/show/${item.tmdbId}`;
        const r = await store.getRating(item.tmdbId, item.mediaType === 'tv' ? 'tv' : item.mediaType);
        const img = poster ? `<img src="${poster}">` : `<div class="no-poster" style="aspect-ratio:2/3">${escapeHtml(title)}</div>`;
        cards.push(posterCard(`#${route}`, img, escapeHtml(title), `<span class="badge badge--${item.mediaType}">${item.mediaType}</span>`, r));
      } return cards.join('');})()}</div>
    </div>` : ''}

    <div class="section">
      <div class="section__header"><div class="section__title">Last 30 Days</div></div>
      <div class="dash-summary"><strong>${formatRuntime(l30mins)}</strong> watched — <strong>${l30e}</strong> episodes — <strong>${l30m}</strong> movies</div>
      <div class="bar-chart">${dailyData.map(d=>{const h=d.mins>0?Math.max(4,(d.mins/maxMins)*100):0;return `<div class="bar-chart__col" style="height:${h}%" data-tip="${d.date} · ${formatRuntime(d.mins)} · ${d.movies} movies · ${d.episodes} episodes · ${d.shows} shows"></div>`;}).join('')}</div>
      <div class="bar-chart__labels">${dailyData.filter((_,i)=>i%5===0||i===29).map(d=>`<span>${d.label}</span>`).join('')}</div>
      ${genres.length>0?`<div style="margin-top:20px"><div style="font-size:13px;font-weight:600;margin-bottom:10px;color:var(--text-sec)">Genre Breakdown</div><div class="genre-bars">${genres.map(g=>{const pct=(g.total/maxGenre*100).toFixed(0);const pA=last30w.length>0?(g.total/last30w.length*100).toFixed(1):'0';return `<div class="genre-row"><div class="genre-row__label">${g.name}</div><div class="genre-row__bar"><div class="genre-row__fill" style="width:${pct}%;background:${gc(g.name)}"><span class="genre-row__info">${g.episodes}ep · ${g.movies}m · ${g.shows}sh</span></div></div><div class="genre-row__pct">${pA}%</div></div>`;}).join('')}</div></div>`:''}
    </div>

    <div class="section">
      <div class="section__header"><div class="section__title">Recently Watched</div><a href="#/history" class="btn btn--sm btn--ghost">View all →</a></div>
      <div class="poster-scroll">${await (async()=>{ const cards=[]; for(const h of recent){
        const isEp = h.mediaType==='episode';
        const cK = isEp ? h.showTmdbId : h.tmdbId; const cT = isEp ? 'tv' : 'movie';
        const cached = await store.getCached(cK, cT);
        const rating = await store.getRating(isEp?h.showTmdbId:h.tmdbId, isEp?'tv':'movie', isEp?h.seasonNumber:null, isEp?h.episodeNumber:null);
        let title, sub;
        if (isEp) {
          const epName = h.title || '';
          const yr = cached?.first_air_date?.slice(0,4) || '';
          const endYr = cached?.status === 'Ended' ? cached?.last_air_date?.slice(0,4) : '';
          title = `${escapeHtml(h.showTitle||'')} (${yr}${endYr?'\u2013'+endYr:'\u2013'})`;
          sub = `${h.seasonNumber}x${String(h.episodeNumber).padStart(2,'0')} ${escapeHtml(epName)}`;
        } else {
          const yr = cached?.release_date?.slice(0,4) || '';
          title = `${escapeHtml(h.title||'?')}${yr?' ('+yr+')':''}`;
          sub = formatDate(h.watchedAt);
        }
        const route = isEp ? `/episode/${h.showTmdbId}/${h.seasonNumber}/${h.episodeNumber}` : `/movie/${h.tmdbId}`;
        let img;
        if (isEp) {
          const bg = cached?.backdrop_path ? api.IMG.backdrop(cached.backdrop_path) : null;
          if (bg) img = `<img src="${bg}">`;
          else if (cached?.poster_path) img = `<img src="${api.IMG.poster(cached.poster_path)}">`;
          else if (h.posterPath) img = `<img src="${api.IMG.poster(h.posterPath)}">`;
          else img = '<div class="no-poster" style="aspect-ratio:16/9">?</div>';
        } else {
          if (cached?.poster_path) img = `<img src="${api.IMG.poster(cached.poster_path,'w342')}">`;
          else if (h.posterPath) img = `<img src="${api.IMG.poster(h.posterPath,'w342')}">`;
          else img = '<div class="no-poster" style="aspect-ratio:2/3">?</div>';
        }
        cards.push(posterCard(`#${route}`, img, title, `${sub}<br><span style="font-size:10px;color:var(--text-muted)">${fmtTime(h.watchedAt)}</span>`, rating, isEp && !!(cached?.backdrop_path)));
      } return cards.join('');})()}</div>
    </div>
  </div>`;
}

export function init() {
  document.querySelectorAll('.show-more-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const wrap = document.getElementById(btn.dataset.toggle);
      if (wrap) { wrap.classList.toggle('collapsed'); btn.textContent = wrap.classList.contains('collapsed') ? 'Show more' : 'Show less'; }
    });
  });
}
