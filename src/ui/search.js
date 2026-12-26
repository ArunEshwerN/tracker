/* Search: library results appear instantly, TMDB follows. Also the command palette. */

import { navigate } from '../core/router.js';
import { toggleTheme } from '../core/theme.js';
import { searchMulti, IMG } from '../services/tmdb.js';
import * as store from '../core/store.js';
import { debounce, escapeHtml, getYear } from '../core/utils.js';
import { icon } from './icons.js';

const RECENT_KEY = 'search.recent';

let commands = [];
let entries = [];
let cursor = 0;
let request = 0;
let lastFocus = null;

export function registerCommands(list) {
  commands = list;
}

export const isPaletteOpen = () => Boolean(document.getElementById('cmdk'));

const commandEntry = command => ({
  key: `cmd:${command.id}`,
  label: command.label,
  icon: command.icon,
  hint: command.hint,
  run: command.run,
});

/* ---------- library ---------- */

async function libraryIndex() {
  const [history, lists, ratings] = await Promise.all([
    store.getHistory(), store.getLists(), store.getRatings(),
  ]);
  const titles = new Map();

  const add = (type, id, title, posterPath, watched) => {
    if (!id || !title) return;
    const key = `${type}:${id}`;
    const entry = titles.get(key) || { type, id, title, posterPath: '', watched: false };
    entry.posterPath = entry.posterPath || posterPath || '';
    entry.watched = entry.watched || watched;
    entry.rating = ratings[`${type}_${id}`]?.rating || null;
    titles.set(key, entry);
  };

  for (const watch of history) {
    if (watch.mediaType === 'episode') add('tv', watch.showTmdbId, watch.showTitle, watch.posterPath, true);
    else add('movie', watch.tmdbId, watch.title, watch.posterPath, true);
  }

  for (const list of lists) {
    for (const item of list.items) {
      if (item.mediaType === 'movie' || item.mediaType === 'tv') {
        add(item.mediaType, item.tmdbId, item.title, item.posterPath, false);
      }
    }
  }

  return [...titles.values()];
}

const posterUrl = path => {
  if (!path) return null;
  return path.startsWith('/') && !path.startsWith('/api/') ? IMG.posterThumb(path) : path;
};

function localEntry(item) {
  return {
    key: `${item.type}:${item.id}`,
    label: item.title,
    meta: [
      item.type === 'tv' ? 'Series' : 'Movie',
      item.watched ? 'Watched' : 'In your lists',
      item.rating ? `★ ${item.rating}` : '',
    ].filter(Boolean).join(' · '),
    image: posterUrl(item.posterPath),
    icon: item.type === 'tv' ? 'tv' : 'film',
    remember: true,
    run: () => navigate(item.type === 'tv' ? `/show/${item.id}` : `/movie/${item.id}`),
  };
}

function remoteEntry(item) {
  const isPerson = item.media_type === 'person';
  const isMovie = item.media_type === 'movie';
  const route = isPerson ? `/person/${item.id}` : isMovie ? `/movie/${item.id}` : `/show/${item.id}`;
  const year = getYear(item.release_date || item.first_air_date);
  const path = isPerson ? item.profile_path : item.poster_path;

  return {
    key: `${item.media_type}:${item.id}`,
    label: item.title || item.name || 'Untitled',
    meta: (isPerson
      ? [item.known_for_department || 'Person']
      : [isMovie ? 'Movie' : 'Series', year === '—' ? '' : year,
        item.vote_average ? `★ ${item.vote_average.toFixed(1)}` : ''])
      .filter(Boolean).join(' · '),
    round: isPerson,
    image: path ? (isPerson ? IMG.profile(path, 'w185') : IMG.posterThumb(path)) : null,
    icon: isPerson ? 'users' : isMovie ? 'film' : 'tv',
    remember: true,
    run: () => navigate(route),
  };
}

/* ---------- rendering ---------- */

function render(groups, keepKey) {
  const list = document.getElementById('cmdk-list');
  if (!list) return;

  const filled = groups.filter(group => group.items.length);
  entries = filled.flatMap(group => group.items);

  if (!entries.length) {
    list.innerHTML = '<div class="cmdk__empty">Nothing matched. Try another title.</div>';
    return;
  }

  let index = 0;
  list.innerHTML = filled.map(group => `
    <div class="cmdk__group">${group.title}</div>
    ${group.items.map(item => {
      const at = index++;
      return `<button type="button" class="cmdk__item" role="option" id="cmdk-${at}" data-index="${at}">
        ${item.image
          ? `<img class="cmdk__thumb ${item.round ? 'cmdk__thumb--round' : ''}" src="${escapeHtml(item.image)}" alt="" loading="lazy">`
          : `<span class="cmdk__icon">${icon(item.icon || 'film')}</span>`}
        <span class="cmdk__body">
          <span class="cmdk__title">${escapeHtml(item.label)}</span>
          ${item.meta ? `<span class="cmdk__meta">${escapeHtml(item.meta)}</span>` : ''}
        </span>
        ${item.hint ? `<span class="cmdk__hint">${escapeHtml(item.hint)}</span>` : ''}
      </button>`;
    }).join('')}`).join('');

  const kept = keepKey ? entries.findIndex(item => item.key === keepKey) : -1;
  move(kept >= 0 ? kept : 0, false);
}

function move(next, scroll = true) {
  if (!entries.length) return;
  cursor = (next + entries.length) % entries.length;

  document.querySelectorAll('#cmdk-list .cmdk__item').forEach(button => {
    const on = Number(button.dataset.index) === cursor;
    button.classList.toggle('is-cursor', on);
    button.setAttribute('aria-selected', String(on));
    if (on && scroll) button.scrollIntoView({ block: 'nearest' });
  });

  document.getElementById('cmdk-input')?.setAttribute('aria-activedescendant', `cmdk-${cursor}`);
}

