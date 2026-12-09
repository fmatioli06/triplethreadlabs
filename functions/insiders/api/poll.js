// GET  /insiders/api/poll  -> live tallies for the "what's next" poll.
// POST /insiders/api/poll  -> cast or change the member's vote { option }.
//
// One vote per member (poll_votes is keyed by email); voting again moves the
// vote. Tallies are counted from real rows only; nothing is seeded.

import { getSessionContext, memberAccess } from '../_lib/auth.js';
import { nowSeconds } from '../_lib/crypto.js';

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function requireMember(request, env) {
  const ctx = await getSessionContext(request, env);
  if (!ctx || !memberAccess(ctx.member).allowed) return null;
  return ctx;
}

async function tallies(env, email) {
  const opts = await env.DB.prepare('SELECT idx, label FROM poll_options ORDER BY idx').all();
  const counts = await env.DB.prepare(
    'SELECT option_index, COUNT(*) AS n FROM poll_votes GROUP BY option_index',
  ).all();
  const byIdx = {};
  for (const row of counts.results || []) byIdx[row.option_index] = row.n;
  let myVote = null;
  if (email) {
    const mine = await env.DB.prepare('SELECT option_index FROM poll_votes WHERE email = ?')
      .bind(email)
      .first();
    if (mine) myVote = mine.option_index;
  }
  const options = (opts.results || []).map((o) => ({
    idx: o.idx,
    label: o.label,
    votes: byIdx[o.idx] || 0,
  }));
  const total = options.reduce((sum, o) => sum + o.votes, 0);
  return { options, total, myVote };
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const ctx = await requireMember(request, env);
  if (!ctx) return json({ ok: false, error: 'not-signed-in' }, 401);
  const t = await tallies(env, ctx.user.email);
  return json({ ok: true, ...t });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const ctx = await requireMember(request, env);
  if (!ctx) return json({ ok: false, error: 'not-signed-in' }, 401);

  const body = await request.json().catch(() => ({}));
  const option = Number(body.option);
  const valid = await env.DB.prepare('SELECT idx FROM poll_options WHERE idx = ?')
    .bind(option)
    .first();
  if (!valid) return json({ ok: false, error: 'bad-option' }, 400);

  await env.DB.prepare(
    `INSERT INTO poll_votes (email, option_index, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET option_index = excluded.option_index, updated_at = excluded.updated_at`,
  )
    .bind(ctx.user.email, option, nowSeconds())
    .run();

  const t = await tallies(env, ctx.user.email);
  return json({ ok: true, ...t });
}
