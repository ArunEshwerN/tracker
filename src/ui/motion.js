/* Motion helpers — everything that makes the page feel alive.
   All of it degrades to "no animation" under prefers-reduced-motion. */

const reduced = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
        revealObserver.unobserve(entry.target);
      }
    }, { rootMargin: '240px 0px -4% 0px', threshold: 0.02 });
  }

  const groups = new Map();

  targets.forEach(el => {
    const parent = el.parentElement;
    const index = groups.get(parent) ?? 0;
    groups.set(parent, index + 1);
    el.style.setProperty('--reveal-delay', `${Math.min(index, 12) * 45}ms`);
    revealObserver.observe(el);
  });
}

/** Pointer-tracked 3D tilt for poster cards. */
export function initTilt(root = document) {
  if (reduced() || window.matchMedia('(pointer: coarse)').matches) return;

  root.querySelectorAll('[data-tilt]:not([data-tilt-bound])').forEach(card => {
    card.dataset.tiltBound = '1';
    card.classList.add('card--tilted');

    const strength = Number(card.dataset.tilt) || 8;

    const move = event => {
      const rect = card.getBoundingClientRect();
      const px = (event.clientX - rect.left) / rect.width - 0.5;
      const py = (event.clientY - rect.top) / rect.height - 0.5;

      card.style.transform =
        `perspective(900px) rotateX(${(-py * strength).toFixed(2)}deg) ` +
        `rotateY(${(px * strength).toFixed(2)}deg) translateY(-8px) scale(1.02)`;
    };

    const reset = () => { card.style.transform = ''; };

    card.addEventListener('pointermove', move);
    card.addEventListener('pointerleave', reset);
    card.addEventListener('blur', reset);
  });
}

/** Animates [data-count] numbers up from zero when first seen. */
export function initCounters(root = document) {
  const nodes = root.querySelectorAll('[data-count]:not([data-counted])');
  if (nodes.length === 0) return;

  const run = el => {
    el.dataset.counted = '1';

    const target = Number(el.dataset.count);
    if (!Number.isFinite(target)) return;

    const decimals = Number(el.dataset.countDecimals) || 0;
    const prefix = el.dataset.countPrefix || '';
    const suffix = el.dataset.countSuffix || '';
    const format = value =>
      `${prefix}${value.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}${suffix}`;

    if (reduced()) { el.textContent = format(target); return; }

    const duration = Math.min(1100, 380 + Math.abs(target) * 1.4);
    const start = performance.now();

    const step = now => {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = format(target * eased);
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = format(target);
    };

    requestAnimationFrame(step);
  };

  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      run(entry.target);
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.3 });

  nodes.forEach(el => observer.observe(el));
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
    new ResizeObserver(sync).observe(rail);
    sync();
  });
}

/** Slow parallax drift on hero backdrops while scrolling. */
export function initParallax(root = document) {
  const layers = [...root.querySelectorAll('[data-parallax]')];
  if (layers.length === 0 || reduced()) return;

  let ticking = false;

  const update = () => {
    ticking = false;
    const y = window.scrollY;

    for (const layer of layers) {
      const rate = Number(layer.dataset.parallax) || 0.22;
      layer.style.transform = `translate3d(0, ${(y * rate).toFixed(1)}px, 0)`;
    }
  };

  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  update();
}

/** Rotating backdrop marquee used on the dashboard. */
export function initMarquee(root = document) {
  const marquee = root.querySelector('[data-marquee]');
  if (!marquee) return;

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

  show(0);
  start();
}

/** Runs every enhancer over a freshly rendered subtree. */
export function enhance(root = document) {
  initReveal(root);
  initTilt(root);
  initCounters(root);
  initRails(root);
  initParallax(root);
  initMarquee(root);
}
