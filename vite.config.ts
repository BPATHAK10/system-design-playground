import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));
// The API for your data runs on its own (npm run api, or its container);
// API_URL says where, and the dev server passes /api on to it. Without it,
// the app keeps your data in the browser only.
const api = process.env.API_URL;

export default defineConfig({
  // The Host header stays the page's own, so the API knows requests come
  // from this site (the shorthand form would rewrite it).
  server: {
    ...(api ? { proxy: { '/api': { target: api } } } : {}),
    // Never served, even with the dev server open to the Wi-Fi: secrets,
    // the API's database and its backups, and your own files here.
    fs: {
      // A pattern with a slash is matched against the full path, so those
      // start with **/.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem,key}',
        '**/.git/**',
        '**/data/**',
        '**/backups/**',
        '**/.claude/**',
        '**/*.sqlite*',
        '*.tf',
        'system-design-data-*.json',
        'compose.override.yaml',
      ],
    },
  },
  build: {
    rollupOptions: {
      input: {
        landing: resolve(root, 'index.html'),
        app: resolve(root, 'app/index.html'),
      },
    },
  },
});
