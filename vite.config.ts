import { defineConfig } from 'vitest/config';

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
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
