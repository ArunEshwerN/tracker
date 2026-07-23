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
        >☾</span>

        <span class="theme-toggle__label">Dark</span>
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
