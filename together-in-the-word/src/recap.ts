// Keeps recap links current without anyone lifting a finger.
// Video: YouTube tells us when The Bible Recap uploads (its documented push notices).
// Podcast: the newest items of the public podcast feed, once a day.
const CHANNEL = 'UCtCEoFMIllD5aOYneLrP4Vw';
const TOPIC = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}`;
const SEASON = 9; // the 2027 season
export interface RecapEnv { DB: D1Database; APP_URL?: string; HUB_URL?: string; FEED_URL?: string }
const meta = async (db: D1Database, key: string) => (await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<any>())?.value as string | undefined;
const setMeta = (db: D1Database, key: string, value: string) => db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').bind(key, value).run();
const plain = (s: string) => s.replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
const tag = (xml: string, name: string) => { const m = xml.match(new RegExp(`<${name}(?: [^>]*)?>([\\s\\S]*?)</${name}>`)); return m ? plain(m[1]) : ''; };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

export async function subscribe(env: RecapEnv) {
  if (!env.APP_URL) return;
  let secret = await meta(env.DB, 'hub_secret');
  if (!secret) { secret = hex(crypto.getRandomValues(new Uint8Array(24)).buffer as ArrayBuffer); await setMeta(env.DB, 'hub_secret', secret); }
  const r = await fetch(env.HUB_URL || 'https://pubsubhubbub.appspot.com/subscribe', { method: 'POST', body: new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.topic': TOPIC, 'hub.callback': `${env.APP_URL}/api/hook/youtube`, 'hub.verify': 'async', 'hub.secret': secret, 'hub.lease_seconds': '864000' }) });
  if (!r.ok) console.error('hub', r.status, (await r.text()).slice(0, 200));
}
export async function hook(req: Request, env: RecapEnv): Promise<Response> {
  const q = new URL(req.url).searchParams;
  if (req.method === 'GET') { // the hub checks that we asked for this
    if (q.get('hub.mode') !== 'subscribe' || q.get('hub.topic') !== TOPIC || !(await meta(env.DB, 'hub_secret'))) return new Response('no', { status: 404 });
    await setMeta(env.DB, 'hub_until', String(Date.now() + (Number(q.get('hub.lease_seconds')) || 432000) * 1000));
    return new Response(q.get('hub.challenge') || '', { headers: { 'content-type': 'text/plain' } });
  }
  const secret = await meta(env.DB, 'hub_secret'), text = (await req.text()).slice(0, 60000), sent = (req.headers.get('x-hub-signature') || '').replace('sha1=', '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret || crypto.randomUUID()), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const good = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  let diff = good.length ^ sent.length; for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ (sent.charCodeAt(i) || 0);
  if (!diff) for (const e of text.match(/<entry>[\s\S]*?<\/entry>/g) || []) if (tag(e, 'yt:channelId') === CHANNEL) await addVideo(env.DB, tag(e, 'yt:videoId'), tag(e, 'title'), tag(e, 'published'));
  return new Response(null, { status: 204 }); // the hub expects success even when we ignore a notice
}
// "Day 045 (Leviticus 5-7) (2027)". Skips shorts, weekly compilations and other seasons, and never replaces an admin's choice.
async function addVideo(db: D1Database, id: string, title: string, published: string) {
  const m = title.match(/\bDay\s*0*(\d{1,3})\b/i), n = Number(m?.[1]);
  if (!/^[\w-]{11}$/.test(id) || !m || n < 1 || n > 365 || /kneecap|#short|\bdays\b|week|deep dive|trailer|preview/i.test(title) || !(/2027/.test(title) || published.startsWith('2027') || published.startsWith('2026-12-3'))) return;
  const ep: any = await db.prepare('SELECT passage FROM episodes WHERE episode = ?').bind(n).first(), book = ep.passage.match(/[A-Za-z]{3,}/)[0];
  if (!title.includes(book)) return;
  await db.prepare("UPDATE episodes SET video_id = ?, video_title = ?, video_source = 'auto', updated_at = ? WHERE episode = ? AND COALESCE(video_source, 'earlier') = 'earlier'").bind(id, title.slice(0, 200), Date.now(), n).run();
}
export async function refreshPodcast(env: RecapEnv) {
  const r = await fetch(env.FEED_URL || 'https://feed.podbean.com/thebiblerecap/feed.xml'); if (!r.ok || !r.body) return console.error('feed', r.status);
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(); let text = ''; // newest first, so the top is enough
  while (text.length < 250000) { const { value, done } = await reader.read(); if (done) break; text += value; } await reader.cancel().catch(() => {});
  const steps = [];
  for (const item of (text.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 25)) {
    const m = tag(item, 'title').match(/^Day 0*(\d{1,3}) \(.*Year (\d+)/), link = tag(item, 'link');
    if (m && +m[1] >= 1 && +m[1] <= 365 && +m[2] === SEASON && /^https:\/\/thebiblerecap\.podbean\.com\//.test(link)) steps.push(env.DB.prepare("UPDATE episodes SET podcast_url = ?1, podcast_seconds = ?2, podcast_season = ?3, updated_at = ?4 WHERE episode = ?5 AND podcast_source = 'feed' AND podcast_season < ?3").bind(link, Number(tag(item, 'itunes:duration')) || null, SEASON, Date.now(), +m[1]));
  }
  if (steps.length) await env.DB.batch(steps);
}
// True when the daily job should renew the YouTube notices, which lapse after a few days.
export const needsRenewal = async (db: D1Database) => Number(await meta(db, 'hub_until') || 0) < Date.now() + 3 * 864e5;
export const hubUntil = async (db: D1Database) => Number(await meta(db, 'hub_until') || 0);
