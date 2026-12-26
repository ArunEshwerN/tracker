const routes = [];
const SCROLL_STORAGE_KEY = 'whu:scroll-positions';
const scrollPositions = loadScrollPositions();
let activeKey = null;
let keySeq = Date.now();
let persistTimer = null;

function flushScrollPositions() {
  clearTimeout(persistTimer);
  persistTimer = null;
  try {
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(Object.fromEntries(scrollPositions)));
  } catch {
    // Ignore storage quota errors.
  }
}

function loadScrollPositions() {
  try {
    const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    return raw ? new Map(Object.entries(JSON.parse(raw))) : new Map();
  } catch {
    return new Map();
  }
}

function saveScrollPosition(key, y, immediate = false) {
  if (!key) return;
  scrollPositions.set(key, y);
  // Keep only the most recent 60 entries in sessionStorage.
  if (scrollPositions.size > 60) {
    const oldest = scrollPositions.keys().next().value;
    scrollPositions.delete(oldest);
  }
  if (immediate) {
    flushScrollPositions();
    return;
  }
  if (persistTimer) return;
  persistTimer = setTimeout(flushScrollPositions, 180);
}

function nextScrollKey() {
  keySeq += 1;
  return `whu-${keySeq}`;
}

export function addRoute(path, handler) {
  const paramNames = [];

  const pattern = path.replace(/:([^/]+)/g, (_, name) => {
    paramNames.push(name);
    return '([^/]+)';
  });

  routes.push({ pattern: new RegExp(`^${pattern}$`), paramNames, handler });
}

export function navigate(path) {
  if (getCurrentHash() === path) {
    return handleRoute({ preserveScroll: true });
  }

  window.location.hash = path;
}

/** The raw hash, query string included. */
export function getCurrentHash() {
  return window.location.hash.slice(1) || '/';
}

/** Just the path — what routes are matched against. */
export function getCurrentPath() {
  return getCurrentHash().split('?')[0] || '/';
}

/** Query parameters from the hash, as a plain object. */
export function getQuery() {
  const [, search = ''] = getCurrentHash().split('?');
  return Object.fromEntries(new URLSearchParams(search));
}

export function init() {
  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }

  if (!window.history.state?.whuKey) {
    window.history.replaceState({ ...(window.history.state || {}), whuKey: nextScrollKey() }, '');
  }
  activeKey = window.history.state.whuKey;

  window.addEventListener('scroll', () => {
    if (activeKey) saveScrollPosition(activeKey, window.scrollY);
  }, { passive: true });
  window.addEventListener('pagehide', flushScrollPositions);

  window.addEventListener('hashchange', () => handleRoute());
  handleRoute({ initial: true });
}

export async function refreshRoute(options = {}) {
  await handleRoute(options);
}

async function handleRoute(options = {}) {
  const preserveScroll = options.preserveScroll === true;
  const currentScrollY = window.scrollY;

  if (activeKey && !options.initial) {
    saveScrollPosition(activeKey, currentScrollY, true);
  }

  let targetY = 0;
  if (preserveScroll) {
    targetY = currentScrollY;
  } else if (window.history.state?.whuKey) {
    activeKey = window.history.state.whuKey;
    targetY = scrollPositions.get(activeKey) ?? 0;
  } else {
    activeKey = nextScrollKey();
    window.history.replaceState({ ...(window.history.state || {}), whuKey: activeKey }, '');
    saveScrollPosition(activeKey, 0);
    targetY = 0;
  }

  const path = getCurrentPath();
  const query = getQuery();

  for (const route of routes) {
    const match = path.match(route.pattern);
    if (!match) continue;

    const params = { ...query };
    route.paramNames.forEach((name, index) => {
      params[name] = decodeURIComponent(match[index + 1]);
    });

    await route.handler(params);
    window.scrollTo({ top: targetY, behavior: 'instant' });
    if (targetY > 0) {
      requestAnimationFrame(() => window.scrollTo({ top: targetY, behavior: 'instant' }));
    }
    return;
  }

  navigate('/');
}
