// The reading plan on its own, as the app will serve it.
import assert from 'node:assert/strict'; import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync('public/data/plan.json')), src = JSON.parse(fs.readFileSync('data/bible-recap-plan.json')), iso = n => new Date(Date.UTC(2027, 0, n)).toISOString().slice(0, 10);
assert.equal(p.days.length, 730); assert.equal(p.episodes.length, 365); assert.equal(Object.keys(p.books).length, 66);
const order = [], count = {}; p.days.forEach(([, refs]) => refs.forEach(([b, c, f = 1, t = p.verses[b][c - 1]]) => { for (let v = f; v <= t; v++) { const k = `${b} ${c}:${v}`; count[k] = (count[k] || 0) + 1; } if (order.at(-1) !== `${b} ${c}`) order.push(`${b} ${c}`); }));
assert.ok(Object.values(count).every(n => n === 1), 'a verse is read twice'); assert.equal(Object.keys(count).length, Object.values(p.verses).flat().reduce((a, b) => a + b)); assert.equal(new Set(order).size, 1189);
assert.deepEqual(order, src.episodes.flatMap(e => e.chapters).filter((c, i, a) => c !== a[i - 1]), 'order differs from The Bible Recap');
src.episodes.forEach((e, i) => assert.deepEqual([...new Set([...p.days[i * 2][1], ...p.days[i * 2 + 1][1]].map(r => `${r[0]} ${r[1]}`))], e.chapters, 'episode ' + (i + 1)));
p.days.forEach((d, i) => { assert.ok(d[1].length && d[0] && d[2] > 0, 'day ' + (i + 1)); for (const [b] of d[1]) assert.ok(fs.existsSync(`public/bible/${b}.json`)); });
p.episodes.forEach(e => assert.match(e[1], /^https:\/\/thebiblerecap\.podbean\.com\/e\//));
assert.deepEqual([1, 2, 3, 4].map(n => p.days[n - 1][0]), ['Genesis 1–2', 'Genesis 3', 'Genesis 4–5', 'Genesis 6–7']);
assert.deepEqual([1, 365, 366, 424, 425, 426, 730].map(iso), ['2027-01-01', '2027-12-31', '2028-01-01', '2028-02-28', '2028-02-29', '2028-03-01', '2028-12-30']);
console.log('ok   plan: 730 days, 365 episodes, 1,189 chapters, every verse once, original order, leap-year dates');
