// Paints the watercolor botanicals: many thin, slightly different layers of each leaf, the way pigment settles.
// Needs Playwright. Writes public/art/*.webp.
const { chromium } = require('playwright'), fs = require('fs');
const paint = () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.0;
  const rough = (pts, depth, amt) => { for (let k = 0; k < depth; k++) { const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length], d = Math.hypot(b[0] - a[0], b[1] - a[1]); out.push(a, [(a[0] + b[0]) / 2 + gauss() * d * amt, (a[1] + b[1]) / 2 + gauss() * d * amt]); } pts = out; } return pts; };
  const fill = (g, pts, color, alpha) => { g.globalAlpha = alpha; g.fillStyle = color; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.fill(); };
  const wash = (g, pts, [light, dark], n = 26) => { const base = rough(pts, 2, .1);
    for (let i = 0; i < n; i++) fill(g, rough(base, 3, .17), i % 3 ? light : dark, .045);
    g.globalAlpha = .2; g.strokeStyle = dark; g.lineWidth = 1.1; g.beginPath(); rough(base, 2, .05).forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.stroke(); };
  const at = (pts, x, y, a, s) => pts.map(([px, py]) => [x + (px * Math.cos(a) - py * Math.sin(a)) * s, y + (px * Math.sin(a) + py * Math.cos(a)) * s]);
  const leafShape = [[0, 0], [14, -10], [34, -15], [56, -11], [78, 0], [56, 10], [34, 13], [14, 8]];
  const SAGE = ['#8FA287', '#5C7A5E'], MIST = ['#B4C2AC', '#8DA189'], ROSE = ['#DDB3AC', '#C58C86'], BLUSH = ['#EBCFC8', '#D7A8A0'];
  const leaf = (g, x, y, a, s, c) => { wash(g, at(leafShape, x, y, a, s), c); g.globalAlpha = .35; g.strokeStyle = c[1]; g.lineWidth = .9 * s; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 66 * s, y + Math.sin(a) * 66 * s); g.stroke(); };
  const flower = (g, x, y, r) => { for (let i = 0; i < 5; i++) { const a = i * Math.PI * .4 + .3 + gauss() * .12; wash(g, at([[0, 0], [10, -14], [28, -19], [42, -9], [44, 3], [34, 16], [14, 13]], x, y, a, r), i % 2 ? ROSE : BLUSH, 22); } for (let i = 0; i < 16; i++) { g.globalAlpha = .55; g.fillStyle = i % 2 ? '#B08A5B' : '#8D6E4A'; g.beginPath(); g.arc(x + gauss() * 7 * r, y + gauss() * 7 * r, 1.7 * r, 0, 7); g.fill(); } };
  const bud = (g, x, y, a, s) => wash(g, at([[0, 0], [8, -7], [20, -8], [30, 0], [20, 8], [8, 6]], x, y, a, s), ROSE, 20);
  const stem = (g, p) => { g.globalAlpha = .6; g.strokeStyle = '#6E8568'; g.lineCap = 'round'; for (let i = 0; i < p.length - 1; i++) { g.lineWidth = 3 * (1 - i / p.length) + 1; g.beginPath(); g.moveTo(...p[i]); g.lineTo(...p[i + 1]); g.stroke(); } };
  const curve = (a, b, c, n = 30) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]; });
  const spray = (g, a, b, c, n, s, tip) => { const p = curve(a, b, c); stem(g, p); for (let i = 1; i <= n; i++) { const t = i / (n + .6), k = Math.floor(t * 29), [x, y] = p[k], dir = Math.atan2(p[k + 1][1] - y, p[k + 1][0] - x), side = i % 2 ? -1 : 1, z = s * (1.08 - t * .5); leaf(g, x, y, dir + side * (.75 + gauss() * .12), z, i % 4 === 3 ? MIST : SAGE); } const [x, y] = p[30], d = Math.atan2(y - p[28][1], x - p[28][0]); tip ? bud(g, x, y, d, s * 1.1) : leaf(g, x, y, d, s * .55, SAGE); };
  const make = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); return c.toDataURL('image/webp', .82).split(',')[1]; };
  return {
    header: make(1000, 300, g => { spray(g, [500, 190], [300, 210], [70, 120], 10, 1.05, true); spray(g, [500, 190], [700, 210], [930, 120], 10, 1.05, true); spray(g, [470, 180], [380, 110], [290, 70], 5, .7, true); spray(g, [530, 180], [620, 110], [710, 70], 5, .7, true); flower(g, 500, 178, 1.55); flower(g, 418, 205, .95); flower(g, 586, 205, .95); }),
    corner: make(760, 760, g => { spray(g, [760, 40], [520, 60], [250, 200], 11, 1.25, true); spray(g, [740, 10], [700, 300], [520, 560], 11, 1.25, true); spray(g, [750, 20], [580, 220], [360, 380], 9, 1.05, true); flower(g, 640, 130, 2.3); flower(g, 530, 90, 1.4); flower(g, 690, 270, 1.5); }),
    sprig: make(420, 220, g => { spray(g, [40, 180], [190, 170], [360, 60], 8, .85, true); flower(g, 64, 172, .95); })
  };
};
(async () => { const b = await chromium.launch(), p = await b.newPage(), out = await p.evaluate(paint); fs.mkdirSync('public/art', { recursive: true }); for (const [k, v] of Object.entries(out)) { fs.writeFileSync(`public/art/${k}.webp`, Buffer.from(v, 'base64')); console.log(k, Math.round(v.length * .75 / 1024) + ' KB'); }
  await p.setViewportSize({ width: 1000, height: 1100 }); await p.setContent(`<body style="background:#F8F5EE;margin:0">${Object.values(out).map(v => `<img src="data:image/webp;base64,${v}" style="max-width:640px">`).join('')}`); await p.waitForTimeout(300); if (process.argv[2]) await p.screenshot({ path: process.argv[2] }); await b.close(); })();
