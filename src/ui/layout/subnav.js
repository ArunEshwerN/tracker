/* Library and Diary: two destinations, each with a row of sub-views. */

import { getCurrentPath, getQuery } from '../../core/router.js';

export const AREAS = {
  library: [
    { label: 'Watchlist', href: '/watchlist', match: path => path === '/watchlist' },
    { label: 'Watching', href: '/progress', match: (path, q) => path === '/progress' && !['archived', 'dropped'].includes(q.status) },
    { label: 'Lists', href: '/lists', match: path => path === '/lists' || path.startsWith('/lists/') },
    { label: 'Archived', href: '/progress?status=archived', match: (path, q) => path === '/progress' && q.status === 'archived' },
    { label: 'Dropped', href: '/progress?status=dropped', match: (path, q) => path === '/progress' && q.status === 'dropped' },
  ],
  diary: [
    { label: 'History', href: '/history', match: path => path === '/history' },
    { label: 'Ratings', href: '/ratings', match: path => path === '/ratings' },
    { label: 'Statistics', href: '/stats', match: path => path === '/stats' },
    { label: 'Wrapped', href: '/monthly-review', match: path => /^\/(monthly|yearly)-review/.test(path) },
  ],
};

export function currentArea() {
  const path = getCurrentPath();
  const query = getQuery();
  return Object.keys(AREAS).find(key => AREAS[key].some(item => item.match(path, query))) || null;
}

export function renderSubnav() {
  const area = currentArea();
  if (!area) return '';

  const path = getCurrentPath();
  const query = getQuery();
  const wrapped = /^\/(monthly|yearly)-review/.test(path);

  return `<nav class="subnav" aria-label="${area === 'library' ? 'Library' : 'Diary'}">
    <div class="tabs">
      ${AREAS[area].map(item => {
        const on = item.match(path, query);
        return `<a class="tab ${on ? 'is-active' : ''}" href="#${item.href}" ${on ? 'aria-current="page"' : ''}>${item.label}</a>`;
      }).join('')}
    </div>
    ${wrapped ? `<div class="subnav__aside">
      <a class="pill ${path.startsWith('/monthly') ? 'is-in' : ''}" href="#/monthly-review">Monthly</a>
      <a class="pill ${path.startsWith('/yearly') ? 'is-in' : ''}" href="#/yearly-review">Yearly</a>
    </div>` : ''}
  </nav>`;
}
