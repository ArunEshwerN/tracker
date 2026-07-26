/* Artwork picker.

   Instead of asking for a pasted URL, this browses every poster, backdrop,
   logo and still TMDB holds for a title — in every language — and writes the
   chosen one straight into custom media. */

import * as tmdb from '../services/tmdb.js';
import * as store from '../core/store.js';
import { showModal, hideModal } from './modal.js';
import { showToast } from './toast.js';
import { escapeHtml } from '../core/utils.js';

const TAB_META = {
  poster: { label: 'Posters', grid: 'poster', size: p => tmdb.IMG.poster(p, 'w342'), full: p => tmdb.IMG.posterFull(p) },
  backdrop: { label: 'Backdrops', grid: 'backdrop', size: p => tmdb.IMG.backdrop(p, 'w780'), full: p => tmdb.IMG.backdropFull(p) },
  still: { label: 'Stills', grid: 'backdrop', size: p => tmdb.IMG.still(p, 'w300'), full: p => tmdb.IMG.still(p, 'original') },
  logo: { label: 'Logos', grid: 'logo', size: p => tmdb.IMG.logo(p, 'w300'), full: p => tmdb.IMG.logoFull(p) },
};

/** Fetches the right gallery for whatever kind of thing is on screen. */
async function loadGalleries(target) {
  const { kind, tmdbId, showId, seasonNumber, episodeNumber } = target;

  if (kind === 'episode') {
    const [episode, show] = await Promise.all([
      tmdb.getEpisodeImages(showId, seasonNumber, episodeNumber).catch(() => ({})),
      tmdb.getImages('tv', showId).catch(() => ({})),
    ]);

    return {
      still: episode.stills || [],
      backdrop: show.backdrops || [],
      poster: show.posters || [],
    };
  }

  if (kind === 'season') {
    const [season, show] = await Promise.all([
      tmdb.getSeasonImages(showId, seasonNumber).catch(() => ({})),
      tmdb.getImages('tv', showId).catch(() => ({})),
    ]);

    return {
      poster: [...(season.posters || []), ...(show.posters || [])],
      backdrop: show.backdrops || [],
      logo: show.logos || [],
    };
  }

  const images = await tmdb.getImages(kind === 'tv' ? 'tv' : 'movie', tmdbId).catch(() => ({}));

  return {
    poster: images.posters || [],
    backdrop: images.backdrops || [],
    logo: images.logos || [],
  };
}

function tile(image, tabKey, isCurrent) {
  const meta = TAB_META[tabKey];
  const language = (image.iso_639_1 || '—').toUpperCase();

  return `<button type="button"
                  class="artpick__item ${isCurrent ? 'is-on' : ''}"
                  data-pick="${escapeHtml(image.file_path)}"
                  data-tab="${tabKey}">
    <img src="${meta.size(image.file_path)}" alt="" loading="lazy" decoding="async">
    <span class="artpick__tag">${image.width}×${image.height} · ${language}</span>
  </button>`;
}

/**
 * target: { kind: 'movie'|'tv'|'season'|'episode', tmdbId, showId,
 *           seasonNumber, episodeNumber, mediaKey, storeType, title }
 * slot:   'poster' | 'background'
 */
