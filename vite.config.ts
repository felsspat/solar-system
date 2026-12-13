import fs from 'node:fs';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { defineConfig } from 'vitest/config';
import { packCraft, packStars } from './src/data/pack';

/** The two largest data files go out packed (src/data/pack.ts); those in public/ stay as the scripts wrote them. */
const packData = {
  name: 'pack-data',
  apply: 'build' as const,
  closeBundle() {
    for (const [name, pack] of [['spacecraft', packCraft], ['stars', packStars]] as const) {
      const file = path.join('dist', 'data', `${name}.json`);
      if (fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(pack(JSON.parse(fs.readFileSync(file, 'utf8')))));
    }
  },
};

/** Folders in public/ (de/, en/license/ …): GitHub Pages shows their index.html, the development server would show the app. */
const publicFolders = {
  name: 'public-folders',
  configureServer(server: ViteDevServer) {
    server.middlewares.use((req, _res, next) => {
      const [, folder, rest] = /^\/([\w/-]+\/)(\?.*)?$/.exec(req.url ?? '') ?? [];
      if (folder && fs.existsSync(path.join('public', folder, 'index.html'))) req.url = `/${folder}index.html${rest ?? ''}`;
      next();
    });
  },
};

/** Pages of their own beside the app (scripts/build-topics.mjs). */
const topics = ['de', 'en'].flatMap(l => (fs.existsSync(l) ? fs.readdirSync(l).map(d => `${l}/${d}/index.html`) : []));

export default defineConfig({
  // Relative paths: the site lives under /solar-system/ on GitHub Pages.
  base: './',
  server: {
    // The project lives on the Windows drive and Node runs in WSL: only polling sees changes reliably.
    watch: { usePolling: true, interval: 300 },
  },
  // satellite.js also ships an optional WASM build with a worker (top-level await): we use only its JS SGP4, but the
  // worker is still bundled, and that needs ES workers.
  worker: { format: 'es' },
  plugins: [packData, publicFolders],
  build: { rollupOptions: { input: ['index.html', ...topics] } },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
