// Signed download URLs.
//
// Flow: a signed-in member hits /insiders/api/download/<slug>. That endpoint
// checks membership, then redirects to
//   /insiders/api/download-verify?slug=<slug>&exp=<unix>&sig=<hmac>
// where sig = HMAC-SHA256(DOWNLOAD_SECRET, "<slug>.<fileKey>.<exp>").
// download-verify recomputes and compares before streaming anything from R2.
//
// The signature binds the slug AND the R2 key AND the expiry, so a link
// cannot be repointed at another file or stretched past 15 minutes.
// This is a two-hop design on purpose: the mint step is where membership is
// checked and the download is logged; the verify step stays dumb and fast.

import { hmacSha256Hex, timingSafeEqual } from './crypto.js';

export const DOWNLOAD_TTL_SECONDS = 15 * 60; // 15 minutes

function signedPayload(item, exp) {
  return `${item.slug}.${item.fileKey}.${exp}`;
}

export async function signDownload(env, item, exp) {
  return hmacSha256Hex(env.DOWNLOAD_SECRET, signedPayload(item, exp));
}

export async function verifyDownloadSignature(env, item, exp, sig) {
  if (!item || !item.fileKey || !exp || !sig) return false;
  const expected = await signDownload(env, item, exp);
  return timingSafeEqual(expected, sig);
}
