/* Watching (plus Archived and Dropped): where you are in each series and
   what to play next. */

import * as store from '../core/store.js';
import * as tmdb from '../services/tmdb.js';
import { escapeHtml, plural, relativeDay, formatDate, yearRangeLabel } from '../core/utils.js';
import { summarizeProgress, spacedCode, localDay, isUndated } from '../core/progress.js';
import { recordWatch, openLog } from '../ui/actions/media.js';
import { navigate } from '../core/router.js';
import { showToast } from '../ui/toast.js';
import { emptyState, meter } from '../ui/card.js';
import { icon } from '../ui/icons.js';
import { openMenu } from '../ui/primitives/menu.js';

const STATUSES = [
  { key: 'watching', label: 'Watching', icon: 'eye', sub: 'What to play next.' },
  { key: 'archived', label: 'Archived', icon: 'archive', sub: 'Series you have set aside.' },
  { key: 'dropped', label: 'Dropped', icon: 'ban', sub: 'Series you stopped watching.' },
];

const SECTIONS = [
  { key: 'ready', title: 'Ready to continue' },
  { key: 'caughtUp', title: 'All caught up' },
  { key: 'completed', title: 'Completed' },
];

const SORTS = [
  ['recent', 'Most recently watched'],
  ['closest', 'Closest to finishing'],
  ['left', 'Most episodes left'],
  ['alpha', 'Title: A–Z'],
];

let activeStatus = 'watching';
let sortMode = 'recent';
let rows = new Map();
let token = 0;

const statusOf = key => STATUSES.find(status => status.key === key) || STATUSES[0];

export async function render(params) {
  const status = statusOf(params.status);

  return `<div class="page watching">
    <div class="page-head" data-reveal>
      <div>
        <h1 class="page-title">${status.label}</h1>
        <p class="page-sub" id="progress-sub">${status.sub}</p>
      </div>
      <select class="select" id="progress-sort" aria-label="Sort by">
        ${SORTS.map(([value, label]) =>
          `<option value="${value}" ${value === sortMode ? 'selected' : ''}>${label}</option>`).join('')}
      </select>
    </div>

    <div id="progress-list"></div>
  </div>`;
}

export async function init(params) {
  activeStatus = statusOf(params.status).key;

  document.getElementById('progress-sort')?.addEventListener('change', event => {
    sortMode = event.target.value;
    paint();
  });

  document.getElementById('progress-list')?.addEventListener('click', onClick);

  // Awaited so the router can restore the scroll position afterwards.
  await paint();
}

/* ==================== data ==================== */

async function fillMissing(ids, container) {
  const missing = [];
  for (const id of ids) {
    if (!await store.getCached(id, 'tv')) missing.push(id);
  }
  if (!missing.length) return;

  container.innerHTML = `<div class="loading"><span class="spinner"></span> Fetching details for ${plural(missing.length, 'show')}…</div>`;

  for (const id of missing) {
    try {
      await store.setCache(id, 'tv', await tmdb.getTV(id));
    } catch { /* keep going; the row falls back to stored titles */ }

    await new Promise(resolve => setTimeout(resolve, 300));
  }
}

async function buildRow(id, entry) {
  const cached = await store.getCached(id, 'tv');
  const watched = await store.getShowWatchedEpisodes(id);
  const progress = summarizeProgress(cached, watched);
  const ended = ['Ended', 'Canceled'].includes(cached?.status);
  const last = progress.lastWatch;

  return {
    id,
    cached,
    progress,
    title: cached?.name || entry.title || `Show #${id}`,
    group: !progress.complete ? 'ready' : ended ? 'completed' : 'caughtUp',
    lastTime: last && !isUndated(last.watchedAt) ? new Date(last.watchedAt).getTime() : 0,
  };
}

async function episodeOf(showId, target) {
  try {
    const season = await tmdb.getSeason(showId, target.sn);
    return season?.episodes?.find(episode => episode.episode_number === target.en) || null;
  } catch {
    return null;
  }
}

