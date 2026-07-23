import './styles/index.css';

import {
  initTheme,
  initThemeToggle,
} from './theme.js';

import {
  addRoute,
  init as initRouter,
} from './router.js';

import { initStore } from './store.js';
import { renderHeader } from './components/header.js';
import { initSearch } from './components/search.js';

import * as dashboard from './pages/dashboard.js';
import * as history from './pages/history.js';
import * as lists from './pages/lists.js';
import * as listDetail from './pages/list-detail.js';
import * as stats from './pages/stats.js';
import * as progress from './pages/progress.js';
import * as movieDetail from './pages/movie-detail.js';
import * as showDetail from './pages/show-detail.js';
import * as episodeDetail from './pages/episode-detail.js';
import * as seasonDetail from './pages/season-detail.js';
import * as personDetail from './pages/person-detail.js';
import * as settings from './pages/settings.js';
import * as monthlyReview from './pages/monthly-review.js';
import * as yearlyReview from './pages/yearly-review.js';

initTheme();

const app = document.getElementById('app');

async function renderPage(page, params = {}) {
  app.innerHTML =
    renderHeader() +
    '<main class="main-content">' +
      '<div class="page-skeleton">' +
        '<div class="skeleton page-skeleton__title"></div>' +
        '<div class="page-skeleton__stats">' +
          '<div class="skeleton page-skeleton__stat"></div>'.repeat(4) +
        '</div>' +
        '<div class="skeleton page-skeleton__band"></div>' +
        '<div class="page-skeleton__posters">' +
          '<div class="skeleton page-skeleton__poster"></div>'.repeat(8) +
        '</div>' +
      '</div>' +
    '</main>';

  initThemeToggle();
  initSearch();

  try {
    const content = await page.render(params);
    const main = app.querySelector('.main-content');

    if (!main) return;

    main.innerHTML = content;

    if (page.init) {
      await page.init(params);
    }
  } catch (error) {
    console.error('Page render error:', error);

    const main = app.querySelector('.main-content');

    if (main) {
      main.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__title">
            Error loading page
          </div>

          <div class="empty-state__text">
            ${error.message}
          </div>
        </div>
      `;
    }
  }
}

addRoute('/', params => renderPage(dashboard, params));
addRoute('/history', params => renderPage(history, params));
addRoute('/lists', params => renderPage(lists, params));
addRoute('/lists/:id', params => renderPage(listDetail, params));
addRoute('/stats', params => renderPage(stats, params));
addRoute('/progress', params => renderPage(progress, params));
addRoute('/movie/:id', params => renderPage(movieDetail, params));
addRoute('/show/:id', params => renderPage(showDetail, params));

addRoute(
  '/show/:showId/season/:sn',
  params => renderPage(seasonDetail, params)
);

addRoute(
  '/episode/:showId/:season/:episode',
  params => renderPage(episodeDetail, params)
);

addRoute(
  '/person/:id',
  params => renderPage(personDetail, params)
);

addRoute(
  '/settings',
  params => renderPage(settings, params)
);

addRoute('/monthly-review', params => renderPage(monthlyReview, params));
addRoute('/monthly-review/:month', params => renderPage(monthlyReview, params));
addRoute('/yearly-review', params => renderPage(yearlyReview, params));
addRoute('/yearly-review/:year', params => renderPage(yearlyReview, params));

async function boot() {
  await initStore();
  initRouter();
}

boot();