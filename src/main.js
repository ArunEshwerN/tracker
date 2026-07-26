import './styles/index.css';

import { initTheme } from './core/theme.js';
import { addRoute, init as initRouter, getCurrentPath } from './core/router.js';
import { initStore } from './core/store.js';
import { clearArtAccent } from './core/palette.js';

import { renderShell, initShell, initShortcuts } from './ui/shell.js';
import { enhance } from './ui/motion.js';
import { startSync } from './services/sync.js';

import * as dashboard from './pages/dashboard.js';
import * as discover from './pages/discover.js';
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

const SKELETON = `
  <div class="skel-page">
    <div class="skeleton skel-hero"></div>
    <div class="skel-row">${'<div class="skeleton skel-stat"></div>'.repeat(4)}</div>
    <div class="skeleton skel-title"></div>
    <div class="skel-rail">${'<div class="skeleton skel-poster"></div>'.repeat(8)}</div>
  </div>`;

/** Detail routes bleed their hero to the full viewport width. */
const BLEED = [/^\/movie\//, /^\/show\//, /^\/episode\//, /^\/person\//, /^\/$/];

function mainClass() {
  const path = getCurrentPath();
  return BLEED.some(pattern => pattern.test(path)) ? 'main main--bleed' : 'main';
}

function paint(html) {
  const main = app.querySelector('.main');
  if (main) main.innerHTML = html;
  return main;
}

async function renderPage(page, params = {}) {
  // The shell is re-rendered so nav state stays in sync with the route.
  app.innerHTML = `${renderShell()}<main class="${mainClass()}">${SKELETON}</main>`;
  initShell();
  clearArtAccent();

  try {
    const content = await page.render(params);

    const commit = () => {
      const main = paint(content);
      if (main) enhance(main);
    };

    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      await document.startViewTransition(commit).updateCallbackDone;
    } else {
      commit();
    }

    if (page.init) await page.init(params);

    // init() often injects more markup; sweep once more so it animates too.
    enhance(app.querySelector('.main') || document);
  } catch (error) {
    console.error('Page render error:', error);

    paint(`
      <div class="page">
        <div class="empty">
          <div class="empty__title">Something went sideways</div>
          <div class="empty__text">${error.message}</div>
          <button class="btn btn--primary" onclick="location.reload()">Reload</button>
        </div>
      </div>`);
  }
}

addRoute('/', params => renderPage(dashboard, params));
addRoute('/discover', params => renderPage(discover, params));
addRoute('/history', params => renderPage(history, params));
addRoute('/lists', params => renderPage(lists, params));
addRoute('/lists/:id', params => renderPage(listDetail, params));
addRoute('/stats', params => renderPage(stats, params));
addRoute('/progress', params => renderPage(progress, params));
addRoute('/movie/:id', params => renderPage(movieDetail, params));
addRoute('/show/:id', params => renderPage(showDetail, params));
addRoute('/show/:showId/season/:sn', params => renderPage(seasonDetail, params));
addRoute('/episode/:showId/:season/:episode', params => renderPage(episodeDetail, params));
addRoute('/person/:id', params => renderPage(personDetail, params));
addRoute('/settings', params => renderPage(settings, params));
addRoute('/monthly-review', params => renderPage(monthlyReview, params));
addRoute('/monthly-review/:month', params => renderPage(monthlyReview, params));
addRoute('/yearly-review', params => renderPage(yearlyReview, params));
addRoute('/yearly-review/:year', params => renderPage(yearlyReview, params));

async function boot() {
  await initStore();
  initShortcuts();
  initRouter();
  startSync();
}

boot();
