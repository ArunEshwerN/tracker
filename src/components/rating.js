export function renderRating(current, { onChange, id = 'rating' } = {}) {
  return `<div class="rating-selector" id="${id}">
    ${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
      `<button class="rating-selector__btn ${current === n ? 'active' : ''}" data-val="${n}">${n}</button>`
    ).join('')}
  </div>`;
}

export function initRating(containerId, callback) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-val]');
    if (!btn) return;
    const val = parseInt(btn.dataset.val);
    el.querySelectorAll('.rating-selector__btn').forEach(b => b.classList.toggle('active', parseInt(b.dataset.val) === val));
    if (callback) callback(val);
  });
}

export function ratingDisplay(val) {
  if (!val) return '<span class="text-muted">—</span>';
  return `<span style="color:var(--yellow)">★ ${val}</span>`;
}
