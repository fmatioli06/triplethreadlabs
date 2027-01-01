// Builds public/bible from the World English Bible. Only needed if the text itself ever changes.
// Usage: node scripts/build-bible.mjs <path to world-english-bible/json>
import fs from 'node:fs';
const webDir = process.argv[2];
if (!webDir) throw new Error('Pass the json folder of the world-english-bible npm package');
const BOOKS = `GEN Genesis|EXO Exodus|LEV Leviticus|NUM Numbers|DEU Deuteronomy|JOS Joshua|JDG Judges|RUT Ruth|1SA 1 Samuel|2SA 2 Samuel|1KI 1 Kings|2KI 2 Kings|1CH 1 Chronicles|2CH 2 Chronicles|EZR Ezra|NEH Nehemiah|EST Esther|JOB Job|PSA Psalm|PRO Proverbs|ECC Ecclesiastes|SNG Song of Solomon|ISA Isaiah|JER Jeremiah|LAM Lamentations|EZK Ezekiel|DAN Daniel|HOS Hosea|JOL Joel|AMO Amos|OBA Obadiah|JON Jonah|MIC Micah|NAM Nahum|HAB Habakkuk|ZEP Zephaniah|HAG Haggai|ZEC Zechariah|MAL Malachi|MAT Matthew|MRK Mark|LUK Luke|JHN John|ACT Acts|ROM Romans|1CO 1 Corinthians|2CO 2 Corinthians|GAL Galatians|EPH Ephesians|PHP Philippians|COL Colossians|1TH 1 Thessalonians|2TH 2 Thessalonians|1TI 1 Timothy|2TI 2 Timothy|TIT Titus|PHM Philemon|HEB Hebrews|JAS James|1PE 1 Peter|2PE 2 Peter|1JN 1 John|2JN 2 John|3JN 3 John|JUD Jude|REV Revelation`
  .split('|').map(s => [s.slice(0, 3), s.slice(4)]);

/* ---------- Scripture text (World English Bible, public domain) ---------- */
// Chapter = list of blocks. ['h', text] heading, ['p'|'q', [verse, text], ...] prose or poetry.
// In poetry each entry is one line; verse is 0 when a line continues the verse above it.
const bible = {};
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
  }
  bible[code] = chapters;
}
const chapterCount = Object.values(bible).reduce((n, b) => n + Object.keys(b).length, 0);
if (chapterCount !== 1189) throw new Error('Expected 1189 chapters, got ' + chapterCount);

for (const [b] of BOOKS) fs.writeFileSync(`public/bible/${b}.json`, JSON.stringify(bible[b]));
console.log('66 books, 1,189 chapters written. Now run: node scripts/build-plan.mjs');
