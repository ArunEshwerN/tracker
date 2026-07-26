const routes = [];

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
  window.addEventListener('hashchange', () => handleRoute());
  handleRoute();
}

export async function refreshRoute(options = {}) {
  await handleRoute(options);
}

async function handleRoute(options = {}) {
  const preserveScroll = options.preserveScroll === true;
  const scrollY = window.scrollY;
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
    window.scrollTo({ top: preserveScroll ? scrollY : 0, behavior: 'instant' });
    return;
  }

  navigate('/');
}
