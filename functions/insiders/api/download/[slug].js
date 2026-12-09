// GET /insiders/api/download/<slug>
//
// The member-facing download entry point (this is what shelf buttons link to).
// Checks the session and membership itself (API routes are not covered by
// the shelf middleware), logs the download, mints a 15-minute signed URL,
// and redirects to download-verify, which streams the file from R2.
//
// Signed-out or lapsed callers get the same treatment as the shelf gate:
// signed out goes to the join page, lapsed gets a 403 with plain words.

import { nowSeconds } from '../../_lib/crypto.js';
import { getSessionContext, memberAccess } from '../../_lib/auth.js';
import { DOWNLOAD_TTL_SECONDS, signDownload } from '../../_lib/signing.js';
import { findItem } from '../../manifest.js';

export async function onRequestGet(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);

  const session = await getSessionContext(request, env);
  if (!session) {
    return Response.redirect(`${url.origin}/insiders/signin/`, 302);
  }
  if (!memberAccess(session.member).allowed) {
    return new Response('Your membership is not active right now, so downloads are closed.', {
      status: 403,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const item = findItem(params.slug);
  if (!item || !item.fileKey) {
    return new Response('That file is not on the shelf.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  const exp = nowSeconds() + DOWNLOAD_TTL_SECONDS;
  const sig = await signDownload(env, item, exp);

  // Log at mint time: this is the moment a member actually asked for the file.
  await env.DB.prepare('INSERT INTO downloads (user_id, item_slug, ts) VALUES (?, ?, ?)')
    .bind(session.user.id, item.slug, nowSeconds())
    .run();

  const verifyUrl =
    `${url.origin}/insiders/api/download-verify` +
    `?slug=${encodeURIComponent(item.slug)}&exp=${exp}&sig=${sig}`;
  return Response.redirect(verifyUrl, 302);
}
