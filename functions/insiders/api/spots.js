// GET /insiders/api/spots -> { taken, total } for the founding price.
// Public: the join page fills its founding dots from real member rows, never
// a hardcoded number. Every member row counts, since a founding member keeps
// the price for as long as they stay, except the owner's own test account.

import { NOTIFY_TO as OWNER_EMAIL } from './requests.js';

const TOTAL = 20;

export async function onRequestGet({ env }) {
  try {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM members WHERE lower(email) <> lower(?)')
      .bind(OWNER_EMAIL)
      .first();
    const taken = Math.min(TOTAL, Number(row && row.n) || 0);
    return Response.json({ taken, total: TOTAL }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (e) {
    return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
