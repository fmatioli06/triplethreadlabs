// Renders the PNG icons from public/icons/icon.svg. Needs Playwright.
const { chromium } = require('playwright'), fs = require('fs');
(async () => { const b = await chromium.launch(), svg = fs.readFileSync('public/icons/icon.svg', 'utf8');
  for (const [name, size, bleed] of [['icon-180', 180, 1], ['icon-192', 192, 0], ['icon-512', 512, 0], ['maskable-512', 512, 1]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>` + (bleed ? svg.replace('rx="112"', '') : svg));
    await p.screenshot({ path: `public/icons/${name}.png`, omitBackground: true }); }
  await b.close(); })();
