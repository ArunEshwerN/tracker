import './styles/index.css';

import { initTheme } from './core/theme.js';
import { addRoute, init as initRouter, getCurrentPath } from './core/router.js';
import { initStore, getLists } from './core/store.js';
import { clearArtAccent } from './core/palette.js';
import { runCleanup } from './core/lifecycle.js';
import { escapeHtml } from './core/utils.js';

import { renderShell, renderTabbar, initShell, updateShell, initShortcuts } from './ui/shell.js';
import { renderSubnav } from './ui/layout/subnav.js';
import { initDropdowns } from './ui/primitives/dropdown.js';
import { initDatePickers } from './ui/primitives/datepicker.js';
import { closePopover } from './ui/primitives/popover.js';
import { enhance, reduced } from './ui/motion.js';
import { startSync } from './services/sync.js';

import * as dashboard from './pages/dashboard.js';
import * as discover from './pages/discover.js';
import * as history from './pages/history.js';
import * as lists from './pages/lists.js';
import * as listDetail from './pages/list-detail.js';
import * as ratings from './pages/ratings.js';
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

/** These routes bleed their hero to the full viewport width. */
const BLEED = [/^\/movie\//, /^\/show\//, /^\/episode\//, /^\/$/];
const isBleed = path => BLEED.some(pattern => pattern.test(path));

const posters = count => '<div class="skeleton skel-poster"></div>'.repeat(count);

const skelRows = '<div class="skeleton skel-entry"></div>'.repeat(6);

/** Placeholders shaped like the Library and Diary pages they stand in for. */
function librarySkeleton(path) {
  if (path === '/history' || path === '/progress') return skelRows;
  if (path === '/lists') return `<div class="lib-lists">${'<div class="skeleton skel-cover"></div>'.repeat(6)}</div>`;
  return '';
}

function skeleton(path) {
  const body = librarySkeleton(path);
  if (body) return `<div class="skel-page"><div class="skeleton skel-title"></div>${body}</div>`;

  if (isBleed(path)) {
    return `<div class="skel-page skel-page--bleed">
      <div class="skeleton skel-hero"></div>
      <div class="skeleton skel-title"></div>
      <div class="skel-rail">${posters(8)}</div>
    </div>`;
  }
  return `<div class="skel-page">
    <div class="skeleton skel-title"></div>
    <div class="grid">${posters(12)}</div>
  </div>`;
}

let renderSequence = 0;
let shownPath = null;

function mountShell() {
  if (app.querySelector('.main')) return;
  app.innerHTML = `${renderShell()}<main class="main" id="main" tabindex="-1"></main>${renderTabbar()}`;
  initShell();
}

/** A fresh <main> per render drops every listener the last page put on it. */
function mountMain(path, html) {
  const main = document.createElement('main');
  main.id = 'main';
  main.tabIndex = -1;
  main.className = isBleed(path) ? 'main main--bleed' : 'main';
  main.innerHTML = html;
  app.querySelector('.main').replaceWith(main);
  return main;
}

async function renderPage(page, params = {}) {
  const ticket = ++renderSequence;
  const stale = () => ticket !== renderSequence;
  const path = getCurrentPath();

  mountShell();
  runCleanup();
  closePopover();
  clearArtAccent();

  // Refreshing the current page keeps it on screen until the new one is ready.
  if (path !== shownPath) {
    shownPath = path;
    mountMain(path, skeleton(path));
  }
  updateShell();

  try {
    const content = await page.render(params);
    if (stale()) return;

    const commit = () => {
      if (!stale()) enhance(mountMain(path, renderSubnav() + content));
    };

    if (document.startViewTransition && !reduced()) {
      await document.startViewTransition(commit).updateCallbackDone;
    } else {
      commit();
    }
    if (stale()) return;

    if (page.init) await page.init(params);
    if (stale()) return;

    // init() often injects more markup; sweep once more so it animates too.
    enhance(app.querySelector('.main'));
  } catch (error) {
    if (stale()) return;
    console.error('Page render error:', error);

    mountMain(path, `
      <div class="page">
        <div class="empty">
          <div class="empty__title">Something went sideways</div>
          <div class="empty__text">${escapeHtml(error.message)}</div>
          <button class="btn btn--primary" onclick="location.reload()">Reload</button>
        </div>
      </div>`);
  }
}

const watchlist = {
  async render(params) {
    params.id = (await getLists()).find(list => list.isDefault)?.id;
    return listDetail.render(params);
  },
  init: params => listDetail.init(params),
};

addRoute('/', params => renderPage(dashboard, params));
addRoute('/discover', params => renderPage(discover, params));
addRoute('/history', params => renderPage(history, params));
addRoute('/watchlist', params => renderPage(watchlist, params));
addRoute('/ratings', params => renderPage(ratings, params));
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
  initDropdowns();
  initDatePickers();
  initShortcuts();
  initRouter();
  startSync();
}

boot();
