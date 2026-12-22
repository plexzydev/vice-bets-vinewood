import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(import.meta.dirname, 'client'),
  // fotos de la interfaz (client/public/img → /img/...); los modelos 3D siguen en /assets/
  publicDir: resolve(import.meta.dirname, 'client/public'),
  oxc: { jsx: { runtime: 'automatic' } },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/client'),
    emptyOutDir: true,
    // "/assets/" lo usan los modelos 3D; el código compilado va a /static/
    assetsDir: 'static',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  server: { fs: { allow: [resolve(import.meta.dirname)] } },
  test: { root: import.meta.dirname, include: ['tests/**/*.test.ts'], testTimeout: 60000, hookTimeout: 60000 },
} as any);
