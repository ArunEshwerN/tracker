/* The application shell: top bar, navigation, command palette, quit. */

import { getCurrentPath, navigate } from '../core/router.js';
import { getTheme, toggleTheme } from '../core/theme.js';
import { searchMulti, IMG } from '../services/tmdb.js';
import { debounce, escapeHtml } from '../core/utils.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import { confirmModal } from './modal.js';

const NAV = [
  { path: '/', label: 'Home', icon: 'home' },
  { path: '/discover', label: 'Discover', icon: 'compass' },
  { path: '/history', label: 'History', icon: 'history' },
  { path: '/lists', label: 'Lists', icon: 'lists' },
  { path: '/progress', label: 'Progress', icon: 'tv' },
  { path: '/stats', label: 'Stats', icon: 'chart' },
  { path: '/monthly-review', label: 'Wrapped', icon: 'sparkle', alsoActive: ['/yearly-review'] },
];

const ACTIONS = [
  { id: 'go-home', label: 'Go to Home', icon: 'home', hint: 'Page', run: () => navigate('/') },
  { id: 'go-discover', label: 'Discover new titles', icon: 'compass', hint: 'Page', run: () => navigate('/discover') },
  { id: 'go-history', label: 'Open watch history', icon: 'history', hint: 'Page', run: () => navigate('/history') },
  { id: 'go-lists', label: 'Open lists', icon: 'lists', hint: 'Page', run: () => navigate('/lists') },
  { id: 'go-progress', label: 'Open TV progress', icon: 'tv', hint: 'Page', run: () => navigate('/progress') },
  { id: 'go-stats', label: 'Open stats', icon: 'chart', hint: 'Page', run: () => navigate('/stats') },
  { id: 'go-monthly', label: 'Monthly wrapped', icon: 'calendar', hint: 'Page', run: () => navigate('/monthly-review') },
  { id: 'go-yearly', label: 'Yearly wrapped', icon: 'trophy', hint: 'Page', run: () => navigate('/yearly-review') },
  { id: 'go-settings', label: 'Open settings', icon: 'settings', hint: 'Page', run: () => navigate('/settings') },
  { id: 'theme', label: 'Toggle light / dark theme', icon: 'sun', hint: 'Appearance', run: () => toggleTheme() },
  { id: 'sync', label: 'Sync everything now', icon: 'refresh', hint: 'Sync', run: () => window.dispatchEvent(new CustomEvent('whu:sync-now')) },
  { id: 'quit', label: 'Quit Watch History Ultimatum', icon: 'power', hint: 'App', run: () => quitApp() },
];

function isActive(current, item) {
  const paths = [item.path, ...(item.alsoActive || [])];

  return paths.some(path =>
    path === '/' ? current === '/' : current === path || current.startsWith(`${path}/`)
  );
}

export function renderShell() {
  const current = getCurrentPath();

  return `<header class="topbar" id="topbar">
    <a href="#/" class="brand" aria-label="Watch History Ultimatum — home">
      <img src="/icon.svg" class="brand__mark" alt="" aria-hidden="true">
      <span class="brand__copy">
        <b>WHU</b>
        <span>Watch History</span>
      </span>
    </a>

    <nav class="nav" id="nav" aria-label="Main">
      <span class="nav__pill" id="nav-pill" aria-hidden="true"></span>
      ${NAV.map(item => `
        <a href="#${item.path}"
           class="nav__link ${isActive(current, item) ? 'is-active' : ''}"
           data-nav="${item.path}">${icon(item.icon)}<span>${item.label}</span></a>`).join('')}
    </nav>

    <div class="topbar__actions">
      <div class="status-pill" id="status-pill" title="Everything is stored on this computer">
        <span class="status-pill__dot"></span><span id="status-label">LOCAL</span>
      </div>

      <button type="button" class="search-trigger" id="open-cmdk" aria-label="Search (Ctrl K)">
        ${icon('search')}
        <span>Search anything…</span>
        <kbd class="kbd">Ctrl K</kbd>
      </button>

      <button type="button" class="icon-btn" id="theme-toggle" aria-label="Switch theme">
        <span class="theme-toggle__icon">
          <span class="theme-toggle__sun">${icon('sun')}</span>
          <span class="theme-toggle__moon">${icon('moon')}</span>
        </span>
      </button>

      <a href="#/settings" class="icon-btn" aria-label="Settings" title="Settings">${icon('settings')}</a>

      <button type="button" class="icon-btn icon-btn--danger" id="quit-app"
              aria-label="Quit WHU" title="Quit WHU">${icon('power')}</button>
    </div>
  </header>`;
}