export async function openArtworkPicker(target, slot, onApply) {
  const isBackground = slot === 'background';
  const heading = isBackground ? 'Choose a background' : 'Choose a poster';

  const overlay = showModal(
    heading,
    `<div class="loading"><span class="spinner"></span> Loading artwork from TMDB…</div>`,
    `<button class="btn" data-art-cancel>Cancel</button>
     <button class="btn btn--danger" data-art-reset>Reset to default</button>
     <button class="btn btn--primary" data-art-save disabled>Use this artwork</button>`,
    { size: 'full' }
  );

  const body = overlay.querySelector('.modal__body');
  const saveButton = overlay.querySelector('[data-art-save]');

  overlay.querySelector('[data-art-cancel]')?.addEventListener('click', () => hideModal());

  overlay.querySelector('[data-art-reset]')?.addEventListener('click', async () => {
    await store.clearCustomMedia(target.mediaKey, target.storeType, isBackground ? 'background' : 'poster');
    hideModal();
    showToast('Reset to the TMDB default', 'success');
    onApply?.(null);
  });

  let galleries;

  try {
    galleries = await loadGalleries(target);
  } catch {
    body.innerHTML = '<div class="artpick__empty">TMDB artwork could not be loaded right now.</div>';
    return;
  }

  // Which galleries make sense for this slot.
  const tabs = (isBackground
    ? ['backdrop', 'still', 'poster']
    : ['poster', 'backdrop', 'still']
  ).filter(key => (galleries[key] || []).length > 0);

  if (tabs.length === 0) {
    body.innerHTML = `<div class="artpick__empty">
      TMDB has no artwork for this title yet.
      <div style="margin-top:16px">${urlFallbackHtml('')}</div>
    </div>`;
    bindUrlFallback(overlay, target, slot, onApply, saveButton);
    return;
  }

  let activeTab = tabs[0];
  let chosen = null;

  const drawGrid = () => {
    const images = galleries[activeTab] || [];
    const meta = TAB_META[activeTab];

    body.querySelector('.artpick__grid')?.remove();

    const grid = document.createElement('div');
    grid.className = `artpick__grid artpick__grid--${meta.grid}`;
    grid.innerHTML = images.length
      ? images.slice(0, 120).map(image => tile(image, activeTab, image.file_path === chosen?.path)).join('')
      : '<div class="artpick__empty">Nothing in this gallery.</div>';

    body.querySelector('[data-art-tabs]').after(grid);

    grid.addEventListener('click', event => {
      const button = event.target.closest('[data-pick]');
      if (!button) return;

      grid.querySelectorAll('.artpick__item').forEach(item => item.classList.remove('is-on'));
      button.classList.add('is-on');

      chosen = { path: button.dataset.pick, tab: button.dataset.tab };
      saveButton.disabled = false;
    });
  };

  body.innerHTML = `<div class="artpick">
    <div class="tabs" data-art-tabs>
      ${tabs.map((key, index) => `
        <button type="button" class="tab ${index === 0 ? 'is-active' : ''}" data-art-tab="${key}">
          ${TAB_META[key].label} <span class="muted">${(galleries[key] || []).length}</span>
        </button>`).join('')}
    </div>
    ${urlFallbackHtml(target.title)}
  </div>`;

  drawGrid();

  body.querySelector('[data-art-tabs]').addEventListener('click', event => {
    const button = event.target.closest('[data-art-tab]');
    if (!button) return;

    activeTab = button.dataset.artTab;
    body.querySelectorAll('[data-art-tab]').forEach(tab =>
      tab.classList.toggle('is-active', tab.dataset.artTab === activeTab));
    drawGrid();
  });

  saveButton.addEventListener('click', async () => {
    if (!chosen) return;

    const url = TAB_META[chosen.tab].full(chosen.path);
    await store.setCustomMedia(target.mediaKey, target.storeType, {
      [isBackground ? 'background' : 'poster']: url,
    });

    hideModal();
    showToast(isBackground ? 'Background updated' : 'Poster updated', 'success');
    onApply?.(url);
  });

  bindUrlFallback(overlay, target, slot, onApply, saveButton);
}

function urlFallbackHtml(title) {
  return `<details class="field" style="margin:0">
    <summary style="cursor:pointer;font-size:12.5px;color:var(--text-3);padding:6px 0">
      …or paste an image URL from anywhere
    </summary>
    <div class="field-row" style="margin-top:10px">
      <input class="input" data-art-url placeholder="https://…" aria-label="Custom image URL for ${escapeHtml(title || 'this title')}">
      <button class="btn" data-art-url-save style="flex:0 0 auto">Use URL</button>
    </div>
  </details>`;
}

function bindUrlFallback(overlay, target, slot, onApply) {
  const input = overlay.querySelector('[data-art-url]');
  const button = overlay.querySelector('[data-art-url-save]');
  if (!input || !button) return;

  button.addEventListener('click', async () => {
    const url = input.value.trim();
    if (!url) return;

    await store.setCustomMedia(target.mediaKey, target.storeType, {
      [slot === 'background' ? 'background' : 'poster']: url,
    });

    hideModal();
    showToast('Artwork updated', 'success');
    onApply?.(url);
  });
}
