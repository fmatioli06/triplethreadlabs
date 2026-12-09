// POST /insiders/api/payhip-webhook?secret=<PAYHIP_WEBHOOK_SECRET>
// (or header: X-Webhook-Secret: <PAYHIP_WEBHOOK_SECRET>)
//
// Receives Payhip webhook events and keeps the D1 member roster in step with
// Payhip billing. This is the ONLY writer of member status in the hybrid,
// apart from hand edits during the pilot.
//
// *** HOOKUP-DAY WARNING ***
// Payhip's webhook payload shape is NOT verified in this scaffold. The field
// extraction below is deliberately defensive (it tries the plausible names),
// but before this goes live, send one real test event (Felipe joining his
// own membership is the natural one), read the actual payload from the
// Cloudflare logs, and pin extractEvent() to the real field names. Do not
// trust this parser against production money until that check is done.
//
// Known unknowns to confirm on hookup day:
//   * Does Payhip send an event type/name at all, and what are its values
//     for a membership payment vs a one-time product payment?
//   * Which field carries the product id, the buyer email, and an order or
//     subscription id?
//   * Does Payhip send ANY event on membership cancellation, refund, or a
//     failed renewal? If not, canceled members stay 'active' here until a
//     periodic manual roster check corrects them (see README).
//   * Does Payhip sign webhooks? If it offers a signature header, verify it
//     and drop the shared-secret query param.
//
// Behavior for a "paid" event on the Insiders product:
//   upsert members row: status 'active', joined_at kept from the first
//   event, period_end = now + 1 calendar month (an ESTIMATE; Payhip owns
//   the real renewal date), payhip_order_id from the event.

import { normalizeEmail, nowSeconds, timingSafeEqual, randomToken, sha256Hex } from '../_lib/crypto.js';
import { MAGIC_LINK_TTL_SECONDS } from '../_lib/auth.js';

function addOneMonth(epochSeconds) {
  const d = new Date(epochSeconds * 1000);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return Math.floor(d.getTime() / 1000);
}

// Parse a raw body: JSON first, then form-encoded. Returns a flat-ish object.
function parseBody(rawText) {
  if (!rawText) return {};
  try { return JSON.parse(rawText) || {}; } catch { /* not JSON */ }
  const out = {};
  for (const [key, value] of new URLSearchParams(rawText).entries()) out[key] = value;
  // Some senders nest the real payload in a single field; try to unwrap.
  if (typeof out.data === 'string') {
    try { return JSON.parse(out.data); } catch { /* keep the flat form */ }
  }
  return out;
}

// Pull the fields we need out of Payhip's payload. Shape verified against a
// real 'paid' event on 2026-12-09: top-level { id (order id), email, type },
// and items[0] = { product_key: '58Ek4', product_id: '10873303',
// product_name: 'Triple Thread Insiders' }. The old parser read the order id
// as the product id, so the first real join was ignored as 'other-product'.
// Lifecycle events (refunded, subscription.*) are unverified; fallbacks stay.
function extractEvent(payload) {
  const data = payload.data || payload.object || payload;
  const pick = (...values) => values.find((v) => v !== undefined && v !== null && v !== '');
  const items = (Array.isArray(data.items) && data.items) || (Array.isArray(payload.items) && payload.items) || [];
  const item = items[0] || {};
  const productKeys = items.map((i) => i && i.product_key).filter(Boolean).map(String);

  const eventType = pick(
    payload.event, payload.event_type, payload.type, data.event, data.type, 'paid',
  );
  const email = pick(
    data.email, data.buyer_email, data.customer_email,
    data.buyer && data.buyer.email, payload.buyer_email, payload.email,
  );
  const productId = pick(
    item.product_key, item.product_id,
    data.product_key, data.product_id, data.product && data.product.id, payload.product_id,
  );
  const orderId = pick(
    data.id, data.order_id, data.subscription_id, payload.order_id, payload.id,
  );
  return { eventType: String(eventType), email, productId, orderId, productKeys };
}

