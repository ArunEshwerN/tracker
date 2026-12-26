/* Blocks shared by the movie, show, season, episode and person pages. */

import * as store from '../../core/store.js';
import * as tmdb from '../../services/tmdb.js';
import { formatDate, formatTime, getYear, escapeHtml, plural, relativeDay } from '../../core/utils.js';
import { confirmModal } from '../modal.js';
import { showToast } from '../toast.js';
import { card, rail, section } from '../card.js';
import { openArtworkPicker } from '../artwork.js';
import { refresh } from '../actions/media.js';
import { icon } from '../icons.js';

export const moreButton = () => `<button type="button" class="icon-btn icon-btn--lg" id="more-btn"
  aria-label="More actions" aria-haspopup="menu">${icon('more')}</button>`;

export const artworkEntries = (target, slots = ['poster', 'background']) => slots.map(slot => ({
  label: `Change ${slot}`,
  run: () => openArtworkPicker(target, slot, refresh),
}));

export function notePreview(notes) {
  return `<div class="activity__note">
    ${notes ? `<p>${escapeHtml(notes)}</p>` : ''}
    <button type="button" class="btn btn--sm btn--ghost" id="note-btn">
      ${icon('note')} ${notes ? 'Edit note' : 'Add note'}
    </button>
  </div>`;
}

function watchRow(entry) {
  return `<div class="row">
    <span class="row__body">
      <span class="row__title">${formatDate(entry.watchedAt)} · ${formatTime(entry.watchedAt)}</span>
      <span class="row__meta">${relativeDay(entry.watchedAt)}</span>
    </span>
    <span class="row__actions">
      <button type="button" class="icon-btn icon-btn--danger" data-remove-watch="${entry.id}"
              aria-label="Remove watch from ${formatDate(entry.watchedAt)}">${icon('trash')}</button>
    </span>
  </div>`;
}

/** Personal history for one title. `watches` is newest first. */
export function activitySection({ watches = [], rating = null, notes = '', lists = [] }) {
  const summary = [
    watches.length ? `Watched ${watches.length === 1 ? 'once' : `${watches.length} times`}` : 'Not watched yet',
    watches.length ? `last on ${formatDate(watches[0].watchedAt)}` : '',
    rating ? `rated ${rating} / 10` : '',
  ].filter(Boolean).join(' · ');

  const inLists = lists.length
    ? `<p class="activity__lists">In ${lists.map(list =>
      `<a href="#/lists/${list.id}">${escapeHtml(list.name)}</a>`).join(', ')}</p>`
    : '';

  const visible = watches.slice(0, 3).map(watchRow).join('');
  const older = watches.slice(3);

  return `<section class="section activity" data-reveal>
    <div class="section__head"><h2 class="section__title">Your Activity</h2></div>
    <p class="activity__summary">${summary}</p>
    ${inLists}
    <div id="watch-history">
      ${visible}
      ${older.length ? `<details class="activity__more">
        <summary>${plural(older.length, 'earlier watch', 'earlier watches')}</summary>
        ${older.map(watchRow).join('')}
      </details>` : ''}
    </div>
    ${notePreview(notes)}
  </section>`;
}

export function bindRemoveWatch() {
  document.querySelectorAll('[data-remove-watch]').forEach(button => {
    button.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Remove this watch?',
        message: 'It disappears from your history and stats.',
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;

      await store.removeWatch(button.dataset.removeWatch);
      showToast('Watch removed', 'info');
      await refresh();
    });
  });
}

/** `rows` are [label, value, isHtml] tuples; empty values are skipped. */
export function aboutSection({ poster = '', title = '', rows = [] }) {
  const facts = rows
    .filter(([, value]) => value && value !== '—')
    .map(([label, value, isHtml]) => `<div class="fact"><dt>${label}</dt>
      <dd>${isHtml ? value : escapeHtml(String(value))}</dd></div>`)
    .join('');

  return `<section class="section" data-reveal>
    <div class="section__head"><h2 class="section__title">About</h2></div>
    <div class="about">
      ${poster ? `<img class="about__poster" src="${poster}" alt="${escapeHtml(title)} poster" loading="lazy">` : ''}
      <dl class="about__facts">${facts}</dl>
    </div>
  </section>`;
}

export const genreLinks = (genres = [], type) => genres
  .map(genre => `<a href="#/discover?type=${type}&genre=${genre.id}">${escapeHtml(genre.name)}</a>`)
  .join(', ');

/** Billed cast followed by the headline crew, with each person listed once. */
export function castAndCrew(cast = [], crew = [], jobs = []) {
  const people = new Map();

  for (const person of crew.filter(member => jobs.includes(member.job))) {
    const existing = people.get(person.id);
    if (existing) existing.character += `, ${person.job}`;
    else people.set(person.id, { ...person, character: person.job, order: 1000 + people.size });
  }

  return [...cast.slice(0, 20), ...people.values()];
}

/** One "More Like This" rail: recommendations first, topped up with similar titles. */
export function moreLikeThis(media, mediaType) {
  const seen = new Set([media.id]);
  const items = [...(media.recommendations?.results || []), ...(media.similar?.results || [])]
    .filter(item => !seen.has(item.id) && seen.add(item.id))
    .slice(0, 18);

  if (!items.length) return '';

  return section({
    title: 'More Like This',
    body: rail(items.map(item => card({
      href: `#/${mediaType === 'movie' ? 'movie' : 'show'}/${item.id}`,
      image: item.poster_path ? tmdb.IMG.posterCard(item.poster_path) : null,
      title: item.title || item.name,
      sub: getYear(item.release_date || item.first_air_date),
    })).join('')),
  });
}