/** Slides the highlight pill under whichever nav item is active. */
function positionPill() {
  const nav = document.getElementById('nav');
  const pill = document.getElementById('nav-pill');
  const active = nav?.querySelector('.nav__link.is-active');

  if (!nav || !pill) return;

  if (!active) { pill.classList.remove('is-ready'); return; }

  pill.style.width = `${active.offsetWidth}px`;
  pill.style.transform = `translateX(${active.offsetLeft - 3}px)`;
  pill.classList.add('is-ready');
}

export function initShell() {
  positionPill();
  requestAnimationFrame(positionPill);
  window.addEventListener('resize', positionPill);

  const topbar = document.getElementById('topbar');
  const onScroll = () => topbar?.classList.toggle('is-stuck', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    toggleTheme();
    showToast(`${getTheme() === 'dark' ? 'Dark' : 'Light'} theme`, 'info', 1400);
  });

  document.getElementById('open-cmdk')?.addEventListener('click', () => openPalette());
  document.getElementById('quit-app')?.addEventListener('click', () => quitApp());
}

/* ==================== QUIT ==================== */

export async function quitApp() {
  const confirmed = await confirmModal({
    title: 'Quit Watch History Ultimatum?',
    message: 'This stops the local server. Your data is already saved to <code>data/tracker-data.json</code>. ' +
      'Start it again any time from the desktop shortcut.',
    confirmLabel: 'Quit now',
    cancelLabel: 'Keep watching',
    danger: true,
  });

  if (!confirmed) return;

  try {
    await fetch('/api/shutdown', {
      method: 'POST',
      headers: { 'X-WHU-Command': 'stop' },
    });
  } catch {
    // The server closing the socket mid-response is the expected case.
  }

  const farewell = document.createElement('div');
  farewell.className = 'farewell';
  farewell.innerHTML = `
    <div class="farewell__inner">
      <img src="/icon.svg" class="farewell__mark" alt="">
      <div class="farewell__title">That's a wrap.</div>
      <div class="farewell__text">
        WHU has stopped. Everything you logged is saved on this machine.
        You can close this tab now.
      </div>
    </div>`;

  document.body.appendChild(farewell);
}

/* ==================== COMMAND PALETTE ==================== */

let paletteOpen = false;
let cursor = 0;
let entries = [];

function paletteMarkup() {
  return `<div class="cmdk" id="cmdk" role="dialog" aria-modal="true" aria-label="Command palette">
    <div class="cmdk__panel">
      <div class="cmdk__field">
        ${icon('search')}
        <input class="cmdk__input" id="cmdk-input" placeholder="Search films, shows, people — or type a command…"
               autocomplete="off" spellcheck="false">
        <span class="cmdk__spinner"></span>
      </div>
      <div class="cmdk__list" id="cmdk-list"></div>
      <div class="cmdk__foot">
        <span><kbd class="kbd">↑↓</kbd> navigate</span>
        <span><kbd class="kbd">↵</kbd> open</span>
        <span><kbd class="kbd">esc</kbd> close</span>
        <span style="margin-left:auto">${icon('command', 'style="width:13px;height:13px"')} WHU</span>
      </div>
    </div>
  </div>`;
}

function renderEntries(groups) {
  const list = document.getElementById('cmdk-list');
  if (!list) return;

  entries = groups.flatMap(group => group.items);
  cursor = 0;

  if (entries.length === 0) {
    list.innerHTML = '<div class="cmdk__empty">Nothing matched. Try another title.</div>';
    return;
  }

  list.innerHTML = groups
    .filter(group => group.items.length > 0)
    .map(group => `
      <div class="cmdk__group">${group.title}</div>
      ${group.items.map(item => {
        const index = entries.indexOf(item);
        return `<button type="button" class="cmdk__item ${index === 0 ? 'is-cursor' : ''}" data-index="${index}">
          ${item.image
            ? `<img class="cmdk__thumb ${item.round ? 'cmdk__thumb--round' : ''}" src="${item.image}" alt="" loading="lazy">`
            : `<span class="cmdk__icon">${icon(item.icon || 'film')}</span>`}
          <span class="cmdk__body">
            <span class="cmdk__title">${escapeHtml(item.label)}</span>
            ${item.meta ? `<span class="cmdk__meta">${item.meta}</span>` : ''}
          </span>
          ${item.hint ? `<span class="cmdk__hint">${escapeHtml(item.hint)}</span>` : ''}
        </button>`;
      }).join('')}`).join('');

  list.querySelectorAll('.cmdk__item').forEach(button => {
    button.addEventListener('click', () => runEntry(Number(button.dataset.index)));
    button.addEventListener('mousemove', () => moveCursor(Number(button.dataset.index)));
  });
}

