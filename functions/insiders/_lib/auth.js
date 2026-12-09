// Session and member-access helpers, shared by the middleware and the
// download endpoints. Access rules adapted from spec section 7 to the hybrid,
// where Payhip (not Stripe) is the billing truth:
//
//   active    -> shelf open
//   past_due  -> shelf open until period_end + 7 days (the fix-your-card window)
//   canceled  -> shelf open until period_end, then locked
//   no row    -> not a member
//
// period_end in the hybrid is an estimate (+1 month per Payhip "paid" event),
// so treat it as a guide, not gospel. See README open questions.

import { nowSeconds, randomToken, sha256Hex } from './crypto.js';

export const SESSION_COOKIE = 'ttl_insiders_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const MAGIC_LINK_TTL_SECONDS = 15 * 60; // 15 minutes
export const PAST_DUE_GRACE_SECONDS = 7 * 24 * 60 * 60; // 7 days

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function sessionCookieHeader(rawToken, maxAgeSeconds) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/insiders',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  return attrs.join('; ');
}

export function clearSessionCookieHeader() {
  return sessionCookieHeader('', 0);
}

// Returns { user, member } for a valid, unexpired session cookie, else null.
// `member` may be null (signed in once, membership since removed), callers
// must run memberAccess() before opening anything.
export async function getSessionContext(request, env) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const sessionHash = await sha256Hex(raw);
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at AS session_expires_at,
            u.id AS user_id, u.email AS email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.session_hash = ?`,
  )
    .bind(sessionHash)
    .first();
  if (!row || row.session_expires_at <= nowSeconds()) return null;

  const member = await env.DB.prepare('SELECT * FROM members WHERE email = ?')
    .bind(row.email)
    .first();

  return {
    sessionId: row.session_id,
    user: { id: row.user_id, email: row.email },
    member: member || null,
  };
}

// The bouncer. Returns { allowed: boolean, reason: string }.
// reason is for logs and the locked page, never shown as a raw error.
export function memberAccess(member, at = nowSeconds()) {
  if (!member) return { allowed: false, reason: 'not-a-member' };

  if (member.status === 'active') {
    return { allowed: true, reason: 'active' };
  }

  if (member.status === 'past_due') {
    // If Payhip never gave us a period end, fall back to the last update.
    const base = member.period_end || member.updated_at || at;
    if (at <= base + PAST_DUE_GRACE_SECONDS) {
      return { allowed: true, reason: 'past-due-grace' };
    }
    return { allowed: false, reason: 'past-due-expired' };
  }

  if (member.status === 'canceled') {
    if (member.period_end && at <= member.period_end) {
      return { allowed: true, reason: 'canceled-until-period-end' };
    }
    return { allowed: false, reason: 'canceled' };
  }

  return { allowed: false, reason: 'unknown-status' };
}

// Create a session row for a user and return the raw token for the cookie.
export async function createSession(env, userId) {
  const raw = randomToken();
  const hash = await sha256Hex(raw);
  const now = nowSeconds();
  await env.DB.prepare(
    'INSERT INTO sessions (session_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind(hash, userId, now + SESSION_TTL_SECONDS, now)
    .run();
  return raw;
}

export async function destroySession(request, env) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (!raw) return;
  const hash = await sha256Hex(raw);
  await env.DB.prepare('DELETE FROM sessions WHERE session_hash = ?').bind(hash).run();
}
