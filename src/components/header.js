import { getCurrentPath } from '../router.js';

const NAV = [
  { path: '/', label: 'Dashboard' },
  { path: '/history', label: 'History' },
  { path: '/lists', label: 'Lists' },
  { path: '/stats', label: 'Stats' },
  { path: '/progress', label: 'Progress' },
  { path: '/settings', label: 'Settings' },
];

export function renderHeader() {
  const current = getCurrentPath();
  return `<header class="header">
    <div class="header__logo">WHU <span>· tracker</span></div>
    <nav class="header__nav">
      ${NAV.map(n => `<a href="#${n.path}" class="${current === n.path || (n.path !== '/' && current.startsWith(n.path)) ? 'active' : ''}">${n.label}</a>`).join('')}
    </nav>
    <div class="search-container">
      <input type="text" class="search-input" id="global-search" placeholder="Search movies, shows & people…" autocomplete="off">
      <div class="search-results" id="search-results"></div>
    </div>
  </header>`;
}
