import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { formatDate, escapeHtml, getYear, plural } from '../core/utils.js';
import { tmdbUrl } from '../core/links.js';
import { card, rail, section, emptyState } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { applyArtAccent } from '../core/palette.js';
import { enhance } from '../ui/motion.js';
import { openListPicker, openMediaMenu } from '../ui/actions/media.js';
import { moreButton } from '../ui/layout/detail.js';

const SORTS = [
  { value: 'latest', label: 'Newest First' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'popularity', label: 'Most Popular' },
  { value: 'rating', label: 'Highest Rated' },
  { value: 'votes', label: 'Most Voted' },
];

let credits = [];
let watchedKeys = new Set();
let sortMode = 'latest';
let typeFilter = 'all';
let roleFilter = 'all';

const titleKey = item => `${item.mediaType}_${item.id}`;
const titleHref = item => (item.mediaType === 'movie' ? `#/movie/${item.id}` : `#/show/${item.id}`);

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
  typeFilter = 'all';
  roleFilter = 'all';
  credits = mergeCredits(person.combined_credits);

  const [history, ratings] = await Promise.all([store.getHistory(), store.getRatings()]);
  watchedKeys = new Set(history.map(entry => (entry.mediaType === 'episode'
    ? `tv_${entry.showTmdbId}`
    : `movie_${entry.tmdbId}`)));

  const watched = credits.filter(item => watchedKeys.has(titleKey(item)));
  const favourite = credits
    .map(item => ({ item, rating: ratings[titleKey(item)]?.rating }))
    .filter(entry => entry.rating)
    .sort((a, b) => b.rating - a.rating)[0];

  const roles = [...new Set(credits.flatMap(item => item.departments))].sort();
  const hasActing = credits.some(item => item.characters.length);

  const profile = person.profile_path ? tmdb.IMG.profileDetail(person.profile_path) : '';
  const life = [
    person.birthday ? `Born ${formatDate(person.birthday)}` : '',
    person.deathday ? `Died ${formatDate(person.deathday)}` : '',
    person.place_of_birth ? escapeHtml(person.place_of_birth) : '',
  ].filter(Boolean).join(' · ');

  const yours = [
    watched.length ? `You’ve watched ${plural(watched.length, 'of their titles', 'of their titles')}` : '',
    favourite
      ? `your top rating: <a href="${titleHref(favourite.item)}">${escapeHtml(favourite.item.title)}</a> (${favourite.rating} / 10)`
      : '',
  ].filter(Boolean).join(' · ');

  const biography = person.biography || '';
  const roleOptions = [
    ['all', 'All Roles'],
    ...(hasActing ? [['Acting', 'Acting']] : []),
    ...roles.filter(role => role !== 'Acting').map(role => [role, role]),
  ];

  return `<div class="page">
    <header class="person-head">
      <div class="person-head__photo">
        ${profile
          ? `<img src="${profile}" alt="${escapeHtml(person.name || '')}">`
          : `<div class="noart">${escapeHtml((person.name || '?').slice(0, 1))}</div>`}
      </div>
      <div class="person-head__body">
        <h1 class="compact-head__title">${escapeHtml(person.name || 'Unknown')}</h1>
        <div class="compact-head__meta">${[
          escapeHtml(person.known_for_department || ''),
          plural(credits.length, 'title'),
        ].filter(Boolean).join(' · ')}</div>
        ${life ? `<div class="compact-head__meta">${life}</div>` : ''}
        ${yours ? `<p class="person-head__yours">${yours}</p>` : ''}
        ${biography
          ? `<p class="person-head__bio is-clamped" id="person-bio">${escapeHtml(biography)}</p>
             ${biography.length > 280
               ? '<button type="button" class="link-btn" id="bio-toggle" aria-expanded="false" aria-controls="person-bio">Read more</button>'
               : ''}`
          : ''}
        <div class="compact-head__actions">
          <button type="button" class="btn" id="add-person-to-list">${icon('plus')} Add to List</button>
          ${moreButton()}
        </div>
      </div>
    </header>

    ${knownForRail(credits)}

    <section class="section" data-reveal>
      <div class="section__head">
        <h2 class="section__title">Filmography<span class="section__count" id="credit-count">${credits.length}</span></h2>
      </div>
      <div class="filmography-bar">
        <div class="tabs" id="credit-filter" role="group" aria-label="Type">
          <button type="button" class="tab is-active" data-filter="all" aria-pressed="true">All</button>
          <button type="button" class="tab" data-filter="movie" aria-pressed="false">Movies</button>
          <button type="button" class="tab" data-filter="tv" aria-pressed="false">TV</button>
        </div>
        <div class="filmography-bar__selects">
          <select class="select" id="credit-role" aria-label="Role">
            ${roleOptions.map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join('')}
          </select>
          <select class="select" id="credit-sort" aria-label="Sort by">
            ${SORTS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid" id="credit-grid"></div>
    </section>
  </div>`;
}

