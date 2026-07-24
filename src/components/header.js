import { getCurrentPath } from '../router.js';

const NAV = [
  { path: '/', label: 'Dashboard' },
  { path: '/history', label: 'History' },
  { path: '/lists', label: 'Lists' },
  { path: '/stats', label: 'Stats' },
  { path: '/progress', label: 'Progress' },
  { path: '/monthly-review', label: 'Monthly' },
  { path: '/yearly-review', label: 'Yearly' },
  { path: '/settings', label: 'Settings' },
];

function isActivePath(current, itemPath) {
  if (itemPath === '/') return current === '/';

  return (
    current === itemPath ||
    current.startsWith(`${itemPath}/`)
  );
}

export function renderHeader() {
  const current = getCurrentPath();

  return `<header class="header">
    <a
      href="#/"
      class="header__brand"
      aria-label="Watch History Ultimatum"
    >
      <img
        src="/whu-icon.svg"
        class="header__mark"
        alt=""
        aria-hidden="true"
      >

      <span class="header__brand-copy">
        <strong>WHU</strong>
        <span>Watch History Ultimatum</span>
      </span>
    </a>

    <nav class="header__nav" aria-label="Main navigation">
      ${NAV.map(item => `
        <a
          href="#${item.path}"
          class="${
            isActivePath(current, item.path)
              ? 'active'
              : ''
          }"
        >${item.label}</a>
      `).join('')}
    </nav>

    <div class="header__actions">
      <div
        class="header__local"
        title="Your data remains on this computer"
      >
        <span class="header__local-dot"></span>
        LOCAL
      </div>

      <button
        type="button"
        class="theme-toggle"
        id="theme-toggle"
        aria-label="Switch theme"
      >
        <span
          class="theme-toggle__icon"
          aria-hidden="true"
        >
          <svg class="theme-toggle__sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          <svg class="theme-toggle__moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        </span>
      </button>

      <div class="search-container">
        <input
          type="search"
          class="search-input"
          id="global-search"
          placeholder="Search movies, shows & people…"
          aria-label="Search movies, shows and people"
          autocomplete="off"
        >

        <div
          class="search-results"
          id="search-results"
        ></div>
      </div>
    </div>
  </header>`;
}