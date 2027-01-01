// Builds everything in public/data and public/bible, and refuses to write if anything fails validation.
// Usage: node scripts/build-data.mjs <path to world-english-bible/json>
import fs from 'node:fs';
const webDir = process.argv[2];
if (!webDir) throw new Error('Pass the json folder of the world-english-bible npm package');
const BOOKS = `GEN Genesis|EXO Exodus|LEV Leviticus|NUM Numbers|DEU Deuteronomy|JOS Joshua|JDG Judges|RUT Ruth|1SA 1 Samuel|2SA 2 Samuel|1KI 1 Kings|2KI 2 Kings|1CH 1 Chronicles|2CH 2 Chronicles|EZR Ezra|NEH Nehemiah|EST Esther|JOB Job|PSA Psalm|PRO Proverbs|ECC Ecclesiastes|SNG Song of Solomon|ISA Isaiah|JER Jeremiah|LAM Lamentations|EZK Ezekiel|DAN Daniel|HOS Hosea|JOL Joel|AMO Amos|OBA Obadiah|JON Jonah|MIC Micah|NAM Nahum|HAB Habakkuk|ZEP Zephaniah|HAG Haggai|ZEC Zechariah|MAL Malachi|MAT Matthew|MRK Mark|LUK Luke|JHN John|ACT Acts|ROM Romans|1CO 1 Corinthians|2CO 2 Corinthians|GAL Galatians|EPH Ephesians|PHP Philippians|COL Colossians|1TH 1 Thessalonians|2TH 2 Thessalonians|1TI 1 Timothy|2TI 2 Timothy|TIT Titus|PHM Philemon|HEB Hebrews|JAS James|1PE 1 Peter|2PE 2 Peter|1JN 1 John|2JN 2 John|3JN 3 John|JUD Jude|REV Revelation`
  .split('|').map(s => [s.slice(0, 3), s.slice(4)]);
const CODE = Object.fromEntries(BOOKS.map(([c, n]) => [n, c]));

/* ---------- Scripture text (World English Bible, public domain) ---------- */
// Chapter = list of blocks. ['h', text] heading, ['p'|'q', [verse, text], ...] prose or poetry.
// In poetry each entry is one line; verse is 0 when a line continues the verse above it.
const bible = {}, lastVerse = {};
for (const [code, name] of BOOKS) {
  const file = name === 'Psalm' ? 'psalms' : name.toLowerCase().replaceAll(' ', '');
  const src = JSON.parse(fs.readFileSync(`${webDir}/${file}.json`, 'utf8'));
  const chapters = {}; let heads = [], kind = null, block = null, seen = '';
  for (const x of src) {
    if (x.type === 'header') { heads.push(x.value.trim()); continue; }
    if (x.type === 'paragraph start') { kind = 'p'; block = null; continue; }
    if (x.type === 'stanza start') { kind = 'q'; block = null; continue; }
    if (!x.verseNumber) continue;
    const c = x.chapterNumber, v = x.verseNumber, key = c + ':' + v;
    const k = x.type === 'line text' ? 'q' : 'p';
    chapters[c] ??= [];
    for (const h of heads.splice(0)) { chapters[c].push(['h', h]); block = null; }
    if (!block || block.c !== c || block.k !== k) { const b = [k]; chapters[c].push(b); block = { c, k, b }; }
    const text = x.value.replace(/\s+/g, ' ').trim();
    if (text) block.b.push([key === seen ? 0 : v, text]);
    if (text) seen = key;
    lastVerse[code + c] = Math.max(lastVerse[code + c] || 0, v);
  }
  bible[code] = chapters;
}
const chapterCount = Object.values(bible).reduce((n, b) => n + Object.keys(b).length, 0);
if (chapterCount !== 1189) throw new Error('Expected 1189 chapters, got ' + chapterCount);

/* ---------- Reading plan ---------- */
function parse(ref) {
  const m = ref.match(/^((?:\d )?[A-Za-z ]+?)(?: (\d.*))?$/), code = CODE[m[1]];
  if (!code) throw new Error('Unknown book in ' + ref);
  if (!m[2]) return [[code, 1]];
  const out = [];
  for (const part of m[2].split(/,\s*/)) {
    const r = part.match(/^(\d+)(?::(\d+))?(?:-(?:(\d+):)?(\d+))?$/);
    if (!r) throw new Error('Cannot read ' + ref);
    const c1 = +r[1], v1 = +(r[2] || 1);
    let c2 = c1, v2 = null;                       // null = to the end of the chapter
    if (r[4]) { if (r[3]) { c2 = +r[3]; v2 = +r[4]; } else if (r[2]) v2 = +r[4]; else c2 = +r[4]; }
    else if (r[2]) v2 = v1;
    for (let c = c1; c <= c2; c++) {
      const from = c === c1 ? v1 : 1, last = lastVerse[code + c], to = c === c2 && v2 ? v2 : last;
      if (!last || to > last) throw new Error(`${ref} goes past the text`);
      out.push(from === 1 && to === last ? [code, c] : [code, c, from, to]);
    }
  }
  return out;
}
const raw = JSON.parse(fs.readFileSync('data/riverside-plan.json', 'utf8'));
const over = JSON.parse(fs.readFileSync('data/corrections.json', 'utf8'));
if (raw.length !== 730) throw new Error('Plan must have 730 days');
const days = raw.map(([, ot, nt], i) => { const o = over[i + 1]; if (o) ({ ot, nt } = o); return { ot, nt, o: parse(ot), n: parse(nt) }; });