function creditCard(item, sub) {
  return card({
    href: titleHref(item),
    image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
    title: item.title,
    sub,
    badge: watchedKeys.has(titleKey(item)) ? `${icon('check')} Watched` : '',
  });
}

function knownForRail(items) {
  const top = [...items]
    .filter(item => item.poster_path)
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
    .slice(0, 14);

  if (top.length === 0) return '';

  return section({
    title: 'Known For',
    body: rail(top.map(item => creditCard(item, item.releaseDate ? getYear(item.releaseDate) : '')).join('')),
  });
}

export async function init(params) {
  const id = Number(params.id);
  const person = await store.getCached(id, 'person');
  if (!person) return;

  if (person.profile_path) applyArtAccent(tmdb.IMG.profile(person.profile_path, 'w185'));

  paintCredits();

  document.getElementById('bio-toggle')?.addEventListener('click', event => {
    const button = event.currentTarget;
    const open = button.getAttribute('aria-expanded') !== 'true';
    document.getElementById('person-bio').classList.toggle('is-clamped', !open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Show less' : 'Read more';
  });

  document.getElementById('credit-role')?.addEventListener('change', event => {
    roleFilter = event.target.value;
    paintCredits();
  });

  document.getElementById('credit-sort')?.addEventListener('change', event => {
    sortMode = event.target.value;
    paintCredits();
  });

  document.getElementById('credit-filter')?.addEventListener('click', event => {
    const tab = event.target.closest('[data-filter]');
    if (!tab) return;

    typeFilter = tab.dataset.filter;
    document.querySelectorAll('#credit-filter .tab').forEach(item => {
      item.classList.toggle('is-active', item === tab);
      item.setAttribute('aria-pressed', String(item === tab));
    });

    paintCredits();
  });

  const item = { tmdbId: id, mediaType: 'person', title: person.name || '' };

  document.getElementById('add-person-to-list')?.addEventListener('click', () => openListPicker(item));
  document.getElementById('more-btn')?.addEventListener('click', event => openMediaMenu(event.currentTarget, {
    log: false,
    rate: false,
    watchlist: false,
    links: [
      {
        label: 'IMDb',
        href: person.external_ids?.imdb_id ? `https://www.imdb.com/name/${person.external_ids.imdb_id}/` : '',
      },
      { label: 'TMDB', href: tmdbUrl('person', id) },
    ],
  }));
}

function paintCredits() {
  const grid = document.getElementById('credit-grid');
  if (!grid) return;

  const filtered = credits.filter(item => {
    if (typeFilter !== 'all' && item.mediaType !== typeFilter) return false;
    if (roleFilter === 'all') return true;
    if (roleFilter === 'Acting') return item.characters.length > 0;
    return item.departments.includes(roleFilter);
  });

  const sorted = sortCredits(filtered, sortMode);
  const count = document.getElementById('credit-count');
  if (count) count.textContent = String(sorted.length);

  grid.innerHTML = sorted.length === 0
    ? emptyState({ title: 'Nothing here', text: 'No credits match this filter.', iconName: 'film' })
    : sorted.map(item => creditCard(item, [
      item.releaseDate ? getYear(item.releaseDate) : '',
      escapeHtml(item.roles),
    ].filter(Boolean).join(' · '))).join('');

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
      poster_path: '',
      releaseDate: '',
      vote_average: 0,
      vote_count: 0,
      popularity: 0,
      characters: [],
      jobs: [],
      departments: [],
    };

    if (item.character && !existing.characters.includes(item.character)) existing.characters.push(item.character);
    if (item.job && !existing.jobs.includes(item.job)) existing.jobs.push(item.job);
    if (item.department && !existing.departments.includes(item.department)) existing.departments.push(item.department);

    existing.poster_path ||= item.poster_path || '';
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
