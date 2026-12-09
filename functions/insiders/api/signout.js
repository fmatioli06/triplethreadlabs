// /insiders/api/signout
// Deletes the session row (so the cookie is worthless even if copied),
// clears the cookie, and sends the member back to the public Insiders page.
// Accepts GET (a plain link) and POST (a form or fetch) so the shelf can
// use whichever is simpler.

import { clearSessionCookieHeader, destroySession } from '../_lib/auth.js';

async function signOut(context) {
  const { request, env } = context;
  await destroySession(request, env);
  const origin = new URL(request.url).origin;
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/insiders/`,
      'Set-Cookie': clearSessionCookieHeader(),
      'Cache-Control': 'no-store',
    },
  });
}

export const onRequestGet = signOut;
export const onRequestPost = signOut;