// Every verse: Old Testament once, New Testament and Psalms once in each volume.
const NT = new Set(BOOKS.slice(39).map(b => b[0])), count = {}, last = {}, problems = [];
days.forEach((d, i) => ['o', 'n'].forEach(k => d[k].forEach(([b, c, f = 1, t = lastVerse[b + c]]) => {
  const psalmOrNt = NT.has(b) || b === 'PSA';
  if ((k === 'n') !== psalmOrNt) problems.push(`Day ${i + 1}: ${b} in the wrong column`);
  for (let v = f; v <= t; v++) { const id = `${b} ${c}:${v}`; const y = i < 365 ? 0 : 1; (count[id] ??= [0, 0])[y]++; }
})));
for (const [b] of BOOKS) for (const c in bible[b]) for (let v = 1; v <= lastVerse[b + c]; v++) {
  const n = count[`${b} ${c}:${v}`] || [0, 0];
  const ok = NT.has(b) || b === 'PSA' ? n[0] === 1 && n[1] === 1 : n[0] + n[1] === 1;
  if (!ok) problems.push(`${b} ${c}:${v} is read ${n.join('+')} times`);
}

/* ---------- Videos, matched to days ---------- */
const map = JSON.parse(fs.readFileSync('data/video-map.json', 'utf8'));
const ok = JSON.parse(fs.readFileSync('data/videos-verified.json', 'utf8'));
const videoDays = {}; let placed = 0;
const place = (at, item) => at.split(',').forEach(a => {
  const [b, cv] = a.trim().split(' '), [c, v] = cv.split(':').map(Number);
  let hits = 0;
  days.forEach((d, i) => {
    const hit = [...d.o, ...d.n].some(r => r[0] === b && r[1] === c && (v ? (r[2] || 1) <= v && (r[3] || 999) >= v : (r[2] || 1) === 1));
    if (hit) { (videoDays[i + 1] ??= []).push([...item, b, c]); hits++; placed++; }
  });
  if (hits !== (NT.has(b) || b === 'PSA' ? 2 : 1)) problems.push(`Video at ${a} matched ${hits} days`);
});
for (const kind of ['overview', 'chapter', 'theme', 'word', 'literary']) for (const [id, at] of Object.entries(map[kind])) {
  if (!ok.titles[id]) problems.push('Not verified: ' + id); place(at, [id, kind]);
}
map.links.forEach(l => place(l.at, [l.url, 'link:' + l.title]));
for (const [b, n] of BOOKS) if (!Object.values(map.overview).join().includes(b + ' 1')) problems.push('No overview for ' + n);

if (problems.length) { console.error(problems.slice(0, 40).join('\n'), '\n', problems.length, 'problems'); process.exit(1); }
const titles = Object.fromEntries(Object.entries(ok.titles).map(([k, t]) => [k, t.replace(/(\s*#\w+)+$/, '')]));
fs.writeFileSync('public/data/plan.json', JSON.stringify({ books: Object.fromEntries(BOOKS), days: days.map(d => [d.ot, d.nt, d.o, d.n]) }));
fs.writeFileSync('public/data/videos.json', JSON.stringify({ checked: ok.checked, titles, days: videoDays }));
for (const [b] of BOOKS) fs.writeFileSync(`public/bible/${b}.json`, JSON.stringify(bible[b]));
const q = v => v == null ? 'NULL' : typeof v === 'number' ? v : `'${v.replaceAll("'", "''")}'`;
const insert = (table, rows) => { let out = ''; for (let i = 0; i < rows.length; i += 100) out += `INSERT INTO ${table} VALUES\n${rows.slice(i, i + 100).map(r => `(${r.map(q).join(',')})`).join(',\n')};\n`; return out; };
const kindOf = Object.fromEntries(['overview', 'chapter', 'theme', 'word', 'literary'].flatMap(k => Object.keys(map[k]).map(id => [id, k])));
fs.writeFileSync('migrations/0002_reading_plan.sql', '-- Generated by scripts/build-data.mjs. Do not edit by hand.\n'
  + insert('reading_days', days.map((d, i) => [i + 1, i < 365 ? 1 : 2, d.ot, d.nt]))
  + insert('reading_assignments', days.flatMap((d, i) => [['ot', d.o], ['nt', d.n]].flatMap(([s, l]) => l.map((r, j) => [i + 1, s, j, r[0], r[1], r[2] ?? null, r[3] ?? null]))))
  + insert('videos', Object.entries(titles).map(([id, t]) => [id, t, kindOf[id], ok.checked]))
  + insert('day_videos', Object.entries(videoDays).flatMap(([d, l]) => l.filter(v => !v[1].startsWith('link:')).map(v => [+d, v[0], v[2], v[3]]))));
const per = Object.values(videoDays).map(v => v.length);
console.log(`730 days, 1189 chapters, ${Object.keys(count).length} verses all accounted for.`);
console.log(`${placed} video placements on ${per.length} days, most on one day: ${Math.max(...per)}.`);
console.log(Object.entries(videoDays).filter(([, v]) => v.length > 3).map(([d, v]) => `day ${d}: ${v.length} (${days[d - 1].ot} / ${days[d - 1].nt})`).join('\n'));
