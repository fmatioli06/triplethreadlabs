// GET /insiders/api/signin-verify?token=<raw token from the email>
//
// Verifies the token (hash match, unused, unexpired, membership still open),
// burns it, creates a 30-day session, sets the session cookie, and redirects
// to the shelf. Every failure lands on the sign-in page with a plain reason
// in the query string; there are no raw error pages (spec section 4).

import { normalizeEmail, nowSeconds, sha256Hex } from '../_lib/crypto.js';
import {
  createSession,
  memberAccess,
  sessionCookieHeader,
  SESSION_TTL_SECONDS,
} from '../_lib/auth.js';

function bounce(origin, reason) {
  return Response.redirect(`${origin}/insiders/signin/?error=${reason}`, 302);
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = url.origin;
  const rawToken = url.searchParams.get('token');
  if (!rawToken) return bounce(origin, 'missing-link');

  const tokenHash = await sha256Hex(rawToken);
  const link = await env.DB.prepare('SELECT * FROM magic_links WHERE token_hash = ?')
    .bind(tokenHash)
    .first();

  if (!link) return bounce(origin, 'bad-link');
  if (link.used_at) return bounce(origin, 'used-link');
  if (link.expires_at <= nowSeconds()) return bounce(origin, 'expired-link');

  const email = normalizeEmail(link.email);
  const member = await env.DB.prepare('SELECT * FROM members WHERE email = ?')
    .bind(email)
    .first();
  // Membership could have lapsed between requesting the link and clicking it.
  if (!memberAccess(member).allowed) return bounce(origin, 'membership-closed');

  // Burn the link BEFORE creating the session, so a double click or a
  // forwarded email cannot mint two sessions from one link.
  const burned = await env.DB.prepare(
    'UPDATE magic_links SET used_at = ? WHERE id = ? AND used_at IS NULL',
  )
    .bind(nowSeconds(), link.id)
    .run();
  if (!burned.meta || burned.meta.changes === 0) return bounce(origin, 'used-link');

  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?')
    .bind(email)
    .first();
  if (!user) return bounce(origin, 'bad-link');

  const rawSession = await createSession(env, user.id);

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/insiders/shelf/`,
      'Set-Cookie': sessionCookieHeader(rawSession, SESSION_TTL_SECONDS),
      'Cache-Control': 'no-store',
    },
  });
}
