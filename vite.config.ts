import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));
// The API for your data runs on its own (npm run api, or its container);
// API_URL says where, and the dev server passes /api on to it. Without it,
// the app keeps your data in the browser only.
const api = process.env.API_URL;

export default defineConfig({
  server: api ? { proxy: { '/api': api } } : {},
  build: {
    rollupOptions: {
      input: {
        landing: resolve(root, 'index.html'),
        app: resolve(root, 'app/index.html'),
      },
    },
  },
});
