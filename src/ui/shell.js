/* The application shell: top bar, tab bar, app menu, shortcuts, quit. */

import { getCurrentPath, navigate } from '../core/router.js';
import { getThemePreference, applyTheme, toggleTheme } from '../core/theme.js';
import { icon } from './icons.js';
import { showToast } from './toast.js';
import { showModal, confirmModal } from './modal.js';
import { openMenu } from './primitives/menu.js';
import { openPalette, closePalette, isPaletteOpen, registerCommands } from './search.js';
import { openQuickLog } from './actions/quick-log.js';
import { currentArea } from './layout/subnav.js';

const NAV = [
  { id: 'home', href: '/', label: 'Home', icon: 'home' },
  { id: 'discover', href: '/discover', label: 'Discover', icon: 'compass' },
  { id: 'library', href: '/watchlist', label: 'Library', icon: 'library' },
  { id: 'diary', href: '/history', label: 'Diary', icon: 'book' },
];

const page = (label, path, iconName) =>
  ({ id: path, label, icon: iconName, hint: 'Page', run: () => navigate(path) });

registerCommands([
  { id: 'log', label: 'Log a watch', icon: 'plus', hint: 'Action', run: () => openQuickLog() },
  page('Home', '/', 'home'),
  page('Discover', '/discover', 'compass'),
  page('Watchlist', '/watchlist', 'library'),
  page('Watching', '/progress', 'tv'),
  page('Lists', '/lists', 'lists'),
  page('History', '/history', 'history'),
  page('Ratings', '/ratings', 'star'),
  page('Statistics', '/stats', 'chart'),
  page('Monthly Wrapped', '/monthly-review', 'calendar'),
  page('Yearly Wrapped', '/yearly-review', 'trophy'),
  page('Settings', '/settings', 'settings'),
  { id: 'theme', label: 'Toggle light or dark theme', icon: 'sun', hint: 'Appearance', run: () => toggleTheme() },
  { id: 'sync', label: 'Sync now', icon: 'refresh', hint: 'Sync', run: () => syncNow() },
  { id: 'quit', label: 'Quit Watch History Ultimatum', icon: 'power', hint: 'App', run: () => quitApp() },
]);

const syncNow = () => window.dispatchEvent(new CustomEvent('whu:sync-now'));

function activeId() {
  const path = getCurrentPath();
  if (path === '/') return 'home';
  if (path === '/discover') return 'discover';
  return currentArea();
}

const navLinks = () => NAV.map(item =>
  `<a href="#${item.href}" class="nav__link" data-nav="${item.id}">${icon(item.icon)}<span>${item.label}</span></a>`).join('');

export function renderShell() {
  return `<button type="button" class="skip-link" data-skip-main>Skip to content</button>
  <header class="topbar" id="topbar">
    <a href="#/" class="brand" aria-label="Watch History Ultimatum, home">
      <img src="/icon-192.png" class="brand__mark" alt="">
      <b>WHU</b>
    </a>

    <nav class="nav" aria-label="Main">${navLinks()}</nav>

    <div class="topbar__actions">
      <button type="button" class="search-trigger" data-shell="search" aria-label="Search (Ctrl K)">
        ${icon('search')}<span>Search</span>
      </button>
      <button type="button" class="log-trigger" data-shell="log" aria-label="Log a watch">
        ${icon('plus')}<span>Log</span>
      </button>
      <button type="button" class="icon-btn" data-shell="menu" aria-label="Menu" aria-haspopup="menu">
        ${icon('more')}
        <span class="status-pill" id="status-pill" title="Everything is stored on this computer">
          <span class="status-pill__dot"></span><span class="sr-only" id="status-label">LOCAL</span>
        </span>
      </button>
    </div>
  </header>`;
}

export const renderTabbar = () => `<nav class="tabbar" aria-label="Main">${navLinks()}</nav>`;

/** Called after every route change; the shell itself is never rebuilt. */
export function updateShell() {
  const active = activeId();
  document.querySelectorAll('[data-nav]').forEach(link => {
    const on = link.dataset.nav === active;
    link.classList.toggle('is-active', on);
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  onScroll();
}

function onScroll() {
  document.getElementById('topbar')?.classList.toggle('is-stuck', window.scrollY > 8);
}

function setTheme(mode) {
  applyTheme(mode, { persist: true });
}

function showShortcuts() {
  const rows = [
    ['Ctrl K or /', 'Search'],
    ['T', 'Toggle theme'],
    ['G', 'Home'],
    ['D', 'Discover'],
    ['H', 'History'],
    ['L', 'Lists'],
    ['P', 'Watching'],
    ['S', 'Statistics'],
    ['Esc', 'Close'],
  ];

  showModal('Keyboard shortcuts', `<dl class="shortcuts">${rows.map(([keys, label]) =>
    `<dt><kbd class="kbd">${keys}</kbd></dt><dd>${label}</dd>`).join('')}</dl>`);
}

function openAppMenu(anchor) {
  const theme = getThemePreference();
  const appearance = (mode, label) => ({
    label, checked: theme === mode, run: () => setTheme(mode),
  });

  openMenu(anchor, [
    { heading: 'Appearance' },
    appearance('dark', 'Dark'),
    appearance('light', 'Light'),
    appearance('system', 'System'),
    'separator',
    { label: 'Sync now', icon: 'refresh', run: () => { syncNow(); showToast('Syncing…', 'info', 1400); } },
    { label: 'Settings', icon: 'settings', href: '#/settings' },
    { label: 'Keyboard shortcuts', icon: 'command', run: showShortcuts },
    'separator',
    { label: 'Quit WHU', icon: 'power', danger: true, run: () => quitApp() },
  ], { label: 'App menu', align: 'end' });
}

export function initShell() {
  window.addEventListener('scroll', onScroll, { passive: true });

  document.querySelector('[data-skip-main]')?.addEventListener('click', () => {
    document.getElementById('main')?.focus();
  });

  document.getElementById('topbar')?.addEventListener('click', event => {
    const button = event.target.closest('[data-shell]');
    if (!button) return;

    if (button.dataset.shell === 'search') openPalette();
    else if (button.dataset.shell === 'log') openQuickLog();
    else openAppMenu(button);
  });

  window.addEventListener('hashchange', closePalette);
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
      <img src="/icon-192.png" class="farewell__mark" alt="">
      <div class="farewell__title">That's a wrap.</div>
      <div class="farewell__text">
        WHU has stopped. Everything you logged is saved on this machine.
        You can close this tab now.
      </div>
    </div>`;

  document.body.appendChild(farewell);
}

/** Global shortcuts, bound once for the lifetime of the app. */
export function initShortcuts() {
  document.addEventListener('keydown', event => {
    const typing = /^(input|textarea|select)$/i.test(event.target?.tagName)
      || event.target?.isContentEditable;
    const busy = document.querySelector('.modal-overlay, .pop');

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (isPaletteOpen()) closePalette();
      else if (!busy) openPalette();
      return;
    }

    if (typing || busy || isPaletteOpen() || event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === '/') { event.preventDefault(); openPalette(); return; }
    if (event.key.toLowerCase() === 't') { toggleTheme(); return; }

    const jump = { g: '/', d: '/discover', h: '/history', l: '/lists', p: '/progress', s: '/stats' };
    const target = jump[event.key.toLowerCase()];
    if (target) navigate(target);
  });
}