// Welcome email for a brand-new member, sent by us (Resend) the moment the
// join lands. Payhip's own email points at the Payhip product page, which is
// a dead end for a member looking for the shelf; this one carries a one-click
// sign-in link straight to the shelf plus the shelf address to bookmark.
// Best effort: a failed send must never fail the webhook.
async function sendWelcomeEmail(env, request, email, now) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return;
  try {
    const rawToken = randomToken();
    const tokenHash = await sha256Hex(rawToken);
    await env.DB.prepare(
      'INSERT INTO magic_links (token_hash, email, expires_at, used_at, created_at) VALUES (?, ?, ?, NULL, ?)',
    )
      .bind(tokenHash, email, now + MAGIC_LINK_TTL_SECONDS, now)
      .run();

    const origin = new URL(request.url).origin;
    const link = `${origin}/insiders/api/signin-verify?token=${encodeURIComponent(rawToken)}`;
    const shelf = `${origin}/insiders/shelf/`;
    const html = [
      '<p>You&rsquo;re in. Welcome to Triple Thread Insiders.</p>',
      '<p>Your member shelf is where everything lives: templates, tools, and walkthroughs for your shop, in one place.</p>',
      `<p><a href="${link}">Open your shelf</a> &mdash; this sign-in link works once and expires in 15 minutes. After you click it, this browser stays signed in for 30 days.</p>`,
      `<p>Bookmark the shelf: <a href="${shelf}">${shelf}</a>. Any time you need back in, open it and request a fresh sign-in link with this email.</p>`,
      '<p>&mdash; Felipe, Triple Thread Labs</p>',
    ].join('\n');
    const text = [
      "You're in. Welcome to Triple Thread Insiders.",
      '',
      'Your member shelf is where everything lives: templates, tools, and walkthroughs for your shop, in one place.',
      '',
      `Open your shelf: ${link}`,
      'This sign-in link works once and expires in 15 minutes. After you click it, this browser stays signed in for 30 days.',
      '',
      `Bookmark the shelf: ${shelf}`,
      'Any time you need back in, open it and request a fresh sign-in link with this email.',
      '',
      '- Felipe, Triple Thread Labs',
    ].join('\n');

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; TTL-Insiders/1.0)',
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: email,
        subject: 'Welcome to Triple Thread Insiders: your shelf is ready',
        html,
        text,
      }),
    });
    if (!res.ok) console.error('insiders welcome email failed', res.status);
  } catch (err) {
    console.error('insiders welcome email error', err && err.message ? err.message : err);
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  // Shared-secret gate. Timing-safe compare; reject before parsing further.
  const provided = url.searchParams.get('secret') || request.headers.get('X-Webhook-Secret') || '';
  if (!env.PAYHIP_WEBHOOK_SECRET || !timingSafeEqual(provided, env.PAYHIP_WEBHOOK_SECRET)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const rawText = await request.text().catch(() => '');
  const payload = parseBody(rawText);
  const event = extractEvent(payload);

  // Record every authorized event so the real Payhip payload shape can be
  // verified against extractEvent() after the first live events land.
  try {
    await env.DB.prepare(
      'INSERT INTO webhook_events (received_at, event_type, product_id, email, raw) VALUES (?, ?, ?, ?, ?)',
    )
      .bind(
        nowSeconds(),
        event.eventType || null,
        event.productId ? String(event.productId) : null,
        event.email ? normalizeEmail(event.email) : null,
        rawText.slice(0, 8000),
      )
      .run();
  } catch (err) {
    console.error('payhip-webhook: event log failed', err);
  }

  // Until the payload is verified, log the shape (keys only, no secrets, no
  // full emails) so hookup day can pin the parser quickly.
  console.log('payhip-webhook', JSON.stringify({
    eventType: event.eventType,
    productId: event.productId || null,
    hasEmail: Boolean(event.email),
    topLevelKeys: Object.keys(payload || {}),
  }));

  // Only the Insiders product touches the roster. Other products on the same
  // Payhip account (every tool Felipe sells) must be ignored, loudly in logs
  // and silently in the response, so Payhip does not retry forever.
  const expectedProduct = env.PAYHIP_INSIDERS_PRODUCT_ID || '58Ek4';
  if (event.productKeys && event.productKeys.length) {
    if (!event.productKeys.includes(String(expectedProduct))) {
      return Response.json({ ok: true, ignored: 'other-product' });
    }
  } else if (event.productId && String(event.productId) !== String(expectedProduct)) {
    return Response.json({ ok: true, ignored: 'other-product' });
  }

  const email = normalizeEmail(event.email);
  if (!email) {
    // A paid event we cannot attribute. Answer 200 so Payhip stops retrying,
    // but make it findable in logs; a human reconciles this on hookup day.
    console.error('payhip-webhook: paid event with no buyer email', event.eventType);
    return Response.json({ ok: true, ignored: 'no-email' });
  }

  const type = event.eventType.toLowerCase();
  const now = nowSeconds();

  // Tentative lifecycle handling: only act on words we actually see in a
  // real payload. 'paid' is the one event the task spec guarantees.
  if (type.includes('refund') || type.includes('cancel') || type.includes('deleted')) {
    await env.DB.prepare(
      `UPDATE members SET status = 'canceled', updated_at = ? WHERE email = ?`,
    ).bind(now, email).run();
    return Response.json({ ok: true, action: 'canceled' });
  }
  if (type.includes('fail') || type.includes('past_due') || type.includes('pastdue')) {
    await env.DB.prepare(
      `UPDATE members SET status = 'past_due', updated_at = ? WHERE email = ?`,
    ).bind(now, email).run();
    return Response.json({ ok: true, action: 'past-due' });
  }

  // Default path: treat it as a payment. Upsert as active. A member row
  // that does not exist yet means a brand-new join: send our welcome email.
  const existing = await env.DB.prepare('SELECT email FROM members WHERE email = ?')
    .bind(email)
    .first();

  await env.DB.prepare(
    'INSERT INTO users (email, created_at) VALUES (?, ?) ON CONFLICT (email) DO NOTHING',
  ).bind(email, now).run();

  await env.DB.prepare(
    `INSERT INTO members (email, status, payhip_order_id, joined_at, period_end, updated_at)
     VALUES (?, 'active', ?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET
       status = 'active',
       payhip_order_id = excluded.payhip_order_id,
       period_end = excluded.period_end,
       updated_at = excluded.updated_at`,
  )
    .bind(email, event.orderId ? String(event.orderId) : null, now, addOneMonth(now), now)
    .run();

  if (!existing) await sendWelcomeEmail(env, request, email, now);

  return Response.json({ ok: true, action: 'activated' });
}
