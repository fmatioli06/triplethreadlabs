// GET /insiders/api/me -> 200 when the caller is a signed-in member with open
// access, 401 otherwise. Member tools that run in the browser (the gang sheet
// builder) call this on load so a saved copy of the page locks itself.

import { getSessionContext, memberAccess } from '../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const ctx = await getSessionContext(request, env);
  const ok = !!(ctx && memberAccess(ctx.member).allowed);
  return Response.json({ ok }, { status: ok ? 200 : 401, headers: { 'Cache-Control': 'no-store' } });
}
