import { defineConfig } from 'vite';
// esbuild handles the JSX. public/ (Bible text, plan, art, service worker) is copied as is.
export default defineConfig({
  esbuild: { jsx: 'automatic', jsxImportSource: 'react' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2021', assetsDir: 'assets' },
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
