const THEME_STORAGE_KEY = 'whu_theme';
const VALID_THEMES = new Set(['light', 'dark']);

let storageListenerBound = false;

function normalizeTheme(theme) {
  return VALID_THEMES.has(theme) ? theme : 'light';
}

function readStoredTheme() {
  try {
    return normalizeTheme(
      localStorage.getItem(THEME_STORAGE_KEY)
    );
  } catch {
    return 'light';
  }
}

function updateThemeMeta(theme) {
  const meta = document.querySelector(
    'meta[name="theme-color"]'
  );

  if (!meta) return;

  meta.setAttribute(
    'content',
    theme === 'dark'
      ? '#090b10'
      : '#f6f7fb'
  );
}

function syncThemeButton() {
  const button = document.getElementById('theme-toggle');
  if (!button) return;

  const theme = getTheme();
  const switchingToDark = theme === 'light';

  const icon = button.querySelector(
    '.theme-toggle__icon'
  );

  const label = button.querySelector(
    '.theme-toggle__label'
  );

  if (icon) {
    icon.textContent = switchingToDark ? '☾' : '☀';
  }

  if (label) {
    label.textContent = switchingToDark
      ? 'Dark'
      : 'Light';
  }

  const accessibleLabel = switchingToDark
    ? 'Switch to dark theme'
    : 'Switch to light theme';

  button.setAttribute('aria-label', accessibleLabel);
  button.setAttribute('title', accessibleLabel);
  button.setAttribute('aria-pressed', String(theme === 'dark'));
}

export function getTheme() {
  return normalizeTheme(
    document.documentElement.dataset.theme
  );
}

export function applyTheme(
  requestedTheme,
  { persist = false } = {}
) {
  const theme = normalizeTheme(requestedTheme);

  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;

  updateThemeMeta(theme);
  syncThemeButton();

  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Theme still works for the current page if storage is unavailable.
    }
  }

  return theme;
}

export function initTheme() {
  applyTheme(readStoredTheme());

  if (!storageListenerBound) {
    storageListenerBound = true;

    window.addEventListener('storage', event => {
      if (event.key !== THEME_STORAGE_KEY) return;
      applyTheme(event.newValue || 'light');
    });
  }
}

export function initThemeToggle() {
  const button = document.getElementById('theme-toggle');

  if (!button || button.dataset.themeBound === 'true') {
    return;
  }

  button.dataset.themeBound = 'true';
  syncThemeButton();

  button.addEventListener('click', () => {
    const nextTheme = getTheme() === 'dark'
      ? 'light'
      : 'dark';

    applyTheme(nextTheme, { persist: true });
  });
}
