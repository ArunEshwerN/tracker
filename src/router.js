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
  if (getCurrentPath() === path) {
    return handleRoute({ preserveScroll: true });
  }
  window.location.hash = path;
}

export function getCurrentPath() {
  return window.location.hash.slice(1) || '/';
}

export function init() {
  window.addEventListener('hashchange', handleRoute);
  handleRoute();
}

export async function refreshRoute(options = {}) {
  await handleRoute(options);
}

async function handleRoute(options = {}) {
  const preserveScroll = options.preserveScroll === true;
  const scrollY = window.scrollY;
  const path = getCurrentPath();
  for (const route of routes) {
    const match = path.match(route.pattern);
    if (match) {
      const params = {};
      route.paramNames.forEach((name, i) => { params[name] = decodeURIComponent(match[i + 1]); });
      await route.handler(params);
      window.scrollTo(0, preserveScroll ? scrollY : 0);
      return;
    }
  }
  navigate('/');
}
