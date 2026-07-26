import fs from 'node:fs';
import path from 'node:path';

import {
  getMountedPath,
  readJsonBody,
  route,
  sendJson,
  writeFileSafely,
} from '../lib/http.js';

const TRAKT_BASE = 'https://api.trakt.tv';

/**
 * Trakt lives behind a local proxy for two reasons:
 *
 *  1. api.trakt.tv does not send permissive CORS headers for authenticated
 *     calls, so the browser cannot talk to it directly.
 *  2. The OAuth client secret and refresh token never need to reach the page.
 */
export function mountTrakt(server, { dataDir }) {
  const authFile = path.join(dataDir, 'trakt-auth.json');

  function readAuth() {
    if (!fs.existsSync(authFile)) return {};

    try {
      return JSON.parse(fs.readFileSync(authFile, 'utf8')) || {};
    } catch {
      return {};
    }
  }

  function writeAuth(next) {
    writeFileSafely(authFile, JSON.stringify(next, null, 2));
    return next;
  }

  function publicStatus(auth) {
    const expiresAt = auth.createdAt && auth.expiresIn
      ? (auth.createdAt + auth.expiresIn) * 1000
      : null;

    return {
      configured: Boolean(auth.clientId && auth.clientSecret),
      connected: Boolean(auth.accessToken),
      username: auth.username || null,
      slug: auth.slug || null,
      expiresAt,
      lastSyncAt: auth.lastSyncAt || null,
      autoSync: auth.autoSync !== false,
    };
  }

  async function traktFetch(endpoint, options = {}, auth = readAuth()) {
    const headers = {
      'Content-Type': 'application/json',
      'trakt-api-version': '2',
      'trakt-api-key': auth.clientId || '',
      ...(options.headers || {}),
    };

    if (auth.accessToken && !options.anonymous) {
      headers.Authorization = `Bearer ${auth.accessToken}`;
    }

    return fetch(`${TRAKT_BASE}${endpoint}`, {
      method: options.method || 'GET',
      headers,
      body: options.body,
    });
  }

  /** Refreshes the access token when Trakt reports it as expired. */
  async function refreshToken() {
    const auth = readAuth();
    if (!auth.refreshToken) return null;

    const response = await fetch(`${TRAKT_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: auth.refreshToken,
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
        redirect_uri: 'urn:ietf:wg:oauth:2.0:oob',
        grant_type: 'refresh_token',
      }),
    });

    if (!response.ok) return null;

    const token = await response.json();

    return writeAuth({
      ...auth,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresIn: token.expires_in,
      createdAt: token.created_at,
    });
  }

  /* ---------- configuration & status ---------- */

  server.middlewares.use('/api/trakt/config', route(async (req, res) => {
    if (req.method === 'GET') {
      sendJson(res, 200, publicStatus(readAuth()));
      return;
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req) || {};
      const auth = readAuth();

      const next = { ...auth };
      if (typeof body.clientId === 'string') next.clientId = body.clientId.trim();
      if (typeof body.clientSecret === 'string') next.clientSecret = body.clientSecret.trim();
      if (typeof body.autoSync === 'boolean') next.autoSync = body.autoSync;
      if (typeof body.lastSyncAt === 'string') next.lastSyncAt = body.lastSyncAt;

      sendJson(res, 200, publicStatus(writeAuth(next)));
      return;
    }

    if (req.method === 'DELETE') {
      writeAuth({});
      sendJson(res, 200, publicStatus({}));
      return;
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    sendJson(res, 405, { error: 'Method not allowed' });
  }));

  /* ---------- device authorisation ---------- */

  server.middlewares.use('/api/trakt/device/code', route(async (req, res) => {
    const auth = readAuth();

    if (!auth.clientId) {
      sendJson(res, 400, { error: 'Add your Trakt client ID first' });
      return;
    }

    const response = await fetch(`${TRAKT_BASE}/oauth/device/code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: auth.clientId }),
    });

    const payload = await response.json().catch(() => null);
    sendJson(res, response.ok ? 200 : response.status, payload || { error: 'Trakt did not respond' });
  }));

  server.middlewares.use('/api/trakt/device/token', route(async (req, res) => {
    const auth = readAuth();
    const body = await readJsonBody(req) || {};

    if (!auth.clientId || !auth.clientSecret) {
      sendJson(res, 400, { error: 'Add your Trakt client ID and secret first' });
      return;
    }

    const response = await fetch(`${TRAKT_BASE}/oauth/device/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: body.code,
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
      }),
    });

    if (response.status !== 200) {
      // 400 = still pending, 404 = invalid, 409 = already used,
      // 410 = expired, 418 = denied, 429 = polling too fast.
      sendJson(res, 200, { pending: true, status: response.status });
      return;
    }

    const token = await response.json();

    const nextAuth = writeAuth({
      ...auth,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresIn: token.expires_in,
      createdAt: token.created_at,
    });

    // Resolve the account name so the UI can show who is connected.
    try {
      const profile = await traktFetch('/users/me', {}, nextAuth);

      if (profile.ok) {
        const user = await profile.json();
        writeAuth({
          ...nextAuth,
          username: user.username || user.name || null,
          slug: user.ids?.slug || null,
        });
      }
    } catch {
      // A missing display name does not break syncing.
    }

    sendJson(res, 200, { ok: true, ...publicStatus(readAuth()) });
  }));

  /* ---------- authenticated API proxy ---------- */

  server.middlewares.use('/api/trakt/call', route(async (req, res) => {
    const auth = readAuth();

    if (!auth.accessToken) {
      sendJson(res, 401, { error: 'Trakt is not connected' });
      return;
    }

    const endpoint = `/${getMountedPath(req, '/api/trakt/call')}`;
    const query = new URL(req.url || '/', 'http://127.0.0.1').search;

    if (!/^\/[A-Za-z0-9/_.-]*$/.test(endpoint)) {
      sendJson(res, 400, { error: 'Invalid Trakt endpoint' });
      return;
    }

    const method = req.method === 'GET' || req.method === 'HEAD' ? 'GET' : req.method;
    const rawBody = method === 'GET' ? undefined : JSON.stringify(await readJsonBody(req) ?? {});

    let response = await traktFetch(`${endpoint}${query}`, { method, body: rawBody });

    if (response.status === 401) {
      const refreshed = await refreshToken();

      if (refreshed) {
        response = await traktFetch(`${endpoint}${query}`, { method, body: rawBody }, refreshed);
      }
    }

    const text = await response.text();
    const pagination = {
      page: response.headers.get('x-pagination-page'),
      pageCount: response.headers.get('x-pagination-page-count'),
      itemCount: response.headers.get('x-pagination-item-count'),
    };

    res.statusCode = response.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Trakt-Pagination', JSON.stringify(pagination));
    res.end(text || 'null');
  }));
}
