import { defineConfig } from 'vite';
import fs from 'node:fs';
// Stamps each build, so an open app can tell that a newer one is out (web/update.ts).
const stamp = { name: 'stamp', apply: 'build', closeBundle() { const version = Date.now(), f = 'dist/index.html'; fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('</head>', `  <meta name="version" content="${version}">\n</head>`)); fs.writeFileSync('dist/version.json', JSON.stringify({ version })); } };
// Preact needs no plugin: esbuild handles the JSX. public/ (Bible text, plan, icons, service worker) is copied as is.
export default defineConfig({
  plugins: [stamp],
  esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2021', assetsDir: 'assets' },
  server: { proxy: { '/api': 'http://localhost:8787' } }
});
