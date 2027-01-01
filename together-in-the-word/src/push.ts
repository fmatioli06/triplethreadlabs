// Web push: RFC 8291 message encryption and RFC 8292 (VAPID) sign-in, using only WebCrypto.
const enc = new TextEncoder();
export const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
export interface Device { endpoint: string; p256dh: string; auth: string }
export interface Keys { public: string; private: string; contact: string } // public: 65-byte point, private: 32-byte scalar, both base64url

// Only real push services. Anything else would let a member aim our server at an address of their choice.
export function allowedEndpoint(url: string, testHost?: string) {
  try { const u = new URL(url); if (testHost && u.host === testHost) return true;
    return u.protocol === 'https:' && !u.port && /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/.test(u.hostname); } catch { return false; }
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, length * 8));
}
async function encrypt(d: Device, text: string) {
  const theirs = unb64(d.p256dh), pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), peer = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer } as any, pair.privateKey, 256));
  const ikm = await hkdf(unb64(d.auth), secret, join(enc.encode('WebPush: info\0'), theirs, ours), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}
async function vapid(keys: Keys, origin: string) {
  const pub = unb64(keys.public), key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)), d: keys.private }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o: object) => b64(enc.encode(JSON.stringify(o))), head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: keys.contact });
  return `vapid t=${head}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)))}, k=${keys.public}`;
}
// Sends one message to many devices. Returns the endpoints that no longer exist.
export async function pushAll(keys: Keys, devices: Device[], message: { title: string; body: string; url: string; tag: string }) {
  const auth: Record<string, Promise<string>> = {}, text = JSON.stringify(message), gone: string[] = []; let sent = 0;
  await Promise.all(devices.slice(0, 40).map(async d => { try {
    const origin = new URL(d.endpoint).origin, r = await fetch(d.endpoint, { method: 'POST', headers: { authorization: await (auth[origin] ??= vapid(keys, origin)), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '43200', urgency: 'normal' }, body: await encrypt(d, text) });
    if (r.status === 404 || r.status === 410) gone.push(d.endpoint); else if (r.ok) sent++; else console.error('push', r.status, (await r.text()).slice(0, 200));
  } catch (e: any) { console.error('push', e.message); } }));
  return { gone, sent };
}
