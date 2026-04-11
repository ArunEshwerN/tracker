import * as store from '../store.js';
import * as api from '../api.js';
import { formatDate, escapeHtml } from '../utils.js';
import { showModal, hideModal } from '../components/modal.js';
import { showToast } from '../components/toast.js';

const SORT_OPTIONS = [
  { value: 'latest', label: 'Latest Released' },
  { value: 'popularity', label: 'Highest Popularity' },
  { value: 'votes', label: 'Most Votes' },
];

const FALLBACK_PROFILE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 450'%3E%3Crect fill='%23ede9e3' width='300' height='450'/%3E%3Ctext x='150' y='232' text-anchor='middle' fill='%237a7a90' font-size='48'%3E?%3C/text%3E%3C/svg%3E";

let currentPersonId = null;
let currentSortMode = 'latest';
let currentCredits = [];

export async function render(params) {
  const id = Number(params.id);
  let person = await store.getCached(id, 'person');
  if (!person || !person.combined_credits) {
    try {
      person = await api.getPerson(id);
      await store.setCache(id, 'person', person);
    } catch {
      if (!person) return `<div class="page"><div class="empty-state"><div class="empty-state__title">Person not found</div></div></div>`;
    }
  }

  currentPersonId = id;
  currentSortMode = 'latest';
  currentCredits = mergePersonCredits(person.combined_credits);

  const profile = person.profile_path ? api.IMG.profile(person.profile_path, 'h632') : FALLBACK_PROFILE;
  const lists = await store.getLists();
  const inLists = lists.filter(list => list.items.some(item => item.tmdbId == id && item.mediaType === 'person'));
  const actingCount = currentCredits.filter(item => item.characters.length > 0).length;
  const crewCount = currentCredits.filter(item => item.jobs.length > 0).length;
  const lifeFacts = buildLifeFacts(person);
  const popularity = Number.isFinite(person.popularity) ? person.popularity.toFixed(1) : '—';

  return `<div class="page">
    <div class="detail-header detail-header--person">
      <div class="detail-poster detail-poster--person">
        <img src="${profile}" alt="${escapeHtml(person.name || 'Unknown person')}">
      </div>
      <div class="detail-info">
        <h1 class="detail-title">${escapeHtml(person.name || 'Unknown')}</h1>
        <div class="detail-meta">
          ${person.known_for_department ? `<span>${escapeHtml(person.known_for_department)}</span>` : ''}
          ${lifeFacts ? `<span>${lifeFacts}</span>` : ''}
          <span>Popularity: ${escapeHtml(popularity)}</span>
          <span>${currentCredits.length} Titles</span>
        </div>
        <div class="detail-actions">
          <button class="btn btn--primary" id="add-person-to-list">+ List</button>
        </div>
        ${inLists.length > 0 ? `<div style="font-size:12px;color:var(--text-muted);margin-bottom:12px">In: ${inLists.map(list => `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}</div>` : ''}
        <div class="person-stats">
          <div class="stat-card"><div class="stat-card__label">Titles</div><div class="stat-card__value">${currentCredits.length}</div></div>
          <div class="stat-card"><div class="stat-card__label">Acting</div><div class="stat-card__value">${actingCount}</div></div>
          <div class="stat-card"><div class="stat-card__label">Crew</div><div class="stat-card__value">${crewCount}</div></div>
        </div>
        <div class="detail-overview">${escapeHtml(person.biography || 'No biography available.')}</div>
      </div>
    </div>

    <div class="detail-section">
      <div class="person-work-toolbar">
        <div class="detail-section__title person-work-toolbar__title">Work</div>
        <select class="form-select person-work-toolbar__select" id="person-work-sort">
          ${SORT_OPTIONS.map(option => `<option value="${option.value}">${option.label}</option>`).join('')}
        </select>
      </div>
      <div id="person-work-list">${renderCredits(currentCredits, currentSortMode)}</div>
    </div>
  </div>`;
}

export async function init(params) {
  const id = Number(params.id);
  const person = await store.getCached(id, 'person');

  const sortInput = document.getElementById('person-work-sort');
  if (sortInput) {
    sortInput.value = currentSortMode;
    sortInput.addEventListener('change', () => {
      currentSortMode = sortInput.value;
      renderCreditsIntoPage();
    });
  }

  document.getElementById('add-person-to-list')?.addEventListener('click', async () => {
    const lists = await store.getLists();
    showModal(
      'Add to List',
      lists.map(list => `<div class="media-row" style="cursor:pointer" data-la="${list.id}"><div class="media-row__info"><div class="media-row__title">${escapeHtml(list.name)}</div></div></div>`).join('')
    );
    document.querySelectorAll('[data-la]').forEach(el => {
      el.addEventListener('click', async () => {
        await store.addToList(el.dataset.la, { tmdbId: id, mediaType: 'person', title: person?.name || '' });
        hideModal();
        showToast('Added!', 'success');
      });
    });
  });
}

function buildLifeFacts(person) {
  const parts = [];
  if (person?.birthday) {
    parts.push(`Born ${formatDate(person.birthday)}`);
  }
  if (person?.deathday) {
    parts.push(`Died ${formatDate(person.deathday)}`);
  }
  if (person?.place_of_birth) {
    parts.push(person.place_of_birth);
  }
  return escapeHtml(parts.join(' · '));
}

function mergePersonCredits(credits = {}) {
  const merged = new Map();

  for (const item of [...(credits.cast || []), ...(credits.crew || [])]) {
    if (!item || (item.media_type !== 'movie' && item.media_type !== 'tv')) continue;

    const key = `${item.media_type}_${item.id}`;
    const existing = merged.get(key) || {
      id: item.id,
      mediaType: item.media_type,
      title: item.title || item.name || 'Untitled',
      poster_path: item.poster_path || '',
      releaseDate: item.release_date || item.first_air_date || '',
      vote_average: item.vote_average || 0,
      vote_count: item.vote_count || 0,
      popularity: item.popularity || 0,
      characters: [],
      jobs: [],
    };

    if (item.character && !existing.characters.includes(item.character)) existing.characters.push(item.character);
    if (item.job && !existing.jobs.includes(item.job)) existing.jobs.push(item.job);

    existing.poster_path = existing.poster_path || item.poster_path || '';
    existing.releaseDate = existing.releaseDate || item.release_date || item.first_air_date || '';
    existing.vote_average = Math.max(existing.vote_average || 0, item.vote_average || 0);
    existing.vote_count = Math.max(existing.vote_count || 0, item.vote_count || 0);
    existing.popularity = Math.max(existing.popularity || 0, item.popularity || 0);
    merged.set(key, existing);
  }

  return [...merged.values()];
}

function renderCredits(items, sortMode) {
  const sorted = sortCredits(items, sortMode);
  if (sorted.length === 0) {
    return '<div class="empty-state"><div class="empty-state__title">No work found</div><div class="empty-state__text">TMDB has no movie or TV credits for this person yet.</div></div>';
  }

  return sorted.map(item => {
    const route = item.mediaType === 'movie' ? `/movie/${item.id}` : `/show/${item.id}`;
    const title = escapeHtml(item.title);
    const poster = item.poster_path ? api.IMG.poster(item.poster_path, 'w92') : '';
    const year = item.releaseDate ? item.releaseDate.slice(0, 4) : '';
    const roleBits = [];
    if (item.characters.length > 0) roleBits.push(`Cast: ${escapeHtml(item.characters.join(', '))}`);
    if (item.jobs.length > 0) roleBits.push(`Crew: ${escapeHtml(item.jobs.join(', '))}`);
    const metrics = [
      year,
      `<span class="badge badge--${item.mediaType}">${item.mediaType}</span>`,
      Number.isFinite(item.vote_average) && item.vote_average > 0 ? `TMDB ${item.vote_average.toFixed(1)}` : '',
      Number.isFinite(item.vote_count) && item.vote_count > 0 ? `${item.vote_count.toLocaleString()} votes` : '',
      Number.isFinite(item.popularity) && item.popularity > 0 ? `Popularity ${item.popularity.toFixed(1)}` : '',
    ].filter(Boolean).join(' · ');

    return `<div class="media-row person-work-item">
      <a href="#${route}" class="media-row__poster">
        ${poster ? `<img src="${poster}" alt="${title}" loading="lazy">` : '<div class="no-poster">?</div>'}
      </a>
      <div class="media-row__info">
        <div class="media-row__title"><a href="#${route}">${title}</a></div>
        <div class="media-row__meta">${metrics}</div>
        ${roleBits.length > 0 ? `<div class="media-row__meta person-work-item__roles">${roleBits.join(' · ')}</div>` : ''}
      </div>
    </div>`;
  }).join('');
}

function sortCredits(items, sortMode) {
  const sorted = [...items];
  if (sortMode === 'popularity') {
    sorted.sort((a, b) => (b.popularity || 0) - (a.popularity || 0) || compareLatest(a, b) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
    return sorted;
  }
  if (sortMode === 'votes') {
    sorted.sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0) || (b.vote_average || 0) - (a.vote_average || 0) || compareLatest(a, b) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
    return sorted;
  }
  sorted.sort((a, b) => compareLatest(a, b) || (b.popularity || 0) - (a.popularity || 0) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
  return sorted;
}

function compareLatest(a, b) {
  return getDateValue(b.releaseDate) - getDateValue(a.releaseDate);
}

function getDateValue(dateStr) {
  if (!dateStr) return 0;
  const value = Date.parse(dateStr);
  return Number.isFinite(value) ? value : 0;
}

function renderCreditsIntoPage() {
  const container = document.getElementById('person-work-list');
  if (!container || currentPersonId === null) return;
  container.innerHTML = renderCredits(currentCredits, currentSortMode);
}
