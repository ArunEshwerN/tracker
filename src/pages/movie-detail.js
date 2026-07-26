import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import {
  formatDate, formatRuntime, formatTime, getYear, escapeHtml, relativeDay, plural,
} from '../core/utils.js';
import { imdbUrl, letterboxdUrl, traktMovieUrl, tmdbUrl, justWatchUrl } from '../core/links.js';
import { renderRating, initRating, ratingCaption } from '../ui/rating.js';
import { showModal, hideModal, confirmModal } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { renderCastSection } from '../ui/cast.js';
import { card, rail, section, emptyState } from '../ui/card.js';
import { renderHero, initHero, score, genreChips, extLinks, bestLogo } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { refreshRoute } from '../core/router.js';
import { providerStrip } from '../ui/providers.js';

async function loadMovie(id) {
  let movie = await store.getCached(id, 'movie');

  // Older cache entries predate images/providers, so refetch when thin.
  if (!movie || !movie.imdb_id || !movie.images) {
    try {
      movie = await tmdb.getMovie(id);
      await store.setCache(id, 'movie', movie);
    } catch {
      if (!movie) return null;
    }
  }

  return movie;
}

export async function render(params) {
  const id = parseInt(params.id, 10);
  const movie = await loadMovie(id);

  if (!movie) {
    return `<div class="page">${emptyState({
      title: 'Movie not found',
      text: 'TMDB has nothing at this id, and nothing is cached locally.',
      iconName: 'film',
      action: '<a class="btn btn--primary" href="#/">Back home</a>',
    })}</div>`;
  }

  const custom = await store.getCustomMedia(id, 'movie');
  const logo = bestLogo(movie.images);

  const backdrop = custom.background
    || (movie.backdrop_path ? tmdb.IMG.backdropFull(movie.backdrop_path) : '');
  const poster = custom.poster
    || (movie.poster_path ? tmdb.IMG.posterDetail(movie.poster_path) : '');

  const [plays, history, rating, notes, lists] = await Promise.all([
    store.getPlayCount(id, 'movie'),
    store.getHistory(),
    store.getRating(id, 'movie'),
    store.getNotes(id, 'movie'),
    store.getLists(),
  ]);

  const watches = history.filter(entry => entry.tmdbId == id && entry.mediaType === 'movie');
  const inLists = lists.filter(list =>
    list.items.some(item => item.tmdbId == id && item.mediaType === 'movie'));
  const onWatchlist = lists.find(list => list.isDefault)?.items
    .some(item => item.tmdbId == id && item.mediaType === 'movie');

  const crew = movie.credits?.crew || [];
  const directors = crew.filter(person => person.job === 'Director');
  const writers = crew.filter(person => ['Writer', 'Screenplay', 'Story'].includes(person.job));
  const composer = crew.find(person => person.job === 'Original Music Composer');
  const dop = crew.find(person => person.job === 'Director of Photography');

  const facts = [
    getYear(movie.release_date),
    movie.runtime ? formatRuntime(movie.runtime) : '',
    directors.length
      ? `Directed by <b>${directors.map(d => escapeHtml(d.name)).join(', ')}</b>`
      : '',
    movie.original_language ? movie.original_language.toUpperCase() : '',
  ];

  const scores = [
    score('Your score', rating ? `${rating}` : '', 'mine'),
    score('TMDB', movie.vote_average ? movie.vote_average.toFixed(1) : '', 'tmdb'),
    plays > 0 ? score('Plays', `${plays}`) : '',
  ].join('');

  const imdbId = movie.imdb_id;

  const actions = `
    <button class="btn btn--primary btn--lg" id="log-watch">
      ${icon('play')} ${plays > 0 ? 'Log again' : 'Log a watch'}
    </button>
    <button class="btn btn--lg ${rating ? 'is-on' : ''}" id="rate-btn">
      ${icon('starFill')} <span id="rating-label">${rating ? `${rating} · ${ratingCaption(rating)}` : 'Rate'}</span>
    </button>
    <button class="btn btn--lg ${onWatchlist ? 'is-on' : ''}" id="watchlist-btn">
      ${icon('bookmark')} ${onWatchlist ? 'On watchlist' : 'Watchlist'}
    </button>
    <button class="btn btn--lg" id="add-to-list">${icon('plus')} Add to list</button>`;

  const note = [
    plays > 0
      ? `Played ${plural(plays, 'time')} · last ${relativeDay(watches[0].watchedAt).toLowerCase()} (${formatDate(watches[0].watchedAt)})`
      : '',
    inLists.length
      ? `In ${inLists.map(list => `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}`
      : '',
  ].filter(Boolean).join(' · ');

  const hero = renderHero({
    backdrop,
    poster,
    logo: logo ? tmdb.IMG.logo(logo.file_path, 'w500') : '',
    title: movie.title,
    titleSuffix: getYear(movie.release_date),
    tagline: movie.tagline,
    facts,
    scores,
    genres: genreChips(movie.genres, genre => `#/discover?type=movie&genre=${genre.id}`),
    actions,
    overview: movie.overview,
    note,
  });

  const links = extLinks([
    { kind: 'imdb', label: 'IMDb', href: imdbUrl(imdbId) },
    { kind: 'trakt', label: 'Trakt', href: traktMovieUrl(movie) },
    { kind: 'letterboxd', label: 'Letterboxd', href: letterboxdUrl({ tmdbId: id, imdbId }) },
    { kind: 'tmdb', label: 'TMDB', href: tmdbUrl('movie', id) },
    { kind: 'just', label: 'JustWatch', href: justWatchUrl(movie.title) },
  ]);

  const recommendations = (movie.recommendations?.results || []).slice(0, 18);
  const similar = (movie.similar?.results || []).slice(0, 18);

  const recCards = recommendations.map(item => card({
    href: `#/movie/${item.id}`,
    image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
    title: item.title,
    sub: [getYear(item.release_date), item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '']
      .filter(Boolean).join(' · '),
    blurb: item.overview,
    hover: true,
  })).join('');

  const similarCards = similar.map(item => card({
    href: `#/movie/${item.id}`,
    image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
    title: item.title,
    sub: getYear(item.release_date),
    blurb: item.overview,
    hover: true,
  })).join('');

  return `<div class="page">
    ${hero}

    <div class="section" data-reveal>${links}</div>

    ${await providerStrip(movie, movie.title)}

    <div class="two-col">
      <div>
        ${renderCastSection('Cast', movie.credits?.cast || [])}

        <section class="section" data-reveal>
          <div class="section__head"><h2 class="section__title">Watch history</h2></div>
          <div id="watch-history"></div>
        </section>
      </div>

      <aside>
        <div class="panel" data-reveal>
          <div class="panel__title">Details</div>
          <dl class="fact-list">
            ${fact('Released', formatDate(movie.release_date))}
            ${fact('Runtime', formatRuntime(movie.runtime))}
            ${fact('Status', movie.status)}
            ${fact('Budget', movie.budget ? `$${movie.budget.toLocaleString()}` : '')}
            ${fact('Revenue', movie.revenue ? `$${movie.revenue.toLocaleString()}` : '')}
            ${fact('Writers', writers.slice(0, 3).map(p => p.name).join(', '))}
            ${fact('Cinematography', dop?.name)}
            ${fact('Music', composer?.name)}
            ${fact('Studio', (movie.production_companies || []).slice(0, 2).map(c => c.name).join(', '))}
            ${fact('TMDB votes', movie.vote_count ? movie.vote_count.toLocaleString() : '')}
          </dl>
        </div>

        <div class="panel" data-reveal>
          <div class="panel__title">Your notes</div>
          <textarea class="textarea" id="item-notes"
                    placeholder="What did you think?">${escapeHtml(notes)}</textarea>
          <button class="btn btn--sm" id="save-notes" style="margin-top:10px">${icon('check')} Save note</button>
        </div>
      </aside>
    </div>

    ${recCards ? section({ title: 'Recommended next', body: rail(recCards) }) : ''}
    ${similarCards ? section({ title: 'More like this', body: rail(similarCards) }) : ''}
  </div>`;
}

