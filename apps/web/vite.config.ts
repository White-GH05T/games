import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Resolve workspace packages to their TypeScript sources (see packages/*/package.json).
    conditions: ['@frontier/source', ...defaultClientConditions],
  },
  worker: { format: 'es' },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2023',
    sourcemap: true,
    // The lazily loaded game chunk contains Babylon.js; trimmed further in Phase 12.
    chunkSizeWarningLimit: 2000,
  },
});
