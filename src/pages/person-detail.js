import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { formatDate, escapeHtml, getYear, plural } from '../core/utils.js';
import { tmdbUrl } from '../core/links.js';
import { card, rail, section, emptyState } from '../ui/card.js';
import { renderHero, initHero, score, extLinks } from '../ui/hero.js';
import { icon } from '../ui/icons.js';
import { applyArtAccent } from '../core/palette.js';
import { enhance } from '../ui/motion.js';
import { openListPicker } from './movie-detail.js';

const SORTS = [
  { value: 'latest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'popularity', label: 'Most popular' },
  { value: 'rating', label: 'Highest rated' },
  { value: 'votes', label: 'Most voted' },
];

let credits = [];
let sortMode = 'latest';
let filterMode = 'all';

export async function render(params) {
  const id = Number(params.id);
  let person = await store.getCached(id, 'person');

  if (!person || !person.combined_credits) {
    try {
      person = await tmdb.getPerson(id);
      await store.setCache(id, 'person', person);
    } catch {
      if (!person) {
        return `<div class="page">${emptyState({ title: 'Person not found', iconName: 'users' })}</div>`;
      }
    }
  }

  sortMode = 'latest';
  filterMode = 'all';
  credits = mergeCredits(person.combined_credits);

  const lists = await store.getLists();
  const inLists = lists.filter(list =>
    list.items.some(item => item.tmdbId == id && item.mediaType === 'person'));

  const acting = credits.filter(item => item.characters.length > 0);
  const crew = credits.filter(item => item.jobs.length > 0);

  // A person page has no backdrop, so borrow the most popular title's.
  const backdropSource = [...credits]
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .find(item => item.backdrop_path);

  const profile = person.profile_path ? tmdb.IMG.profileDetail(person.profile_path) : '';

  const life = [
    person.birthday ? `Born ${formatDate(person.birthday)}` : '',
    person.deathday ? `Died ${formatDate(person.deathday)}` : '',
    person.place_of_birth || '',
  ].filter(Boolean);

  return `<div class="page">
    ${renderHero({
      backdrop: backdropSource ? tmdb.IMG.backdropFull(backdropSource.backdrop_path) : '',
      poster: profile,
      title: person.name || 'Unknown',
      facts: [
        person.known_for_department || '',
        ...life,
        plural(credits.length, 'credit'),
      ],
      scores: [
        score('Acting', acting.length ? `${acting.length}` : ''),
        score('Crew', crew.length ? `${crew.length}` : ''),
        score('Popularity', Number.isFinite(person.popularity) ? person.popularity.toFixed(0) : ''),
      ].join(''),
      actions: `<button class="btn btn--primary btn--lg" id="add-person-to-list">
        ${icon('plus')} Add to a list
      </button>`,
      overview: person.biography || 'TMDB has no biography for this person yet.',
      note: inLists.length
        ? `In ${inLists.map(list => `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}`
        : '',
      editable: false,
    })}

    <div class="section" data-reveal>
      ${extLinks([
        { kind: 'imdb', label: 'IMDb', href: person.external_ids?.imdb_id ? `https://www.imdb.com/name/${person.external_ids.imdb_id}/` : '' },
        { kind: 'tmdb', label: 'TMDB', href: tmdbUrl('person', id) },
      ])}
    </div>

    ${knownForRail(credits)}

    <section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">Filmography<span class="section__count" id="credit-count">${credits.length}</span></h2>
        <div class="btn-row">
          <div class="tabs" id="credit-filter" style="margin:0">
            <button class="tab is-active" data-filter="all">All</button>
            <button class="tab" data-filter="movie">Movies</button>
            <button class="tab" data-filter="tv">TV</button>
            <button class="tab" data-filter="acting">Acting</button>
            <button class="tab" data-filter="crew">Crew</button>
          </div>
          <select class="select" id="credit-sort" style="width:auto">
            ${SORTS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid" id="credit-grid"></div>
    </section>
  </div>`;
}

function knownForRail(items) {
  const top = [...items]
    .filter(item => item.poster_path)
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 14);

  if (top.length === 0) return '';

  return section({
    title: 'Known for',
    body: rail(top.map(item => card({
      href: item.mediaType === 'movie' ? `#/movie/${item.id}` : `#/show/${item.id}`,
      image: tmdb.IMG.posterCard(item.poster_path),
      title: item.title,
      sub: [getYear(item.releaseDate), item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : '']
        .filter(Boolean).join(' · '),
      blurb: item.roles,
      hover: true,
    })).join('')),
  });
}

