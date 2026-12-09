// Small Web Crypto helpers shared by the Insiders functions.
// No dependencies. Everything here runs in the Cloudflare Workers runtime.

const encoder = new TextEncoder();

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

// Good enough for a sign-in form. Real validation is "the inbox exists",
// which the magic link itself proves.
export function looksLikeEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// A raw token to hand to a person (in an email link or a cookie).
// 32 random bytes, base64url, about 43 characters.
export function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

// SHA-256 hex of a string. Used for magic-link tokens and session ids:
// the database stores only this, never the raw value.
export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return bytesToHex(new Uint8Array(digest));
}

// HMAC-SHA256 hex of `message` under `secret`. Used for download signatures.
export async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(String(message)));
  return bytesToHex(new Uint8Array(sig));
}

// Timing-safe string comparison, so signature and secret checks do not
// leak how many leading characters matched.
export function timingSafeEqual(a, b) {
  const left = String(a || '');
  const right = String(b || '');
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}
