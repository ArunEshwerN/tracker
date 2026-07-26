import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { methodNotAllowed, route, sendJson } from '../lib/http.js';

const MAX_IMAGE_BYTES = 40 * 1024 * 1024;

function getImageExtension(imagePath) {
  const extension = path.extname(imagePath).toLowerCase();

  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg'].includes(extension)) {
    return extension;
  }

  return '.jpg';
}

function getImageContentType(imagePath) {
  const extension = getImageExtension(imagePath);

  if (extension === '.png') return 'image/png';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.gif') return 'image/gif';
  if (extension === '.svg') return 'image/svg+xml';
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
  return pixels >= 32 && pixels <= 4000;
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

function directorySize(directory) {
  if (!fs.existsSync(directory)) return { files: 0, bytes: 0 };

  let files = 0;
  let bytes = 0;

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files++;
    bytes += fs.statSync(path.join(directory, entry.name)).size;
  }

  return { files, bytes };
}

/**
 * Artwork proxy with a permanent on-disk cache.
 *
 * GET /api/image?path=/tmdb-file.jpg&size=original
 * GET /api/image/stats
 */
export function mountImages(server, { imageDir }) {
  const inflight = new Map();

  async function fetchAndCacheImage(imagePath, size) {
    const cacheKey = `${size}:${imagePath}`;
    const digest = crypto.createHash('sha256').update(cacheKey).digest('hex');
    const extension = getImageExtension(imagePath);
    const imageFile = path.join(imageDir, `${digest}${extension}`);

    if (fs.existsSync(imageFile)) {
      return {
        buffer: fs.readFileSync(imageFile),
        contentType: getImageContentType(imagePath),
        cacheState: 'HIT',
      };
    }

    if (inflight.has(cacheKey)) return inflight.get(cacheKey);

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

          fs.mkdirSync(imageDir, { recursive: true });
          const temporaryPath = `${imageFile}.${process.pid}.tmp`;
          fs.writeFileSync(temporaryPath, buffer);

          try {
            fs.renameSync(temporaryPath, imageFile);
          } catch {
            fs.rmSync(temporaryPath, { force: true });
          }

          return { buffer, contentType, cacheState: 'MISS' };
        } catch (error) {
          lastError = error;
        }
      }

      throw lastError || new Error('Unable to download TMDB image');
    })();

    inflight.set(cacheKey, request);

    try {
      return await request;
    } finally {
      inflight.delete(cacheKey);
    }
  }

  server.middlewares.use('/api/image/stats', route(async (req, res) => {
    const stats = directorySize(imageDir);
    sendJson(res, 200, stats);
  }));

  server.middlewares.use('/api/image', route(async (req, res) => {
    if (req.method !== 'GET') {
      methodNotAllowed(res, 'GET');
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const imagePath = url.searchParams.get('path');
    const size = url.searchParams.get('size') || 'w500';

    if (!validateTmdbImagePath(imagePath) || !validateTmdbImageSize(size)) {
      sendJson(res, 400, { error: 'Invalid TMDB image request' });
      return;
    }

    try {
      const image = await fetchAndCacheImage(imagePath, size);

      res.statusCode = 200;
      res.setHeader('Content-Type', image.contentType);
      res.setHeader('Content-Length', String(image.buffer.length));
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-WHU-Image-Cache', image.cacheState);
      res.end(image.buffer);
    } catch (error) {
      console.warn(`[Artwork] ${size}${imagePath}: ${error.message}`);

      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-WHU-Image-Cache', 'FALLBACK');
      res.end(FALLBACK_IMAGE);
    }
  }));
}
