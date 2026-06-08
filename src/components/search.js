import { searchMulti, IMG } from '../api.js';
import { debounce, escapeHtml } from '../utils.js';

export function initSearch() {
  const input = document.getElementById('global-search');
  const results = document.getElementById('search-results');
  if (!input || !results) return;

  const doSearch = debounce(async (q) => {
    if (q.length < 2) { results.style.display = 'none'; return; }
    try {
      const items = await searchMulti(q);
      if (items.length === 0) {
        results.innerHTML = '<div class="search-empty">No results found</div>';
      } else {
        results.innerHTML = items.slice(0, 8).map(item => {
          const title = item.title || item.name || 'Untitled';
          const type = item.media_type;
          const year = (item.release_date || item.first_air_date || '').slice(0, 4);
          const poster = type === 'person'
            ? IMG.profile(item.profile_path, 'w185')
            : IMG.poster(item.poster_path, 'w92');
          const route = type === 'movie' ? `/movie/${item.id}` : (type === 'tv' ? `/show/${item.id}` : `/person/${item.id}`);
          const meta = type === 'person'
            ? `<span class="badge badge--person">${type}</span>${item.known_for_department ? ` ${escapeHtml(item.known_for_department)}` : ''}`
            : `<span class="badge badge--${type}">${type}</span>${year ? ` ${escapeHtml(year)}` : ''}`;
          return `<a href="#${route}" class="search-result">
            ${poster ? `<img src="${poster}" class="search-result__poster" loading="lazy">` : '<div class="search-result__poster no-poster">?</div>'}
            <div>
              <div class="search-result__title">${escapeHtml(title)}</div>
              <div class="search-result__meta">${meta}</div>
            </div>
          </a>`;
        }).join('');
      }
      results.style.display = 'block';
    } catch (e) { console.error('Search error', e); }
  }, 300);

  input.addEventListener('input', () => doSearch(input.value.trim()));
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-container')) results.style.display = 'none';
  });
}
