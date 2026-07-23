import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_JSON_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

function sendJson(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(value));
}

function readRequestBody(req, maxBytes = MAX_JSON_BYTES) {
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

function writeFileSafely(filePath, contents, backupPath = null) {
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

function getMountedPath(req, prefix) {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let pathname = url.pathname;

  // Depending on Connect/Vite, the mounted prefix may already be removed.
  if (pathname.startsWith(prefix)) {
    pathname = pathname.slice(prefix.length);
  }

  return decodeURIComponent(pathname)
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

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

function getImageExtension(imagePath) {
  const extension = path.extname(imagePath).toLowerCase();

  if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)) {
    return extension;
  }

  return '.jpg';
}

function getImageContentType(imagePath) {
  const extension = getImageExtension(imagePath);

  if (extension === '.png') return 'image/png';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.gif') return 'image/gif';
  return 'image/jpeg';
}

function validateTmdbImagePath(imagePath) {
  return Boolean(
    imagePath &&
    imagePath.length <= 512 &&
    imagePath.startsWith('/') &&
    !imagePath.includes('..') &&
    /^\/[A-Za-z0-9._/-]+$/.test(imagePath)
  );
}

function validateTmdbImageSize(size) {
  if (size === 'original') return true;

  const match = String(size || '').match(/^([wh])(\d{2,4})$/);
  if (!match) return false;

  const pixels = Number(match[2]);
  return pixels >= 32 && pixels <= 2000;
}

const FALLBACK_IMAGE = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#191d27"/>
        <stop offset="1" stop-color="#0b0d12"/>
      </linearGradient>
    </defs>
    <rect width="600" height="900" fill="url(#bg)"/>
    <circle cx="300" cy="390" r="72" fill="none" stroke="#424b5e" stroke-width="12"/>
    <path d="M276 350l72 40-72 40z" fill="#747e90"/>
    <text x="300" y="520" text-anchor="middle"
          font-family="Arial,sans-serif" font-size="30" fill="#747e90">
      Artwork unavailable
    </text>
  </svg>
`);

export default function dataSavePlugin() {
  const dataDir = path.resolve(process.cwd(), 'data');
  const dataFile = path.join(dataDir, 'tracker-data.json');
  const previousDataFile = path.join(dataDir, 'tracker-data.previous.json');
  const metadataDir = path.join(dataDir, 'tmdb-metadata');
  const imageDir = path.join(dataDir, 'tmdb-images');

  const imageRequests = new Map();

  async function fetchAndCacheImage(imagePath, size) {
    const cacheKey = `${size}:${imagePath}`;
    const digest = crypto
      .createHash('sha256')
      .update(cacheKey)
      .digest('hex');

    const extension = getImageExtension(imagePath);
    const imageFile = path.join(imageDir, `${digest}${extension}`);

    if (fs.existsSync(imageFile)) {
      return {
        buffer: fs.readFileSync(imageFile),
        contentType: getImageContentType(imagePath),
        cacheState: 'HIT',
      };
    }

    if (imageRequests.has(cacheKey)) {
      return imageRequests.get(cacheKey);
    }

    const request = (async () => {
      const remoteUrl =
        `https://image.tmdb.org/t/p/${encodeURIComponent(size)}${imagePath}`;

      let lastError = null;

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(remoteUrl, {
            headers: {
              Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*',
            },
          });

          if (response.status === 429 || response.status >= 500) {
            await new Promise(resolve =>
              setTimeout(resolve, 600 * (attempt + 1))
            );
            continue;
          }

          if (!response.ok) {
            throw new Error(`TMDB image request failed: ${response.status}`);
          }

          const contentType = response.headers.get('content-type') || '';
          if (!contentType.startsWith('image/')) {
            throw new Error('TMDB returned a non-image response');
          }

          const buffer = Buffer.from(await response.arrayBuffer());

          if (buffer.length > MAX_IMAGE_BYTES) {
            throw new Error('TMDB image is unexpectedly large');
          }

          writeFileSafely(imageFile, buffer);

          return {
            buffer,
            contentType,
            cacheState: 'MISS',
          };
        } catch (error) {
          lastError = error;
        }
      }

      throw lastError || new Error('Unable to download TMDB image');
    })();

    imageRequests.set(cacheKey, request);

    try {
      return await request;
    } finally {
      imageRequests.delete(cacheKey);
    }
  }

  return {
    name: 'tracker-local-storage',

    configureServer(server) {
      /*
       * Health endpoint used by the Windows launcher.
       */
      server.middlewares.use('/api/health', (req, res) => {
        sendJson(res, 200, {
          app: 'whu',
          storage: 'local',
        });
      });
      /*
 * Local shutdown endpoint used by stop-whu.bat.
 *
 * The custom header prevents an ordinary webpage/form from stopping WHU.
 * The Vite server itself is bound only to 127.0.0.1.
 */
server.middlewares.use('/api/shutdown', (req, res) => {
  const command = String(
    req.headers['x-whu-command'] || ''
  ).toLowerCase();

  if (req.method !== 'POST' || command !== 'stop') {
    res.setHeader('Allow', 'POST');

    sendJson(res, 403, {
      error: 'Invalid shutdown request',
    });

    return;
  }

  sendJson(res, 200, {
    ok: true,
    message: 'WHU is shutting down',
  });

  setTimeout(async () => {
    try {
      await server.close();
    } catch {
      // The fallback stop script can still terminate the listener.
    }

    process.exit(0);
  }, 150);
});


      /*
       * Core tracker data:
       * GET  /api/data
       * POST /api/data
       */
      server.middlewares.use('/api/data', (req, res) => {
        void (async () => {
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

            writeFileSafely(
              dataFile,
              normalized,
              previousDataFile
            );

            sendJson(res, 200, {
              ok: true,
              size: Buffer.byteLength(normalized),
            });
            return;
          }

          res.setHeader('Allow', 'GET, POST');
          sendJson(res, 405, { error: 'Method not allowed' });
        })().catch(error => {
          sendJson(res, error.statusCode || 500, {
            error: error.message,
          });
        });
      });

      /*
       * Persistent TMDB metadata:
       *
       * GET  /api/cache             -> key index
       * POST /api/cache             -> bulk cache migration
       * GET  /api/cache/movie_123   -> one record
       * POST /api/cache/movie_123   -> save one record
       */
      server.middlewares.use('/api/cache', (req, res) => {
        void (async () => {
          const cacheKey = getMountedPath(req, '/api/cache');

          if (!cacheKey && req.method === 'GET') {
            fs.mkdirSync(metadataDir, { recursive: true });

            const keys = fs.readdirSync(metadataDir)
              .filter(file => file.endsWith('.json'))
              .map(file => file.slice(0, -5))
              .filter(isValidCacheKey);

            sendJson(res, 200, {
              count: keys.length,
              keys,
            });
            return;
          }

          if (!cacheKey && req.method === 'POST') {
            const body = await readRequestBody(req);
            const parsed = JSON.parse(body.toString('utf8'));
            const entries = Array.isArray(parsed) ? parsed : parsed.entries;

            if (!Array.isArray(entries)) {
              sendJson(res, 400, {
                error: 'Expected an array of cache entries',
              });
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

            sendJson(res, 200, {
              ok: true,
              written,
            });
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
            const body = await readRequestBody(req);
            const entry = JSON.parse(body.toString('utf8'));

            if (!isValidCacheEntry(entry, cacheKey)) {
              sendJson(res, 400, { error: 'Invalid cache entry' });
              return;
            }

            writeFileSafely(cacheFile, JSON.stringify(entry));
            sendJson(res, 200, { ok: true });
            return;
          }

          res.setHeader('Allow', 'GET, POST, PUT');
          sendJson(res, 405, { error: 'Method not allowed' });
        })().catch(error => {
          sendJson(res, error.statusCode || 500, {
            error: error.message,
          });
        });
      });

      /*
       * Persistent image proxy:
       * GET /api/image?path=/tmdb-file.jpg&size=w342
       */
      server.middlewares.use('/api/image', (req, res) => {
        void (async () => {
          if (req.method !== 'GET') {
            res.setHeader('Allow', 'GET');
            sendJson(res, 405, { error: 'Method not allowed' });
            return;
          }

          const url = new URL(req.url || '/', 'http://127.0.0.1');
          const imagePath = url.searchParams.get('path');
          const size = url.searchParams.get('size') || 'w342';

          if (
            !validateTmdbImagePath(imagePath) ||
            !validateTmdbImageSize(size)
          ) {
            sendJson(res, 400, { error: 'Invalid TMDB image request' });
            return;
          }

          try {
            const image = await fetchAndCacheImage(imagePath, size);

            res.statusCode = 200;
            res.setHeader('Content-Type', image.contentType);
            res.setHeader('Content-Length', String(image.buffer.length));
            res.setHeader(
              'Cache-Control',
              'public, max-age=31536000, immutable'
            );
            res.setHeader('X-WHU-Image-Cache', image.cacheState);
            res.end(image.buffer);
          } catch (error) {
            console.warn(
              `[Image cache] ${size}${imagePath}: ${error.message}`
            );

            res.statusCode = 200;
            res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-WHU-Image-Cache', 'FALLBACK');
            res.end(FALLBACK_IMAGE);
          }
        })().catch(error => {
          sendJson(res, 500, { error: error.message });
        });
      });
    },
  };
}
