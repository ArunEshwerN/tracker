import fs from 'node:fs';
import path from 'node:path';

import {
  getMountedPath,
  methodNotAllowed,
  readJsonBody,
  route,
  sendJson,
  writeFileSafely,
} from '../lib/http.js';

function isValidCacheKey(key) {
  return /^(movie|tv|person)_\d+$/.test(key);
}

function isValidCacheEntry(entry, expectedKey = null) {
  return Boolean(
    entry &&
    typeof entry === 'object' &&
    isValidCacheKey(entry.key) &&
    (!expectedKey || entry.key === expectedKey) &&
    entry.data &&
    typeof entry.data === 'object'
  );
}

/**
 * Persistent TMDB metadata cache on disk.
 *
 * GET  /api/cache             -> key index
 * POST /api/cache             -> bulk migration from IndexedDB
 * GET  /api/cache/movie_123   -> one record
 * POST /api/cache/movie_123   -> save one record
 */
export function mountCache(server, { metadataDir }) {
  server.middlewares.use('/api/cache', route(async (req, res) => {
    const cacheKey = getMountedPath(req, '/api/cache');

    if (!cacheKey && req.method === 'GET') {
      fs.mkdirSync(metadataDir, { recursive: true });

      const keys = fs.readdirSync(metadataDir)
        .filter(file => file.endsWith('.json'))
        .map(file => file.slice(0, -5))
        .filter(isValidCacheKey);

      sendJson(res, 200, { count: keys.length, keys });
      return;
    }

    if (!cacheKey && req.method === 'POST') {
      const parsed = await readJsonBody(req);
      const entries = Array.isArray(parsed) ? parsed : parsed?.entries;

      if (!Array.isArray(entries)) {
        sendJson(res, 400, { error: 'Expected an array of cache entries' });
        return;
      }

      let written = 0;

      for (const entry of entries) {
        if (!isValidCacheEntry(entry)) continue;

        writeFileSafely(
          path.join(metadataDir, `${entry.key}.json`),
          JSON.stringify(entry)
        );

        written++;
      }

      sendJson(res, 200, { ok: true, written });
      return;
    }

    if (!isValidCacheKey(cacheKey)) {
      sendJson(res, 400, { error: 'Invalid cache key' });
      return;
    }

    const cacheFile = path.join(metadataDir, `${cacheKey}.json`);

    if (req.method === 'GET') {
      if (!fs.existsSync(cacheFile)) {
        sendJson(res, 404, { error: 'Cache entry not found' });
        return;
      }

      const entry = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));

      if (!isValidCacheEntry(entry, cacheKey)) {
        sendJson(res, 500, { error: 'Cache entry is corrupted' });
        return;
      }

      sendJson(res, 200, entry);
      return;
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const entry = await readJsonBody(req);

      if (!isValidCacheEntry(entry, cacheKey)) {
        sendJson(res, 400, { error: 'Invalid cache entry' });
        return;
      }

      writeFileSafely(cacheFile, JSON.stringify(entry));
      sendJson(res, 200, { ok: true });
      return;
    }

    methodNotAllowed(res, 'GET, POST, PUT');
  }));
}
