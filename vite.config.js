import { defineConfig } from 'vite';
import whuServer from './server/index.js';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  plugins: [whuServer()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    open: false,
  },
  build: {
    outDir: 'dist',
    target: 'es2022',
  },
});
