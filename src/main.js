import './styles/index.css';
import { addRoute, init as initRouter } from './router.js';
import { initStore } from './store.js';
import { renderHeader } from './components/header.js';
import { initSearch } from './components/search.js';

// Pages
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

const app = document.getElementById('app');

async function renderPage(page, params = {}) {
  app.innerHTML = renderHeader() + '<main class="main-content"><div class="loading">Loading</div></main>';
  initSearch();
  try {
    const content = await page.render(params);
    app.querySelector('.main-content').innerHTML = content;
    if (page.init) await page.init(params);
  } catch (e) {
    console.error('Page render error:', e);
    app.querySelector('.main-content').innerHTML = `<div class="empty-state"><div class="empty-state__title">Error loading page</div><div class="empty-state__text">${e.message}</div></div>`;
  }
  // Re-init search after page render (header re-rendered)
  initSearch();
}

addRoute('/', p => renderPage(dashboard, p));
addRoute('/history', p => renderPage(history, p));
addRoute('/lists', p => renderPage(lists, p));
addRoute('/lists/:id', p => renderPage(listDetail, p));
addRoute('/stats', p => renderPage(stats, p));
addRoute('/progress', p => renderPage(progress, p));
addRoute('/movie/:id', p => renderPage(movieDetail, p));
addRoute('/show/:id', p => renderPage(showDetail, p));
addRoute('/show/:showId/season/:sn', p => renderPage(seasonDetail, p));
addRoute('/episode/:showId/:season/:episode', p => renderPage(episodeDetail, p));
addRoute('/person/:id', p => renderPage(personDetail, p));
addRoute('/settings', p => renderPage(settings, p));

async function boot() {
  await initStore();
  initRouter();
}
boot();
