import { defineConfig } from 'vite';
import dataSavePlugin from './vite-plugin-data-save.js';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  plugins: [dataSavePlugin()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    open: false,
  },
  build: {
    outDir: 'dist',
  },
});