async function episodeItem(row, target) {
  const episode = await episodeOf(row.id, target);

  return {
    mediaType: 'episode',
    tmdbId: episode?.id || 0,
    showTmdbId: row.id,
    showTitle: row.title,
    seasonNumber: target.sn,
    episodeNumber: target.en,
    title: episode?.name || `Episode ${target.en}`,
    posterPath: row.cached?.poster_path || '',
    stillPath: episode?.still_path || '',
  };
}

/** After a repeat play, carry on from there; otherwise start again at the top. */
function rewatchTarget(row) {
  const { perSeason, lastWatch, rewatches } = row.progress;
  const seasons = [...perSeason.keys()];
  const first = { sn: seasons[0] ?? 1, en: 1 };
  if (!rewatches || !lastWatch) return first;

  const { seasonNumber: sn, episodeNumber: en } = lastWatch;
  if (en < (perSeason.get(sn)?.aired || 0)) return { sn, en: en + 1 };
  const following = seasons[seasons.indexOf(sn) + 1];
  return following ? { sn: following, en: 1 } : first;
}

function returnsLabel(cached) {
  const date = cached?.next_episode_to_air?.air_date;
  if (!date || date < localDay()) return '';

  const days = Math.round((new Date(`${date}T12:00:00`) - new Date(`${localDay()}T12:00:00`)) / 86400000);
  if (days === 0) return 'Returns today';
  if (days === 1) return 'Returns tomorrow';
  if (days < 7) return `Returns ${new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' })}`;
  return `Returns ${formatDate(date)}`;
}

/* ==================== paint ==================== */

function rowHtml(row) {
  const { progress, cached } = row;
  const next = progress.next;
  const rounds = progress.complete && progress.rewatches ? Math.floor(progress.plays / progress.watched) : 0;

  const line = next
    ? `<a href="#/episode/${row.id}/${next.sn}/${next.en}">${spacedCode(next.sn, next.en)}</a><span data-next-title></span>`
    : row.group === 'completed'
      ? `Completed · ${plural(progress.watched, 'episode')}`
      : row.group === 'caughtUp'
        ? ['All caught up', returnsLabel(cached)].filter(Boolean).join(' · ')
        : 'No aired episodes yet';

  return `<li class="watch-row" data-show="${row.id}">
    <a class="watch-row__art" href="#/show/${row.id}" tabindex="-1" aria-hidden="true">
      ${cached?.poster_path
        ? `<img src="${tmdb.IMG.poster(cached.poster_path, 'w185')}" alt="" loading="lazy">`
        : `<span class="noart">${escapeHtml(row.title.slice(0, 2))}</span>`}
    </a>

    <div class="watch-row__body">
      <h3 class="watch-row__title">
        <a href="#/show/${row.id}">${escapeHtml(row.title)}</a>
        <span>${escapeHtml(yearRangeLabel(cached) || '')}</span>
      </h3>
      <div class="watch-row__next">${line}</div>
      <div class="watch-row__progress">
        ${meter(progress.percent, { tone: progress.complete ? 'mint' : '', slim: true })}
        <span>${progress.watched} of ${progress.aired}</span>
      </div>
      <div class="watch-row__meta">
        ${progress.lastWatch && row.lastTime
          ? `<span>Last ${spacedCode(progress.lastWatch.seasonNumber, progress.lastWatch.episodeNumber)} · ${relativeDay(progress.lastWatch.watchedAt)}</span>`
          : ''}
        ${rounds > 1 ? `<span class="badge badge--gold">×${rounds} rewatch</span>` : ''}
      </div>
    </div>

    <div class="watch-row__actions">
      ${next && activeStatus === 'watching'
        ? `<button type="button" class="btn btn--sm" data-mark="${row.id}"
                   aria-label="Mark ${escapeHtml(row.title)} ${spacedCode(next.sn, next.en)} as watched">${icon('check')} Watched</button>`
        : ''}
      <button type="button" class="icon-btn" data-row-menu="${row.id}"
              aria-label="Actions for ${escapeHtml(row.title)}" aria-haspopup="menu">${icon('more')}</button>
    </div>
  </li>`;
}

const SORTERS = {
  recent: (a, b) => b.lastTime - a.lastTime,
  closest: (a, b) => b.progress.percent - a.progress.percent || b.lastTime - a.lastTime,
  left: (a, b) => b.progress.remaining - a.progress.remaining,
  alpha: (a, b) => a.title.localeCompare(b.title),
};

