// POST /insiders/api/signin-request
// Body: JSON { "email": "..." } or form field "email".
//
// If the email belongs to a member whose access is currently open, create a
// single-use magic link (15 minutes, hash only in the DB) and email it via
// Resend. The HTTP response is IDENTICAL either way, so this endpoint never
// reveals whether an email is on the member roster.
//
// Rate limiting (pilot grade, in code): at most 3 links per email per
// 15 minutes, counted from the magic_links table. Before real launch traffic,
// add Cloudflare Turnstile on the sign-in form and/or a WAF rate-limit rule
// per IP in front of this route. Do not skip that step if the form is ever
// linked anywhere public beyond the Insiders pages.

import {
  looksLikeEmail,
  normalizeEmail,
  nowSeconds,
  randomToken,
  sha256Hex,
} from '../_lib/crypto.js';
import { MAGIC_LINK_TTL_SECONDS, memberAccess } from '../_lib/auth.js';

const MAX_LINKS_PER_WINDOW = 3;

function genericResponse() {
  return Response.json(
    {
      ok: true,
      message:
        'If that email is on the member list, a sign-in link is on its way. It works once and expires in 15 minutes.',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

async function readPayload(request) {
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.includes('application/json')) {
    const body = await request.json().catch(() => ({}));
    return { email: body.email, turnstileToken: body.turnstileToken || body['cf-turnstile-response'] };
  }
  if (contentType.includes('form')) {
    const form = await request.formData().catch(() => null);
    return {
      email: form ? form.get('email') : null,
      turnstileToken: form ? form.get('cf-turnstile-response') : null,
    };
  }
  return { email: null, turnstileToken: null };
}

// Cloudflare Turnstile check. Enforced only once TURNSTILE_SECRET_KEY is
// set in the Pages environment; until then the endpoint behaves as before
// (in-code rate limit only), so wiring the secret in later needs no deploy
// of this file. When configured, a missing or failed token is a hard stop:
// it reveals nothing about the roster, it just refuses the request.
async function verifyTurnstile(env, token, request) {
  if (!env.TURNSTILE_SECRET_KEY) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({
      secret: env.TURNSTILE_SECRET_KEY,
      response: String(token),
    });
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) body.set('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
    });
    const data = await res.json().catch(() => ({}));
    return data.success === true;
  } catch (err) {
    console.error('Turnstile verify failed', err && err.message ? err.message : err);
    return false;
  }
}

function turnstileResponse() {
  return Response.json(
    { ok: false, message: 'Please complete the check on the page and try again.' },
    { status: 400, headers: { 'Cache-Control': 'no-store' } },
  );
}

async function sendMagicLinkEmail(env, email, link) {
  const from = env.MAIL_FROM; // e.g. "Triple Thread Labs <hello@triplethreadlabs.com>"
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Your Triple Thread Insiders sign-in link',
      text: [
        'Here is your sign-in link for Triple Thread Insiders:',
        '',
        link,
        '',
        'It works once and expires in 15 minutes. If it expires, request a fresh one from the sign-in page.',
        'If you did not ask for this, you can ignore this email.',
        '',
        'Felipe',
        'Triple Thread Labs',
      ].join('\n'),
    }),
  });
  if (!response.ok) {
    // Never surface this to the requester (roster leaking). Log only.
    console.error('Resend send failed', response.status, await response.text());
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const payload = await readPayload(request);
  const email = normalizeEmail(payload.email);

  // Anything malformed still gets the generic response.
  if (!looksLikeEmail(email)) return genericResponse();

  if (!(await verifyTurnstile(env, payload.turnstileToken, request))) {
    return turnstileResponse();
  }

  const member = await env.DB.prepare('SELECT * FROM members WHERE email = ?')
    .bind(email)
    .first();

  // Only members whose access is open today get a link. A lapsed member
  // requesting one hears the same generic line and gets nothing, which is
  // the honest outcome without confirming roster membership to a stranger.
  if (member && memberAccess(member).allowed) {
    const now = nowSeconds();
    const recent = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM magic_links WHERE email = ? AND created_at > ?',
    )
      .bind(email, now - MAGIC_LINK_TTL_SECONDS)
      .first();
    if (!recent || recent.n < MAX_LINKS_PER_WINDOW) {
      // Make sure the identity row exists (sessions hang off users).
      await env.DB.prepare(
        'INSERT INTO users (email, created_at) VALUES (?, ?) ON CONFLICT (email) DO NOTHING',
      )
        .bind(email, now)
        .run();

      const rawToken = randomToken();
      const tokenHash = await sha256Hex(rawToken);
      await env.DB.prepare(
        'INSERT INTO magic_links (token_hash, email, expires_at, used_at, created_at) VALUES (?, ?, ?, NULL, ?)',
      )
        .bind(tokenHash, email, now + MAGIC_LINK_TTL_SECONDS, now)
        .run();

      const origin = new URL(request.url).origin;
      const link = `${origin}/insiders/api/signin-verify?token=${encodeURIComponent(rawToken)}`;
      await sendMagicLinkEmail(env, email, link);
    }
  }

  return genericResponse();
}
