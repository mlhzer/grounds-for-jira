import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// `npm run dev` runs the real UI and the real application logic against an in-memory Jira.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@engine': here('../../src/engine'),
      ...(mode === 'mock' ? { '@forge/bridge': here('./dev/mock-bridge.js') } : {}),
    },
  },
  server: { fs: { allow: [here('../..')] } },
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0, chunkSizeWarningLimit: 2500, modulePreload: { polyfill: false } },
}));
