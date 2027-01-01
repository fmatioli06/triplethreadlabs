// Asks YouTube's oEmbed API about every mapped video. A video is accepted only if the
// channel is BibleProject and YouTube allows embedding. Writes data/videos-verified.json.
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile); // curl honours HTTPS_PROXY everywhere
const map = JSON.parse(fs.readFileSync('data/video-map.json', 'utf8'));
const ids = ['overview', 'chapter', 'theme', 'word', 'literary'].flatMap(k => Object.keys(map[k]));
const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
if (dup.length) throw new Error('Listed twice: ' + dup);
const out = {}, bad = [];
const queue = [...ids];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let id; (id = queue.shift());) {
    const { stdout } = await run('curl', ['-s', '-m', '20', `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`]);
    try { const j = JSON.parse(stdout); if (j.author_url !== 'https://www.youtube.com/@bibleproject') throw 0; out[id] = j.title; }
    catch { bad.push(id + ' ' + stdout.slice(0, 60)); }
  }
}));
fs.writeFileSync('data/videos-verified.json', JSON.stringify({ checked: new Date().toISOString().slice(0, 10), titles: Object.fromEntries(ids.filter(i => out[i]).map(i => [i, out[i]])) }, null, 1) + '\n');
console.log(`${Object.keys(out).length}/${ids.length} verified`);
if (bad.length) { console.log('REJECTED\n' + bad.join('\n')); process.exit(1); }
