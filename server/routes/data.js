import fs from 'node:fs';
import path from 'node:path';

import {
  methodNotAllowed,
  readRequestBody,
  route,
  sendJson,
  writeFileSafely,
} from '../lib/http.js';

/**
 * Core tracker snapshot.
 *
 * GET  /api/data  -> the saved snapshot (or the previous one as a fallback)
 * POST /api/data  -> replace the snapshot, keeping one generation of backup
 */
export function mountData(server, { dataDir }) {
  const dataFile = path.join(dataDir, 'tracker-data.json');
  const previousDataFile = path.join(dataDir, 'tracker-data.previous.json');

  server.middlewares.use('/api/data', route(async (req, res) => {
    if (req.method === 'GET') {
      const sourceFile = fs.existsSync(dataFile)
        ? dataFile
        : previousDataFile;

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');

      if (!fs.existsSync(sourceFile)) {
        res.end('null');
        return;
      }

      res.end(fs.readFileSync(sourceFile, 'utf8'));
      return;
    }

    if (req.method === 'POST') {
      const body = await readRequestBody(req);
      let parsed;

      try {
        parsed = JSON.parse(body.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON' });
        return;
      }

      if (!parsed || typeof parsed !== 'object' || !parsed.version) {
        sendJson(res, 400, { error: 'Invalid WHU data snapshot' });
        return;
      }

      const normalized = JSON.stringify(parsed);
      writeFileSafely(dataFile, normalized, previousDataFile);

      sendJson(res, 200, {
        ok: true,
        size: Buffer.byteLength(normalized),
      });
      return;
    }

    methodNotAllowed(res, 'GET, POST');
  }));
}
