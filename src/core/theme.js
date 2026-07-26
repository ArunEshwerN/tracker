const STORAGE_KEY = 'whu_theme';
const THEMES = new Set(['light', 'dark']);

let listenersBound = false;

function normalize(theme) {
  return THEMES.has(theme) ? theme : null;
}

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function stored() {
  try {
    return normalize(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function paintMeta(theme) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#07080c' : '#f4f2ef');
}

export function getTheme() {
  return normalize(document.documentElement.dataset.theme) || 'dark';
}

export function applyTheme(requested, { persist = false } = {}) {
  const theme = normalize(requested) || systemTheme();

  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  paintMeta(theme);

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // The theme still applies for this session without storage.
    }
  }

  window.dispatchEvent(new CustomEvent('whu:theme', { detail: { theme } }));
  return theme;
}

export function toggleTheme() {
  return applyTheme(getTheme() === 'dark' ? 'light' : 'dark', { persist: true });
}

export function initTheme() {
  applyTheme(stored() || systemTheme());

  if (listenersBound) return;
  listenersBound = true;

  // Follow the OS only while the user has not made an explicit choice.
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => {
    if (!stored()) applyTheme(systemTheme());
  });

  // Keep multiple tabs in step.
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY) return;
    applyTheme(event.newValue || systemTheme());
  });
}
