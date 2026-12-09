// GET /insiders/api/download-verify?slug=<slug>&exp=<unix>&sig=<hmac>
//
// The dumb, fast half of downloads: validate the signature and the expiry,
// then stream the object out of the private R2 bucket (binding MEMBER_FILES).
// No session check here by design: possession of a valid, unexpired,
// single-purpose signature IS the authorization, the same way a signed
// S3/R2 URL works. Signatures live 15 minutes and are minted only after a
// membership check (see download/[slug].js).

import { nowSeconds } from '../_lib/crypto.js';
import { verifyDownloadSignature } from '../_lib/signing.js';
import { findItem } from '../manifest.js';

function fail(status, text) {
  return new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const slug = url.searchParams.get('slug');
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig');

  if (!slug || !Number.isFinite(exp) || !sig) return fail(400, 'That download link is incomplete.');
  if (exp <= nowSeconds()) return fail(403, 'That download link has expired. Go back to the shelf and tap the file again.');

  const item = findItem(slug);
  if (!item || !item.fileKey) return fail(404, 'That file is not on the shelf.');

  const ok = await verifyDownloadSignature(env, item, exp, sig);
  if (!ok) return fail(403, 'That download link is not valid.');

  const object = await env.MEMBER_FILES.get(item.fileKey);
  if (!object) return fail(404, 'That file is missing from storage. Tell Felipe and he will fix it.');

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('Content-Type', item.contentType || headers.get('Content-Type') || 'application/octet-stream');
  headers.set('Content-Disposition', `attachment; filename="${item.fileName}"`);
  headers.set('Cache-Control', 'private, no-store');
  if (object.size != null) headers.set('Content-Length', String(object.size));
  if (object.httpEtag) headers.set('ETag', object.httpEtag);

  return new Response(object.body, { headers });
}
