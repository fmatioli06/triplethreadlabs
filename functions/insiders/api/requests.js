// GET  /insiders/api/requests  -> the signed-in member's own requests.
// POST /insiders/api/requests  -> save a new request { what, job, more }.
//
// Requests land in member_requests with status 'Received'; Felipe moves the
// status by hand (D1) as a request progresses. Each new request also emails
// Felipe via Resend so nothing sits unseen. Only signed-in members with open
// access can read or post; everyone else gets a 401.

import { getSessionContext, memberAccess } from '../_lib/auth.js';
import { nowSeconds } from '../_lib/crypto.js';

const JOBS = [
  'Pricing & Profit',
  'Customers & Payments',
  'Embroidery production',
  'DTF',
  'Production & Troubleshooting', // older requests
  'Running Your Shop',
  'Other',
];
// Also the owner's own test account; spots.js leaves it out of the founding count.
export const NOTIFY_TO ='fmatioli06@gmail.com';

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function requireMember(request, env) {
  const ctx = await getSessionContext(request, env);
  if (!ctx || !memberAccess(ctx.member).allowed) return null;
  return ctx;
}

function rowOut(row) {
  return {
    id: row.id,
    what: row.what,
    job: row.job,
    more: row.more,
    status: row.status,
    created_at: row.created_at,
  };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const ctx = await requireMember(request, env);
  if (!ctx) return json({ ok: false, error: 'not-signed-in' }, 401);

  const rows = await env.DB.prepare(
    'SELECT id, what, job, more, status, created_at FROM member_requests WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 50',
  )
    .bind(ctx.user.email)
    .all();
  return json({ ok: true, requests: (rows.results || []).map(rowOut) });
}

async function notify(env, ctx, entry) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return false;
  try {
    const lines = [
      `New Insiders request from ${ctx.user.email}`,
      '',
      `What: ${entry.what}`,
      `Helps with: ${entry.job || 'Other'}`,
    ];
    if (entry.more) lines.push('', entry.more);
    lines.push('', 'It is saved on the member\u2019s Requests tab with status Received.');
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; TTL-Insiders/1.0)',
      },
      body: JSON.stringify({
        from: env.MAIL_FROM,
        to: NOTIFY_TO,
        subject: `Insiders request: ${entry.what.slice(0, 80)}`,
        text: lines.join('\n'),
      }),
    });
    if (!res.ok) console.error('insiders request notify failed', res.status);
    return res.ok;
  } catch (err) {
    console.error('insiders request notify error', err && err.message ? err.message : err);
    return false;
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const ctx = await requireMember(request, env);
  if (!ctx) return json({ ok: false, error: 'not-signed-in' }, 401);

  const body = await request.json().catch(() => ({}));
  const what = String(body.what || '').trim().slice(0, 200);
  const job = JOBS.includes(body.job) ? body.job : 'Other';
  const more = String(body.more || '').trim().slice(0, 2000);
  if (!what) return json({ ok: false, error: 'what-required' }, 400);

  const now = nowSeconds();
  const inserted = await env.DB.prepare(
    'INSERT INTO member_requests (email, what, job, more, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
    .bind(ctx.user.email, what, job, more || null, 'Received', now)
    .run();
  const id = inserted.meta && inserted.meta.last_row_id;
  const emailed = await notify(env, ctx, { what, job, more });

  return json({
    ok: true,
    emailed,
    request: { id, what, job, more: more || null, status: 'Received', created_at: now },
  });
}
