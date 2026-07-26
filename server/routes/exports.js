import fs from 'node:fs';
import path from 'node:path';

import {
  getMountedPath,
  readJsonBody,
  route,
  sendJson,
  writeFileSafely,
} from '../lib/http.js';

const SAFE_NAME = /^[A-Za-z0-9._-]{1,80}\.(csv|txt|json)$/;

/**
 * Generated sync files for services without a public write API.
 *
 * Letterboxd and IMDb both accept file uploads but offer no way to push
 * watches programmatically, so WHU keeps ready-to-upload files on disk and
 * refreshes them whenever a sync runs.
 *
 * GET  /api/exports              -> list generated files
 * POST /api/exports              -> write a batch of files
 * GET  /api/exports/<name>       -> download one file
 */
export function mountExports(server, { exportsDir }) {
  server.middlewares.use('/api/exports', route(async (req, res) => {
    const name = getMountedPath(req, '/api/exports');

    if (!name && req.method === 'GET') {
      fs.mkdirSync(exportsDir, { recursive: true });

      const files = fs.readdirSync(exportsDir)
        .filter(file => SAFE_NAME.test(file))
        .map(file => {
          const stats = fs.statSync(path.join(exportsDir, file));
          return {
            name: file,
            bytes: stats.size,
            updatedAt: stats.mtime.toISOString(),
            url: `/api/exports/${file}`,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));

      sendJson(res, 200, { directory: exportsDir, files });
      return;
    }

    if (!name && req.method === 'POST') {
      const body = await readJsonBody(req) || {};
      const files = Array.isArray(body.files) ? body.files : [];
      const written = [];

      for (const file of files) {
        if (!SAFE_NAME.test(String(file?.name || ''))) continue;
        if (typeof file.content !== 'string') continue;

        writeFileSafely(path.join(exportsDir, file.name), file.content);
        written.push(file.name);
      }

      sendJson(res, 200, { ok: true, written, directory: exportsDir });
      return;
    }

    if (name && req.method === 'GET') {
      if (!SAFE_NAME.test(name)) {
        sendJson(res, 400, { error: 'Invalid export name' });
        return;
      }

      const file = path.join(exportsDir, name);

      if (!fs.existsSync(file)) {
        sendJson(res, 404, { error: 'Export not found' });
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', name.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.end(fs.readFileSync(file));
      return;
    }

    res.setHeader('Allow', 'GET, POST');
    sendJson(res, 405, { error: 'Method not allowed' });
  }));
}