function fact(label, value) {
  if (!value || value === '—') return '';
  return `<div class="fact"><dt>${label}</dt><dd>${escapeHtml(String(value))}</dd></div>`;
}

export async function init(params) {
  const id = parseInt(params.id, 10);
  const movie = await store.getCached(id, 'movie');
  const custom = await store.getCustomMedia(id, 'movie');

  initHero(
    {
      kind: 'movie',
      tmdbId: id,
      mediaKey: id,
      storeType: 'movie',
      title: movie?.title || '',
    },
    {
      accentSource: custom.poster
        || (movie?.poster_path ? tmdb.IMG.poster(movie.poster_path, 'w185') : null),
      onArtworkChange: () => refreshRoute({ preserveScroll: true }),
    }
  );

  renderWatchHistory(id);

  document.getElementById('log-watch')?.addEventListener('click', () => {
    openLogModal(async watchedAt => {
      await store.addWatch({
        tmdbId: id,
        mediaType: 'movie',
        title: movie?.title || '',
        posterPath: movie?.poster_path || '',
        watchedAt,
      });

      hideModal();
      showToast(`Logged “${movie?.title || 'watch'}”`, 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('rate-btn')?.addEventListener('click', async () => {
    const current = await store.getRating(id, 'movie');

    showModal(
      `Rate ${escapeHtml(movie?.title || 'this film')}`,
      renderRating(current, { id: 'movie-rating' }),
      `<button class="btn" data-modal-cancel>Cancel</button>
       <button class="btn btn--primary" data-rating-save>Save</button>`
    );

    let selected = current;
    initRating('movie-rating', value => { selected = value; });

    document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
    document.querySelector('[data-rating-save]')?.addEventListener('click', async () => {
      await store.setRating(id, 'movie', selected);
      hideModal();
      showToast(selected ? `Rated ${selected}/10 — ${ratingCaption(selected)}` : 'Rating cleared', 'success');
      await refreshRoute({ preserveScroll: true });
    });
  });

  document.getElementById('watchlist-btn')?.addEventListener('click', async () => {
    const lists = await store.getLists();
    const watchlist = lists.find(list => list.isDefault);
    if (!watchlist) return;

    const already = watchlist.items.some(item => item.tmdbId == id && item.mediaType === 'movie');

    if (already) {
      await store.removeFromList(watchlist.id, id, 'movie');
      showToast('Removed from watchlist', 'info');
    } else {
      await store.addToList(watchlist.id, { tmdbId: id, mediaType: 'movie', title: movie?.title || '' });
      showToast('Added to watchlist', 'success');
    }

    await refreshRoute({ preserveScroll: true });
  });

  document.getElementById('add-to-list')?.addEventListener('click', async () => {
    await openListPicker({ tmdbId: id, mediaType: 'movie', title: movie?.title || '' });
  });

  document.getElementById('save-notes')?.addEventListener('click', async () => {
    await store.setNotes(id, 'movie', document.getElementById('item-notes').value);
    showToast('Note saved', 'success');
  });
}

/* ---------- shared bits ---------- */

export function openLogModal(onLog) {
  const now = new Date();
  const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 16);

  showModal(
    'Log a watch',
    `<div class="btn-row" style="margin-bottom:18px">
       <button class="btn btn--primary btn--lg" data-log-now>${icon('play')} Watched just now</button>
     </div>
     <div class="field" style="margin:0">
       <label class="label" for="log-date">Or pick the moment</label>
       <input type="datetime-local" class="input" id="log-date" value="${localNow}">
     </div>`,
    `<button class="btn" data-modal-cancel>Cancel</button>
     <button class="btn btn--primary" data-log-at>Log at that time</button>`
  );

  document.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());
  document.querySelector('[data-log-now]')?.addEventListener('click', () => onLog(undefined));
  document.querySelector('[data-log-at]')?.addEventListener('click', () => {
    const value = document.getElementById('log-date')?.value;
    onLog(value ? new Date(value).toISOString() : undefined);
  });
}

export async function openListPicker(item) {
  const lists = await store.getLists();

  const overlay = showModal(
    'Add to a list',
    lists.length
      ? lists.map(list => {
        const has = list.items.some(existing =>
          existing.tmdbId == item.tmdbId
          && existing.mediaType === item.mediaType
          && existing.seasonNumber === item.seasonNumber
          && existing.episodeNumber === item.episodeNumber);

        return `<button type="button" class="row" style="width:100%;text-align:left" data-list="${list.id}">
          <span class="row__body">
            <span class="row__title">${escapeHtml(list.name)}</span>
            <span class="row__meta">${plural(list.items.length, 'item')}</span>
          </span>
          <span class="badge ${has ? 'badge--watched' : ''}">${has ? 'Added' : 'Add'}</span>
        </button>`;
      }).join('')
      : '<p class="muted">You have no lists yet.</p>',
    `<button class="btn" data-modal-cancel>Close</button>`
  );

  overlay.querySelector('[data-modal-cancel]')?.addEventListener('click', () => hideModal());

  overlay.querySelectorAll('[data-list]').forEach(button => {
    button.addEventListener('click', async () => {
      await store.addToList(button.dataset.list, item);
      hideModal();
      showToast('Added to list', 'success');
    });
  });
}

async function renderWatchHistory(tmdbId) {
  const container = document.getElementById('watch-history');
  if (!container) return;

  const history = await store.getHistory();
  const watches = history.filter(entry => entry.tmdbId == tmdbId && entry.mediaType === 'movie');

  if (watches.length === 0) {
    container.innerHTML = emptyState({
      title: 'Not logged yet',
      text: 'Hit “Log a watch” and it will show up here with the date and time.',
      iconName: 'clock',
    });
    return;
  }

  container.innerHTML = watches.map((entry, index) => `
    <div class="row">
      <span class="row__rank">${watches.length - index}</span>
      <span class="row__body">
        <span class="row__title">${formatDate(entry.watchedAt)} · ${formatTime(entry.watchedAt)}</span>
        <span class="row__meta">${relativeDay(entry.watchedAt)}</span>
      </span>
      <span class="row__actions">
        <button class="btn btn--sm btn--danger btn--icon" data-remove="${entry.id}"
                aria-label="Remove this watch">${icon('trash')}</button>
      </span>
    </div>`).join('');

  container.querySelectorAll('[data-remove]').forEach(button => {
    button.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Remove this watch?',
        message: 'The entry disappears from your history and stats.',
        confirmLabel: 'Remove',
        danger: true,
      });

      if (!ok) return;

      await store.removeWatch(button.dataset.remove);
      showToast('Watch removed', 'info');
      await refreshRoute({ preserveScroll: true });
    });
  });
}
