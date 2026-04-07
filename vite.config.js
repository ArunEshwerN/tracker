import { defineConfig } from 'vite';
import dataSavePlugin from './vite-plugin-data-save.js';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  plugins: [dataSavePlugin()],
  server: {
    port: 3000,
    open: true,
  },
  build: {
    outDir: 'dist',
  },
});
