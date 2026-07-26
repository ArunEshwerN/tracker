import path from 'node:path';

import { mountHealth, mountShutdown } from './routes/control.js';
import { mountData } from './routes/data.js';
import { mountCache } from './routes/cache.js';
import { mountImages } from './routes/images.js';
import { mountTrakt } from './routes/trakt.js';
import { mountExports } from './routes/exports.js';

/**
 * The local WHU backend, mounted onto Vite's dev server.
 *
 * Everything WHU stores lives under ./data — nothing leaves the machine
 * except the TMDB and Trakt calls the user asks for.
 */
export default function whuServer() {
  const dataDir = path.resolve(process.cwd(), 'data');

  const paths = {
    dataDir,
    metadataDir: path.join(dataDir, 'tmdb-metadata'),
    imageDir: path.join(dataDir, 'tmdb-images'),
    exportsDir: path.join(dataDir, 'exports'),
  };

  return {
    name: 'whu-local-server',

    configureServer(server) {
      mountHealth(server);
      mountShutdown(server);
      mountData(server, paths);
      mountCache(server, paths);
      mountImages(server, paths);
      mountTrakt(server, paths);
      mountExports(server, paths);
    },
  };
}