function moveCursor(next) {
  if (entries.length === 0) return;

  cursor = (next + entries.length) % entries.length;
  const list = document.getElementById('cmdk-list');

  list?.querySelectorAll('.cmdk__item').forEach(button => {
    const on = Number(button.dataset.index) === cursor;
    button.classList.toggle('is-cursor', on);
    if (on) button.scrollIntoView({ block: 'nearest' });
  });
}

function runEntry(index) {
  const entry = entries[index];
  if (!entry) return;

  closePalette();
  entry.run();
}

function defaultGroups() {
  return [{
    title: 'Jump to',
    items: ACTIONS.map(action => ({
      label: action.label,
      icon: action.icon,
      hint: action.hint,
      run: action.run,
    })),
  }];
}

const runSearch = debounce(async query => {
  const palette = document.getElementById('cmdk');
  if (!palette) return;

  const matchedActions = ACTIONS
    .filter(action => action.label.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 4)
    .map(action => ({ label: action.label, icon: action.icon, hint: action.hint, run: action.run }));

  palette.classList.add('is-busy');

  let results = [];
  try {
    results = await searchMulti(query);
  } catch {
    results = [];
  }

  palette.classList.remove('is-busy');

  // The input may have moved on while TMDB was answering.
  if (document.getElementById('cmdk-input')?.value.trim() !== query) return;

  const titles = results.slice(0, 9).map(item => {
    const isPerson = item.media_type === 'person';
    const isMovie = item.media_type === 'movie';
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    const route = isPerson ? `/person/${item.id}` : isMovie ? `/movie/${item.id}` : `/show/${item.id}`;

    const meta = isPerson
      ? `<span class="badge badge--person">person</span>${item.known_for_department ? escapeHtml(item.known_for_department) : ''}`
      : `<span class="badge badge--${item.media_type}">${item.media_type}</span>${year || ''}` +
        `${item.vote_average ? ` · ★ ${item.vote_average.toFixed(1)}` : ''}`;

    return {
      label: item.title || item.name || 'Untitled',
      meta,
      round: isPerson,
      image: isPerson
        ? (item.profile_path ? IMG.profile(item.profile_path, 'w185') : null)
        : (item.poster_path ? IMG.posterThumb(item.poster_path) : null),
      icon: isPerson ? 'users' : isMovie ? 'film' : 'tv',
      run: () => navigate(route),
    };
  });

  renderEntries([
    { title: 'Titles & people', items: titles },
    { title: 'Commands', items: matchedActions },
  ]);
}, 260);

export function openPalette(seed = '') {
  if (paletteOpen) return;
  paletteOpen = true;

  document.body.insertAdjacentHTML('beforeend', paletteMarkup());
  document.body.style.overflow = 'hidden';

  const palette = document.getElementById('cmdk');
  const input = document.getElementById('cmdk-input');

  renderEntries(defaultGroups());

  input.value = seed;
  input.focus();
  if (seed) runSearch(seed);

  input.addEventListener('input', () => {
    const query = input.value.trim();
    if (query.length < 2) { renderEntries(defaultGroups()); return; }
    runSearch(query);
  });

  palette.addEventListener('mousedown', event => {
    if (event.target === palette) closePalette();
  });

  palette.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveCursor(cursor + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveCursor(cursor - 1); }
    else if (event.key === 'Enter') { event.preventDefault(); runEntry(cursor); }
    else if (event.key === 'Escape') { event.preventDefault(); closePalette(); }
  });
}

export function closePalette() {
  paletteOpen = false;
  document.getElementById('cmdk')?.remove();
  document.body.style.overflow = '';
}

/** Global shortcuts — bound once for the lifetime of the app. */
export function initShortcuts() {
  document.addEventListener('keydown', event => {
    const typing = /^(input|textarea|select)$/i.test(event.target?.tagName)
      || event.target?.isContentEditable;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      paletteOpen ? closePalette() : openPalette();
      return;
    }

    if (typing || event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === '/') { event.preventDefault(); openPalette(); return; }
    if (event.key.toLowerCase() === 't') { toggleTheme(); return; }

    const jump = { g: '/', d: '/discover', h: '/history', l: '/lists', p: '/progress', s: '/stats' };
    const target = jump[event.key.toLowerCase()];
    if (target) navigate(target);
  });
}
