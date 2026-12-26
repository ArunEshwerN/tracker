/* Quick log: search → movie or episode → date → rating → save. */

import { searchMulti, getTV, getSeason, IMG } from '../../services/tmdb.js';
import * as store from '../../core/store.js';
import { debounce, escapeHtml, getYear, episodeCode } from '../../core/utils.js';
import { summarizeProgress, hasAired } from '../../core/progress.js';
import { showModal } from '../modal.js';
import { openLog } from './media.js';

const logMovie = movie => openLog({
  tmdbId: movie.id, mediaType: 'movie', title: movie.title, posterPath: movie.poster_path || '',
});

async function pickEpisode(showId, name) {
  const overlay = showModal(
    escapeHtml(name),
    `<div class="field"><span class="label">Season</span><select class="select" data-season aria-label="Season"></select></div>
     <div class="pick-list" data-episodes><div class="loading"><span class="spinner"></span> Loading episodes…</div></div>`
  );

  const seasonSelect = overlay.querySelector('[data-season]');
  const host = overlay.querySelector('[data-episodes]');

  try {
    const show = await getTV(showId);
    const watches = await store.getShowWatchedEpisodes(showId);
    const { next } = summarizeProgress(show, watches);
    const seen = new Set(watches.map(entry => `${entry.seasonNumber}:${entry.episodeNumber}`));
    const seasons = (show.seasons || []).filter(season => season.episode_count > 0);
    const initial = next?.sn ?? seasons.find(season => season.season_number > 0)?.season_number;

    seasonSelect.innerHTML = seasons.map(season =>
      `<option value="${season.season_number}" ${season.season_number === initial ? 'selected' : ''}>${escapeHtml(season.name)}</option>`).join('');

    let episodes = [];
    let ticket = 0;

    const paint = async () => {
      const mine = ++ticket;
      const number = Number(seasonSelect.value);
      const season = await getSeason(showId, number);
      if (mine !== ticket) return;

      episodes = (season.episodes || []).filter(episode => hasAired(episode.air_date));
      host.innerHTML = episodes.map((episode, index) => `
        <button type="button" class="pick-row" data-episode="${index}">
          <span class="pick-row__code">${episodeCode(number, episode.episode_number)}</span>
          <span class="pick-row__title">${escapeHtml(episode.name || `Episode ${episode.episode_number}`)}</span>
          <span class="pick-row__state">${seen.has(`${number}:${episode.episode_number}`) ? 'Watched' : ''}</span>
        </button>`).join('') || '<p class="muted">No episodes have aired in this season yet.</p>';

      host.querySelector(`[data-episode="${episodes.findIndex(e => e.episode_number === next?.en && number === next?.sn)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    };

    seasonSelect.addEventListener('change', paint);
    host.addEventListener('click', event => {
      const row = event.target.closest('[data-episode]');
      if (!row) return;
      const episode = episodes[Number(row.dataset.episode)];
      const number = Number(seasonSelect.value);

      openLog({
        mediaType: 'episode',
        tmdbId: episode.id,
        showTmdbId: showId,
        showTitle: show.name,
        seasonNumber: number,
        episodeNumber: episode.episode_number,
        title: episode.name || `Episode ${episode.episode_number}`,
        posterPath: show.poster_path || '',
        stillPath: episode.still_path || '',
      }, { heading: `${show.name} ${episodeCode(number, episode.episode_number)}` });
    });

    await paint();
  } catch {
    host.innerHTML = '<p class="muted">Could not load episodes. Check your connection and try again.</p>';
  }
}

export function openQuickLog() {
  const overlay = showModal(
    'Log a watch',
    `<input type="search" class="input" data-query placeholder="Search for a movie or show…"
            aria-label="Search for a movie or show" autofocus>
     <div class="pick-list" data-results><p class="muted">Start typing a title.</p></div>`
  );

  const input = overlay.querySelector('[data-query]');
  const host = overlay.querySelector('[data-results]');
  let results = [];
  let ticket = 0;

  const search = debounce(async (query, mine) => {
    try {
      const found = (await searchMulti(query)).filter(item => item.media_type !== 'person').slice(0, 10);
      if (mine !== ticket || !overlay.isConnected) return;

      results = found;
      host.innerHTML = results.map((item, index) => `
        <button type="button" class="pick-row" data-result="${index}">
          ${item.poster_path
            ? `<img src="${IMG.posterThumb(item.poster_path)}" alt="" loading="lazy">`
            : '<span class="pick-row__blank"></span>'}
          <span class="pick-row__title">${escapeHtml(item.title || item.name)}</span>
          <span class="pick-row__state">${item.media_type === 'tv' ? 'Series' : 'Movie'} · ${getYear(item.release_date || item.first_air_date)}</span>
        </button>`).join('') || '<p class="muted">Nothing matched.</p>';
    } catch {
      if (mine === ticket) host.innerHTML = '<p class="muted">Search is unavailable right now.</p>';
    }
  }, 260);

  input.addEventListener('input', () => {
    const query = input.value.trim();
    const mine = ++ticket;
    if (query.length >= 2) search(query, mine);
    else host.innerHTML = '<p class="muted">Start typing a title.</p>';
  });

  host.addEventListener('click', event => {
    const row = event.target.closest('[data-result]');
    if (!row) return;
    const item = results[Number(row.dataset.result)];
    if (item.media_type === 'movie') logMovie(item);
    else pickEpisode(item.id, item.name);
  });
}
