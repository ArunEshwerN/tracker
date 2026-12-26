/* Motion helpers — everything that makes the page feel alive.
   All of it degrades to "no animation" under prefers-reduced-motion. */

import { onCleanup } from '../core/lifecycle.js';

export const reduced = () =>
  document.documentElement.dataset.motion === 'reduced'
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let revealObserver = null;

/**
 * Reveals [data-reveal] elements as they scroll in, staggering siblings
 * so a rail of posters cascades rather than popping in all at once.
 */
export function initReveal(root = document) {
  const targets = root.querySelectorAll('[data-reveal]:not(.is-in)');
  if (targets.length === 0) return;

  if (reduced()) {
    targets.forEach(el => el.classList.add('is-in'));
    return;
  }

  if (!revealObserver) {
    revealObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        revealObserver?.unobserve(entry.target);
      }
    }, { rootMargin: '240px 0px -4% 0px', threshold: 0.02 });
    onCleanup(() => {
      revealObserver?.disconnect();
      revealObserver = null;
    });
  }

  const groups = new Map();

  targets.forEach(el => {
    const parent = el.parentElement;
    const index = groups.get(parent) ?? 0;
    groups.set(parent, index + 1);
    el.style.setProperty('--reveal-delay', `${Math.min(index, 6) * 24}ms`);
    revealObserver.observe(el);
  });
}

/** Adds hover arrows + keyboard scrolling to horizontal rails. */
export function initRails(root = document) {
  root.querySelectorAll('.rail-wrap:not([data-rail-bound])').forEach(wrap => {
    wrap.dataset.railBound = '1';

    const rail = wrap.querySelector('.rail');
    if (!rail) return;

    const prev = wrap.querySelector('.rail-nav--prev');
    const next = wrap.querySelector('.rail-nav--next');
    if (!prev || !next) return;

    const sync = () => {
      const hasOverflow = rail.scrollWidth > rail.clientWidth + 4;
      wrap.classList.toggle('is-scrollable', hasOverflow);
      const max = rail.scrollWidth - rail.clientWidth - 4;
      prev.disabled = rail.scrollLeft <= 4;
      next.disabled = rail.scrollLeft >= max;
    };

    const page = direction => {
      rail.scrollBy({
        left: direction * Math.max(rail.clientWidth * 0.82, 260),
        behavior: reduced() ? 'auto' : 'smooth',
      });
    };

    prev.addEventListener('click', () => page(-1));
    next.addEventListener('click', () => page(1));
    rail.addEventListener('scroll', sync, { passive: true });
    const observer = new ResizeObserver(sync);
    observer.observe(rail);
    onCleanup(() => observer.disconnect());
    sync();
  });
}

/** Rotating featured hero used on the dashboard. */
export function initMarquee(root = document) {
  const marquee = root.querySelector('[data-marquee]:not([data-marquee-bound])');
  if (!marquee) return;
  marquee.dataset.marqueeBound = '1';

  const slides = [...marquee.querySelectorAll('.marquee__slide')];
  const dots = [...marquee.querySelectorAll('.marquee__dot')];
  const panes = [...marquee.querySelectorAll('[data-marquee-pane]')];
  if (slides.length < 2) return;

  let index = 0;
  let timer = null;

  const show = next => {
    index = (next + slides.length) % slides.length;
    slides.forEach((el, i) => el.classList.toggle('is-live', i === index));
    dots.forEach((el, i) => el.classList.toggle('is-live', i === index));
    panes.forEach((el, i) => {
      const live = i === index;
      el.hidden = !live;
      if (live) { el.classList.remove('anim-rise'); void el.offsetWidth; el.classList.add('anim-rise'); }
    });
  };

  const start = () => {
    stop();
    if (reduced()) return;
    timer = setInterval(() => show(index + 1), 7200);
  };

  const stop = () => { if (timer) clearInterval(timer); timer = null; };

  dots.forEach((dot, i) => dot.addEventListener('click', () => { show(i); start(); }));
  marquee.addEventListener('pointerenter', stop);
  marquee.addEventListener('pointerleave', start);
  marquee.addEventListener('focusin', stop);
  onCleanup(stop);

  show(0);
  start();
}

/** Runs every enhancer over a freshly rendered subtree. */
export function enhance(root = document) {
  initReveal(root);
  initRails(root);
  initMarquee(root);
}
