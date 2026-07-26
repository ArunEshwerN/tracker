import fs from 'node:fs';
import path from 'node:path';

export const MAX_JSON_BYTES = 100 * 1024 * 1024;

export function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

export function readRequestBody(req, maxBytes = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;

    req.on('data', chunk => {
      size += chunk.length;

      if (size > maxBytes) {
        exceeded = true;
        chunks.length = 0;
        return;
      }

      if (!exceeded) chunks.push(chunk);
    });

    req.on('end', () => {
      if (exceeded) {
        const error = new Error('Request body is too large');
        error.statusCode = 413;
        reject(error);
        return;
      }

      resolve(Buffer.concat(chunks));
    });

    req.on('error', reject);
  });
}

export async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  const body = await readRequestBody(req, maxBytes);
  if (body.length === 0) return null;

  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    const error = new Error('Invalid JSON body');
    error.statusCode = 400;
    throw error;
  }
}

export function writeFileSafely(filePath, contents, backupPath = null) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporaryPath, contents);

  if (backupPath && fs.existsSync(filePath)) {
    fs.copyFileSync(filePath, backupPath);
  }

  try {
    fs.renameSync(temporaryPath, filePath);
  } catch {
    // Windows will not always replace an existing file during rename.
    fs.rmSync(filePath, { force: true });
    fs.renameSync(temporaryPath, filePath);
  }
}

/**
 * Returns the request path with the Connect mount prefix removed.
 *
 * Depending on Connect/Vite, the prefix may already have been stripped.
 */
export function getMountedPath(req, prefix) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let pathname = url.pathname;

  if (pathname.startsWith(prefix)) {
    pathname = pathname.slice(prefix.length);
  }

  return decodeURIComponent(pathname)
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

/** Wraps an async Connect handler so rejections become JSON errors. */
export function route(handler) {
  return (req, res) => {
    void Promise.resolve(handler(req, res)).catch(error => {
      sendJson(res, error?.statusCode || 500, {
        error: error?.message || 'Unexpected server error',
      });
    });
  };
}

export function methodNotAllowed(res, allowed) {
  res.setHeader('Allow', allowed);
  sendJson(res, 405, { error: 'Method not allowed' });
}