export async function init(params) {
  const id = Number(params.id);
  const person = await store.getCached(id, 'person');

  if (person?.profile_path) {
    applyArtAccent(tmdb.IMG.profile(person.profile_path, 'w185'));
  }

  initHero({ kind: 'person', tmdbId: id, mediaKey: id, storeType: 'person', title: person?.name || '' });

  paintCredits();

  document.getElementById('credit-sort')?.addEventListener('change', event => {
    sortMode = event.target.value;
    paintCredits();
  });

  document.getElementById('credit-filter')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-filter]');
    if (!tab) return;

    filterMode = tab.dataset.filter;
    document.querySelectorAll('#credit-filter .tab').forEach(item =>
      item.classList.toggle('is-active', item === tab));

    paintCredits();
  });

  document.getElementById('add-person-to-list')?.addEventListener('click', () =>
    openListPicker({ tmdbId: id, mediaType: 'person', title: person?.name || '' }));
}

function paintCredits() {
  const grid = document.getElementById('credit-grid');
  if (!grid) return;

  const filtered = credits.filter(item => {
    if (filterMode === 'movie') return item.mediaType === 'movie';
    if (filterMode === 'tv') return item.mediaType === 'tv';
    if (filterMode === 'acting') return item.characters.length > 0;
    if (filterMode === 'crew') return item.jobs.length > 0;
    return true;
  });

  const sorted = sortCredits(filtered, sortMode);
  const count = document.getElementById('credit-count');
  if (count) count.textContent = String(sorted.length);

  grid.innerHTML = sorted.length === 0
    ? emptyState({ title: 'Nothing here', text: 'No credits match this filter.', iconName: 'film' })
    : sorted.map(item => card({
      href: item.mediaType === 'movie' ? `#/movie/${item.id}` : `#/show/${item.id}`,
      image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
      title: item.title,
      sub: [
        getYear(item.releaseDate),
        `<span class="badge badge--${item.mediaType}">${item.mediaType}</span>`,
      ].filter(Boolean).join(' '),
      blurb: item.roles,
      rating: item.vote_average ? item.vote_average.toFixed(1) : null,
      hover: true,
    })).join('');

  enhance(grid);
}

function mergeCredits(combined = {}) {
  const merged = new Map();

  for (const item of [...(combined.cast || []), ...(combined.crew || [])]) {
    if (!item || (item.media_type !== 'movie' && item.media_type !== 'tv')) continue;

    const key = `${item.media_type}_${item.id}`;
    const existing = merged.get(key) || {
      id: item.id,
      mediaType: item.media_type,
      title: item.title || item.name || 'Untitled',
      poster_path: item.poster_path || '',
      backdrop_path: item.backdrop_path || '',
      releaseDate: item.release_date || item.first_air_date || '',
      vote_average: item.vote_average || 0,
      vote_count: item.vote_count || 0,
      popularity: item.popularity || 0,
      characters: [],
      jobs: [],
    };

    if (item.character && !existing.characters.includes(item.character)) existing.characters.push(item.character);
    if (item.job && !existing.jobs.includes(item.job)) existing.jobs.push(item.job);

    existing.poster_path ||= item.poster_path || '';
    existing.backdrop_path ||= item.backdrop_path || '';
    existing.releaseDate ||= item.release_date || item.first_air_date || '';
    existing.vote_average = Math.max(existing.vote_average, item.vote_average || 0);
    existing.vote_count = Math.max(existing.vote_count, item.vote_count || 0);
    existing.popularity = Math.max(existing.popularity, item.popularity || 0);

    merged.set(key, existing);
  }

  return [...merged.values()].map(item => ({
    ...item,
    roles: [
      item.characters.length ? `as ${item.characters.join(', ')}` : '',
      item.jobs.length ? item.jobs.join(', ') : '',
    ].filter(Boolean).join(' · '),
  }));
}

function sortCredits(items, mode) {
  const byDate = (a, b) => dateValue(b.releaseDate) - dateValue(a.releaseDate);
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  const sorted = [...items];

  if (mode === 'oldest') sorted.sort((a, b) => dateValue(a.releaseDate) - dateValue(b.releaseDate) || byTitle(a, b));
  else if (mode === 'popularity') sorted.sort((a, b) => (b.popularity || 0) - (a.popularity || 0) || byDate(a, b));
  else if (mode === 'rating') sorted.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0) || byDate(a, b));
  else if (mode === 'votes') sorted.sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0) || byDate(a, b));
  else sorted.sort((a, b) => byDate(a, b) || byTitle(a, b));

  return sorted;
}

function dateValue(value) {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
