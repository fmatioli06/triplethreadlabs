import { defineConfig } from 'vite';
// Preact needs no plugin: esbuild handles the JSX. public/ (Bible text, plan, icons, service worker) is copied as is.
export default defineConfig({
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2021', assetsDir: 'assets' },
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