async function paint() {
  const container = document.getElementById('progress-list');
  if (!container) return;

  const current = ++token;
  if (!container.childElementCount) {
    container.innerHTML = '<div class="loading"><span class="spinner"></span> Reading your progress…</div>';
  }

  const entries = Object.entries(await store.getAllProgress())
    .filter(([, entry]) => entry.status === activeStatus)
    .map(([id, entry]) => [parseInt(id, 10), entry]);

  await fillMissing(entries.map(([id]) => id), container);

  const built = [];
  for (const [id, entry] of entries) built.push(await buildRow(id, entry));

  if (current !== token || !container.isConnected) return;
  rows = new Map(built.map(row => [row.id, row]));
  built.sort(SORTERS[sortMode]);

  const sub = document.getElementById('progress-sub');
  const left = built.reduce((sum, row) => sum + row.progress.remaining, 0);
  sub.textContent = built.length
    ? [plural(built.length, 'show'), left ? `${plural(left, 'episode')} to go` : ''].filter(Boolean).join(' · ')
    : statusOf(activeStatus).sub;

  if (!built.length) {
    container.innerHTML = emptyState({
      title: `No ${activeStatus} shows`,
      iconName: statusOf(activeStatus).icon,
      text: activeStatus === 'watching'
        ? 'Open any series and choose Watching to follow it here.'
        : 'Nothing has landed here yet.',
    });
    return;
  }

  container.innerHTML = activeStatus === 'watching'
    ? SECTIONS.map(section => {
      const list = built.filter(row => row.group === section.key);
      if (!list.length) return '';
      return `<section class="watch-section">
        <h2 class="watch-section__title">${section.title} <span>${list.length}</span></h2>
        <ul class="watch-list">${list.map(rowHtml).join('')}</ul>
      </section>`;
    }).join('')
    : `<ul class="watch-list">${built.map(rowHtml).join('')}</ul>`;

  fillEpisodeTitles(built, current);
}

/** Episode names arrive after the rows so the page never waits on them. */
async function fillEpisodeTitles(built, current) {
  for (const row of built) {
    if (!row.progress.next) continue;
    const episode = await episodeOf(row.id, row.progress.next);
    if (current !== token) return;

    const host = document.querySelector(`[data-show="${row.id}"] [data-next-title]`);
    if (host && episode?.name) host.textContent = ` · ${episode.name}`;
  }
}

/* ==================== actions ==================== */

async function onClick(event) {
  const mark = event.target.closest('[data-mark]');
  if (mark) {
    const row = rows.get(Number(mark.dataset.mark));
    if (!row?.progress.next) return;

    mark.disabled = true;
    try {
      await recordWatch(await episodeItem(row, row.progress.next), undefined, { onDone: paint });
    } catch (error) {
      mark.disabled = false;
      showToast(error.message || 'Could not save that watch', 'error');
    }
    return;
  }

  const button = event.target.closest('[data-row-menu]');
  if (!button) return;

  const row = rows.get(Number(button.dataset.rowMenu));
  if (row) openRowMenu(button, row);
}

function openRowMenu(anchor, row) {
  const { next, complete } = row.progress;
  const logAt = async target => openLog(await episodeItem(row, target), {
    heading: `Log ${row.title} ${spacedCode(target.sn, target.en)}`,
    onDone: paint,
  });

  openMenu(anchor, [
    { heading: 'Status' },
    ...STATUSES.map(status => ({
      label: status.label,
      checked: status.key === activeStatus,
      run: async () => {
        if (status.key === activeStatus) return;
        await store.setProgress(row.id, status.key);
        showToast(`Moved to ${status.label}`, 'success');
        await paint();
      },
    })),
    'separator',
    { label: 'Open show', icon: 'tv', run: () => navigate(`/show/${row.id}`) },
    next && { label: 'Log next at another time', icon: 'clock', run: () => logAt(next) },
    complete && {
      label: `Rewatch ${spacedCode(rewatchTarget(row).sn, rewatchTarget(row).en)}…`,
      icon: 'refresh',
      run: () => logAt(rewatchTarget(row)),
    },
  ], { label: row.title });
}