async function run(index) {
  const entry = entries[index];
  if (!entry) return;

  if (entry.query) {
    const input = document.getElementById('cmdk-input');
    input.value = entry.query;
    input.dispatchEvent(new Event('input'));
    input.focus();
    return;
  }

  const query = document.getElementById('cmdk-input')?.value.trim();
  closePalette();

  if (entry.remember && query) {
    const recent = await store.getSetting(RECENT_KEY, []);
    await store.setSetting(RECENT_KEY, [query, ...recent.filter(item => item !== query)].slice(0, 5));
  }

  entry.run();
}

async function showDefault() {
  const ticket = ++request;
  const recent = await store.getSetting(RECENT_KEY, []);
  if (ticket !== request) return;

  render([
    {
      title: 'Recently searched',
      items: recent.map(query => ({ key: `recent:${query}`, label: query, icon: 'clock', query })),
    },
    { title: 'Commands', items: commands.map(commandEntry) },
  ]);
}

function localGroups(query, index) {
  const needle = query.toLowerCase();
  return {
    library: index.filter(item => item.title.toLowerCase().includes(needle)).slice(0, 5).map(localEntry),
    matched: commands.filter(command => command.label.toLowerCase().includes(needle)).slice(0, 4).map(commandEntry),
  };
}

const currentKey = () => (cursor > 0 ? entries[cursor]?.key : null);

const searchRemote = debounce(async (query, ticket, local) => {
  const palette = document.getElementById('cmdk');
  if (!palette || ticket !== request) return;

  palette.classList.add('is-busy');
  let results = [];
  let failed = false;
  try {
    results = await searchMulti(query);
  } catch {
    failed = true;
  }

  // Stale answers must never overwrite a newer query.
  if (ticket !== request) return;
  palette.classList.remove('is-busy');

  const owned = new Set(local.library.map(item => item.key));
  const fresh = results.filter(item => !owned.has(`${item.media_type}:${item.id}`));

  render([
    { title: 'In your library', items: local.library },
    { title: 'Movies and TV', items: fresh.filter(item => item.media_type !== 'person').slice(0, 8).map(remoteEntry) },
    { title: 'People', items: fresh.filter(item => item.media_type === 'person').slice(0, 4).map(remoteEntry) },
    { title: 'Commands', items: local.matched },
    {
      title: 'Offline',
      items: failed ? [{ key: 'retry', label: 'TMDB is unreachable. Try again', icon: 'refresh', query }] : [],
    },
  ], currentKey());
}, 260);

export function openPalette(seed = '') {
  if (isPaletteOpen()) return;
  lastFocus = document.activeElement;

  document.body.insertAdjacentHTML('beforeend', `
    <div class="cmdk" id="cmdk" role="dialog" aria-modal="true" aria-label="Search">
      <div class="cmdk__panel">
        <div class="cmdk__field">
          ${icon('search')}
          <input class="cmdk__input" id="cmdk-input" role="combobox" aria-expanded="true"
                 aria-autocomplete="list" placeholder="Search movies, shows, people and your library..."
                 aria-label="Search" aria-controls="cmdk-list" autocomplete="off" spellcheck="false">
          <span class="cmdk__spinner"></span>
          <button type="button" class="icon-btn" data-cmdk-close aria-label="Close search">${icon('close')}</button>
        </div>
        <div class="cmdk__list" id="cmdk-list" role="listbox"></div>
      </div>
    </div>`);
  document.body.style.overflow = 'hidden';

  const palette = document.getElementById('cmdk');
  const input = document.getElementById('cmdk-input');
  const list = document.getElementById('cmdk-list');
  const index = libraryIndex();

  const update = async () => {
    const query = input.value.trim();
    palette.classList.remove('is-busy');

    if (query.length < 2) { showDefault(); return; }

    const ticket = ++request;
    const local = localGroups(query, await index);
    if (ticket !== request) return;

    render([
      { title: 'In your library', items: local.library },
      { title: 'Commands', items: local.matched },
    ]);
    if (!local.library.length && !local.matched.length) {
      list.innerHTML = '<div class="cmdk__empty">Searching…</div>';
    }
    searchRemote(query, ticket, local);
  };

  input.value = seed;
  input.focus();
  update();
  input.addEventListener('input', update);

  list.addEventListener('click', event => {
    const item = event.target.closest('[data-index]');
    if (item) run(Number(item.dataset.index));
  });
  list.addEventListener('pointermove', event => {
    const item = event.target.closest('[data-index]');
    if (item) move(Number(item.dataset.index), false);
  });

  palette.querySelector('[data-cmdk-close]').addEventListener('click', closePalette);
  palette.addEventListener('mousedown', event => {
    if (event.target === palette) closePalette();
  });

  palette.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); move(cursor + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); move(cursor - 1); }
    else if (event.key === 'Enter' && event.target === input) { event.preventDefault(); run(cursor); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePalette(); }
    else if (event.key === 'Tab') {
      const closeBtn = palette.querySelector('[data-cmdk-close]');
      event.preventDefault();
      if (document.activeElement === input && !event.shiftKey) closeBtn?.focus();
      else input.focus();
    }
  });
}

export function closePalette() {
  const palette = document.getElementById('cmdk');
  if (!palette) return;

  request++;
  palette.remove();
  document.body.style.overflow = '';
  if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
}
