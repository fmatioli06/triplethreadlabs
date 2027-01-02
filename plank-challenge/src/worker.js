import { MAX_HOLD_SECONDS, canSave, dayOf, isDay, weekStart } from '../public/logic.js';
import files from './files.js';

const json = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
});
const fail = (status, error) => json({ error }, status);

const sha256 = async (text) => {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
};

async function findPerson(request, env) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!token) return null;
  return env.DB.prepare('SELECT id FROM people WHERE token_hash = ?').bind(await sha256(token)).first();
}

async function readState(env, me, now) {
  const [people, totals, recent] = await env.DB.batch([
    env.DB.prepare('SELECT id, name, color, ink FROM people ORDER BY id'),
    env.DB.prepare('SELECT person_id, day, SUM(seconds) AS seconds FROM holds GROUP BY person_id, day'),
    env.DB.prepare('SELECT id, person_id, day, seconds, saved_at, by_hand FROM holds WHERE day >= ?').bind(weekStart(dayOf(now))),
  ]);
  const byPerson = {};
  for (const row of totals.results) (byPerson[row.person_id] ||= {})[row.day] = row.seconds;
  return {
    me,
    people: people.results.map((p) => ({ ...p, totals: byPerson[p.id] || {} })),
    holds: recent.results.map((h) => ({
      id: h.id, personId: h.person_id, day: h.day, seconds: h.seconds, savedAt: h.saved_at, byHand: h.by_hand === 1,
    })),
  };
}

async function saveHold(request, env, me, now) {
  const body = await request.json().catch(() => null);
  const { id, day, seconds, savedAt, byHand } = body || {};
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || !isDay(day) || !Number.isInteger(savedAt)
    || !Number.isInteger(seconds) || seconds < 1 || seconds > MAX_HOLD_SECONDS) {
    return fail(400, 'That plank could not be read.');
  }
  if (!canSave(day, savedAt, now)) return fail(409, 'That week is locked.');
  await env.DB.prepare('INSERT OR IGNORE INTO holds (id, person_id, day, seconds, saved_at, by_hand) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, me, day, seconds, savedAt, byHand === true ? 1 : 0).run();
  return json(await readState(env, me, now));
}

async function deleteHold(id, env, me, now) {
  // Only your own holds, and only from the current week.
  await env.DB.prepare('DELETE FROM holds WHERE id = ? AND person_id = ? AND day >= ?')
    .bind(id, me, weekStart(dayOf(now))).run();
  return json(await readState(env, me, now));
}

async function handleApi(request, env, path) {
  const person = await findPerson(request, env);
  if (!person) return fail(401, 'This link is not valid.');
  const now = Date.now();
  if (path === '/api/state' && request.method === 'GET') return json(await readState(env, person.id, now));
  if (path === '/api/holds' && request.method === 'POST') return saveHold(request, env, person.id, now);
  const match = path.match(/^\/api\/holds\/([0-9a-f-]{36})$/);
  if (match && request.method === 'DELETE') return deleteHold(match[1], env, person.id, now);
  return fail(404, 'Not found.');
}

// Each link gets its own manifest so the home screen icon opens as that person.
const manifest = (token) => Response.json({
  name: 'Plank Challenge', short_name: 'Plank', id: `/u/${token}`, start_url: `/u/${token}`, scope: '/',
  display: 'standalone', background_color: '#131722', theme_color: '#131722',
  icons: [{ src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-180.png', sizes: '180x180', type: 'image/png' }],
}, { headers: { 'Content-Type': 'application/manifest+json' } });

function serveFile(request, path) {
  const file = Object.hasOwn(files, path) ? files[path] : null;
  if (!file) return new Response('Not found.', { status: 404 });
  // Phones always check for a new version, and get an empty 304 when there isn't one.
  const headers = { 'Content-Type': file.type, 'Cache-Control': 'no-cache', ETag: file.etag };
  if (request.headers.get('If-None-Match')?.includes(file.etag)) return new Response(null, { status: 304, headers });
  return new Response(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)), { headers });
}

const secure = (response) => {
  const res = new Response(response.body, response);
  res.headers.set('Referrer-Policy', 'no-referrer'); // the link is the login, so never leak it
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
  return res;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return secure(await handleApi(request, env, url.pathname));
      const link = url.pathname.match(/^\/u\/([\w-]{20,64})(\/manifest\.webmanifest)?$/);
      if (link?.[2]) return secure(manifest(link[1]));
      if (link) return secure(serveFile(request, '/'));
      return secure(serveFile(request, url.pathname));
    } catch (error) {
      console.error(error);
      return secure(fail(500, 'Something went wrong on the server.'));
    }
  },
};
