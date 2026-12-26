/* "Where to watch" — TMDB ships JustWatch availability with every title. */

import { IMG } from '../services/tmdb.js';
import { getRegion, regionName } from '../core/catalog.js';
import { escapeHtml } from '../core/utils.js';
import { justWatchUrl } from '../core/links.js';
import { icon } from './icons.js';

const GROUPS = [
  { key: 'flatrate', label: 'Stream' },
  { key: 'free', label: 'Free' },
  { key: 'ads', label: 'With ads' },
  { key: 'rent', label: 'Rent' },
  { key: 'buy', label: 'Buy' },
];

function logoTile(provider) {
  return `<span class="provider is-on" title="${escapeHtml(provider.provider_name)}">
    ${provider.logo_path
      ? `<img src="${IMG.logo(provider.logo_path, 'w92')}" alt="${escapeHtml(provider.provider_name)}" loading="lazy">`
      : escapeHtml(provider.provider_name.slice(0, 2))}
  </span>`;
}

/**
 * Renders the availability strip for a title, using the region stored in
 * settings (defaults to the browser's own region, then US).
 */
export async function providerStrip(item, title) {
  const results = item?.['watch/providers']?.results;
  if (!results) return '';

  const region = await getRegion();
  const place = regionName(region);

  // Never substitute another country's availability for the viewer's own.
  const forRegion = results[region] || {};

  const blocks = GROUPS
    .map(group => {
      const providers = forRegion[group.key] || [];
      if (providers.length === 0) return '';

      return `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <span class="kicker" style="min-width:74px">${group.label}</span>
        <div class="provider-grid">${providers.map(logoTile).join('')}</div>
      </div>`;
    })
    .filter(Boolean);

  if (blocks.length === 0) {
    return `<section class="section" data-reveal>
      <div class="section__head"><h2 class="section__title">Where to watch</h2></div>
      <p class="muted">No streaming information for ${escapeHtml(place)}.
        <a href="#/settings">Change region</a></p>
    </section>`;
  }

  return `<section class="section" data-reveal>
    <div class="section__head">
      <h2 class="section__title">Where to watch <span class="section__count">${escapeHtml(place)}</span></h2>
      <a class="section__link" href="${forRegion.link || justWatchUrl(title, region === 'GB' ? 'uk' : region.toLowerCase())}" target="_blank" rel="noopener">
        JustWatch ${icon('external')}
      </a>
    </div>
    <div class="panel" style="display:grid;gap:14px">${blocks.join('')}</div>
  </section>`;
}
