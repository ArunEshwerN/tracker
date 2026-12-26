/* Trakt client.

   All traffic goes through WHU's local proxy (/api/trakt/*) because
   api.trakt.tv does not allow authenticated browser calls, and because the
   OAuth secret and refresh token should never reach the page. */

export async function getStatus() {
  try {
    const response = await fetch('/api/trakt/config');
    if (!response.ok) return { configured: false, connected: false };
    return await response.json();
  } catch {
    return { configured: false, connected: false, offline: true };
  }
}

export async function saveConfig(patch) {
  const response = await fetch('/api/trakt/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });

  if (!response.ok) throw new Error('Could not save the Trakt configuration');
  return response.json();
}

export async function disconnect() {
  const response = await fetch('/api/trakt/config', { method: 'DELETE' });
  if (!response.ok) throw new Error('Could not disconnect Trakt');
}

export async function requestDeviceCode() {
  const response = await fetch('/api/trakt/device/code', { method: 'POST' });
  const payload = await response.json();

  if (!response.ok) throw new Error(payload?.error || 'Trakt refused the request');
  return payload;
}

/**
 * Polls Trakt until the user approves the device code.
 * `onTick(secondsLeft)` lets the UI show a countdown.
 */
export async function awaitDeviceApproval(device, { onTick, signal } = {}) {
  const interval = Math.max(Number(device.interval) || 5, 5) * 1000;
  const deadline = Date.now() + (Number(device.expires_in) || 600) * 1000;

  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('Cancelled');

    await new Promise(resolve => setTimeout(resolve, interval));
    onTick?.(Math.max(0, Math.round((deadline - Date.now()) / 1000)));

    const response = await fetch('/api/trakt/device/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: device.device_code }),
    });

    const payload = await response.json().catch(() => ({}));

    if (payload.ok) return payload;

    // 404 invalid · 409 already used · 410 expired · 418 denied
    if ([404, 409, 410, 418].includes(payload.status)) {
      throw new Error(
        payload.status === 418 ? 'You denied the request on Trakt'
          : payload.status === 410 ? 'The code expired — start again'
          : 'Trakt rejected the code'
      );
    }
  }

  throw new Error('Timed out waiting for Trakt approval');
}

/** Authenticated Trakt call, proxied. */
export async function call(path, { method = 'GET', body, query } = {}) {
  const search = query ? `?${new URLSearchParams(query)}` : '';

  const response = await fetch(`/api/trakt/call/${path}${search}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401) throw new Error('Trakt is not connected');

  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;

  if (!response.ok) {
    throw new Error(payload?.error || `Trakt responded ${response.status}`);
  }

  return payload;
}

/** Walks a paginated Trakt collection to the end (capped for safety). */
export async function callAll(path, { limit = 200, maxPages = 40 } = {}) {
  const out = [];

  for (let page = 1; page <= maxPages; page++) {
    const batch = await call(path, { query: { page, limit } });
    if (!Array.isArray(batch) || batch.length === 0) break;

    out.push(...batch);
    if (batch.length < limit) break;
  }

  return out;
}

/* ==================== SHAPES ==================== */

export function movieEntry(tmdbId, extra = {}) {
  return { ids: { tmdb: Number(tmdbId) }, ...extra };
}

/**
 * Trakt accepts episodes nested under their show, which is the only form
 * that works reliably when WHU knows the show's TMDB id but not the
 * episode's own.
 */
export function nestEpisodes(rows) {
  const shows = new Map();

  for (const row of rows) {
    const showId = Number(row.showTmdbId);
    if (!Number.isFinite(showId) || showId <= 0) continue;

    if (!shows.has(showId)) shows.set(showId, { ids: { tmdb: showId }, seasons: new Map() });

    const show = shows.get(showId);
    const seasonNumber = Number(row.seasonNumber);
    if (!Number.isFinite(seasonNumber)) continue;

    if (!show.seasons.has(seasonNumber)) show.seasons.set(seasonNumber, []);

    show.seasons.get(seasonNumber).push({
      number: Number(row.episodeNumber),
      ...(row.watched_at ? { watched_at: row.watched_at } : {}),
      ...(row.rating ? { rating: row.rating, rated_at: row.rated_at } : {}),
    });
  }

  return [...shows.values()].map(show => ({
    ids: show.ids,
    seasons: [...show.seasons.entries()].map(([number, episodes]) => ({ number, episodes })),
  }));
}
