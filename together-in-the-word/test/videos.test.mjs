// The video schedule exactly as the app will read it.
import assert from 'node:assert/strict'; import fs from 'node:fs';
const { days, books } = JSON.parse(fs.readFileSync('public/data/plan.json')), v = JSON.parse(fs.readFileSync('public/data/videos.json')), order = Object.keys(books), seen = new Set();
for (const [d, list] of Object.entries(v.days)) for (const [id, kind, b, c] of list) {
  const nt = order.indexOf(b) >= order.indexOf('MAT'); assert.ok(+d > 365 ? nt || kind === 'overview' : !nt, `day ${d} ${b} is in the wrong year`); assert.ok(!seen.has(id), id + ' repeats'); seen.add(id); assert.ok(v.titles[id]);
  assert.ok([...days[d - 1][2], ...days[d - 1][3]].some(r => r[0] === b && r[1] === c), `day ${d} does not read ${b} ${c}`);
  assert.ok(list.filter(x => !(x[1] === 'overview' && x[3] === 1)).length <= 1 && list.length <= 2, 'too many on day ' + d);
}
assert.equal(seen.size, Object.keys(v.titles).length); console.log(`ok   ${seen.size} videos: right year, right chapter, no repeats, one a day besides a new book's overview`);
