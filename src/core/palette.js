/* Pulls a usable accent colour out of a poster.
   Artwork is served from our own /api/image proxy, so the canvas stays
   un-tainted and getImageData works without any CORS dance. */

const memory = new Map();
const STORAGE_KEY = 'whu_palette_v1';

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveStore(store) {
  try {
    const keys = Object.keys(store);

    // Keep the cache small; the newest 400 posters are plenty.
    if (keys.length > 400) {
      for (const key of keys.slice(0, keys.length - 400)) delete store[key];
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // A full quota just means we recompute next time.
  }
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;

  return [h, s, l];
}

function hslToCss(h, s, l) {
  return `hsl(${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
}

/**
 * Returns an `hsl(...)` string that reads well over dark or light chrome,
 * or null when the artwork is unusable (or missing).
 */
export async function accentFromImage(url) {
  if (!url) return null;
  if (memory.has(url)) return memory.get(url);

  const store = loadStore();
  if (store[url]) {
    memory.set(url, store[url]);
    return store[url];
  }

  const colour = await new Promise(resolve => {
    const image = new Image();
    image.decoding = 'async';

    image.onload = () => {
      try {
        const size = 44;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;

        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(image, 0, 0, size, size);

        const { data } = context.getImageData(0, 0, size, size);

        // 24 hue buckets, scored by saturation and mid-range lightness so a
        // black poster border never wins over the one splash of colour.
        const buckets = new Array(24).fill(null).map(() => ({ score: 0, h: 0, s: 0, l: 0, n: 0 }));

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 200) continue;

          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (s < 0.16 || l < 0.12 || l > 0.9) continue;

          const bucket = buckets[Math.min(23, Math.floor(h * 24))];
          const weight = s * (1 - Math.abs(l - 0.52) * 1.5);

          bucket.score += Math.max(weight, 0);
          bucket.h += h;
          bucket.s += s;
          bucket.l += l;
          bucket.n += 1;
        }

        const best = buckets.filter(b => b.n > 6).sort((a, b) => b.score - a.score)[0];
        if (!best) { resolve(null); return; }

        const h = best.h / best.n;
        const s = Math.min(0.86, Math.max(0.5, (best.s / best.n) * 1.35));
        const l = Math.min(0.68, Math.max(0.5, best.l / best.n));

        resolve(hslToCss(h, s, l));
      } catch {
        resolve(null);
      }
    };

    image.onerror = () => resolve(null);
    image.src = url;
  });

  memory.set(url, colour);

  if (colour) {
    store[url] = colour;
    saveStore(store);
  }

  return colour;
}

/**
 * Applies an artwork accent to a scope (defaults to the whole document).
 * Falls back silently to the theme accent when extraction fails.
 */
export async function applyArtAccent(url, scope = document.documentElement) {
  const colour = await accentFromImage(url);

  if (!colour) {
    scope.style.removeProperty('--art');
    scope.style.removeProperty('--art-soft');
    return null;
  }

  scope.style.setProperty('--art', colour);
  scope.style.setProperty('--art-soft', `color-mix(in srgb, ${colour} 16%, transparent)`);
  return colour;
}

export function clearArtAccent(scope = document.documentElement) {
  scope.style.removeProperty('--art');
  scope.style.removeProperty('--art-soft');
}
