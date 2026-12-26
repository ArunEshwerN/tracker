/* Artwork picker.

   Instead of asking for a pasted URL, this browses every poster, backdrop,
   logo and still TMDB holds for a title — in every language — and writes the
   chosen one straight into custom media. */

import * as tmdb from '../services/tmdb.js';
import * as store from '../core/store.js';
import { showModal, hideModal } from './modal.js';
import { showToast } from './toast.js';
import { escapeHtml } from '../core/utils.js';
import { languageName } from '../core/catalog.js';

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

/** The TMDB image a title shows when no custom artwork is set. */
async function defaultArtwork({ kind, tmdbId, showId, seasonNumber }, isBackground) {
  const media = await store.getCached(showId || tmdbId, kind === 'movie' ? 'movie' : 'tv');

  if (isBackground) {
    return media?.backdrop_path && kind !== 'episode' ? tmdb.IMG.backdropFull(media.backdrop_path) : '';
  }

  const season = media?.seasons?.find(item => item.season_number === seasonNumber);
  const path = (kind === 'season' && season?.poster_path) || media?.poster_path;
  return path ? tmdb.IMG.posterFull(path) : '';
}

function tile(image, tabKey, selected, isCurrent) {
  const meta = TAB_META[tabKey];
  const language = (image.iso_639_1 || '—').toUpperCase();

  return `<button type="button"
                  class="artpick__item ${selected ? 'is-on' : ''}"
                  data-pick="${escapeHtml(image.file_path)}"
                  data-tab="${tabKey}">
    <img src="${meta.size(image.file_path)}" alt="" loading="lazy" decoding="async">
    <span class="artpick__tag">${isCurrent ? 'Current · ' : ''}${image.width}×${image.height} · ${language}</span>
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

  const PAGE = 60;
  const slotKey = isBackground ? 'background' : 'poster';
  const currentUrl = (await store.getCustomMedia(target.mediaKey, target.storeType))?.[slotKey]
    || await defaultArtwork(target, isBackground);

  let activeTab = tabs[0];
  let language = 'all';
  let shown = PAGE;
  let chosen = null;

  const isCurrent = (image, tabKey) => TAB_META[tabKey].full(image.file_path) === currentUrl;

  const paintPreview = () => {
    const url = chosen ? TAB_META[chosen.tab].size(chosen.path) : currentUrl;
    const preview = body.querySelector('.artpick__preview');
    preview.hidden = !url;
    preview.className = `artpick__preview artpick__preview--${slotKey}`;
    preview.innerHTML = url
      ? `<img src="${escapeHtml(url)}" alt="">
         <figcaption>${chosen ? 'Preview' : `Current ${slotKey}`}</figcaption>`
      : '';
  };

  const drawGrid = () => {
    const meta = TAB_META[activeTab];
    const images = (galleries[activeTab] || [])
      .filter(image => language === 'all' || (image.iso_639_1 || 'none') === language);
    images.sort((a, b) => isCurrent(b, activeTab) - isCurrent(a, activeTab));

    const host = body.querySelector('[data-art-grid]');
    host.innerHTML = `<div class="artpick__grid artpick__grid--${meta.grid}">
        ${images.length
          ? images.slice(0, shown).map(image => tile(
            image,
            activeTab,
            chosen ? image.file_path === chosen.path : isCurrent(image, activeTab),
            isCurrent(image, activeTab)
          )).join('')
          : '<div class="artpick__empty">Nothing in this language.</div>'}
      </div>
      ${images.length > shown
        ? `<button type="button" class="btn artpick__more">Show More (${images.length - shown} left)</button>`
        : ''}`;
  };

  const paintLanguages = () => {
    const codes = [...new Set((galleries[activeTab] || []).map(image => image.iso_639_1 || 'none'))].sort();
    if (!codes.includes(language)) language = 'all';
    body.querySelector('[data-art-language]').innerHTML = [['all', 'All Languages'],
      ...codes.map(code => [code, code === 'none' ? 'No Text' : languageName(code)])]
      .map(([value, label]) => `<option value="${escapeHtml(value)}"
        ${value === language ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
  };

  body.innerHTML = `<div class="artpick">
    <figure class="artpick__preview" hidden></figure>
    <div class="artpick__bar">
      <div class="tabs" data-art-tabs>
        ${tabs.map((key, index) => `
          <button type="button" class="tab ${index === 0 ? 'is-active' : ''}" data-art-tab="${key}">
            ${TAB_META[key].label} <span class="muted">${(galleries[key] || []).length}</span>
          </button>`).join('')}
      </div>
      <select class="select" data-art-language aria-label="Artwork language"></select>
    </div>
    <div data-art-grid></div>
    ${urlFallbackHtml(target.title)}
  </div>`;

  paintPreview();
  paintLanguages();
  drawGrid();

  body.querySelector('[data-art-grid]').addEventListener('click', event => {
    if (event.target.closest('.artpick__more')) {
      shown += PAGE;
      drawGrid();
      return;
    }

    const button = event.target.closest('[data-pick]');
    if (!button) return;

    body.querySelectorAll('.artpick__item').forEach(item => item.classList.toggle('is-on', item === button));
    chosen = { path: button.dataset.pick, tab: button.dataset.tab };
    saveButton.disabled = false;
    paintPreview();
    body.scrollTo({ top: 0, behavior: 'smooth' });
  });

  body.querySelector('[data-art-language]').addEventListener('change', event => {
    language = event.target.value;
    shown = PAGE;
    drawGrid();
  });

  body.querySelector('[data-art-tabs]').addEventListener('click', event => {
    const button = event.target.closest('[data-art-tab]');
    if (!button) return;

    activeTab = button.dataset.artTab;
    shown = PAGE;
    body.querySelectorAll('[data-art-tab]').forEach(tab =>
      tab.classList.toggle('is-active', tab.dataset.artTab === activeTab));
    paintLanguages();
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
    <summary style="cursor:pointer;font-size:var(--type-meta);color:var(--text-3);padding:6px 0">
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
