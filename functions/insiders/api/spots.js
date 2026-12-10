// GET /insiders/api/spots -> { taken, total } for the founding price.
// Public: the join page fills its founding dots from real member rows, never
// a hardcoded number. Every member row counts, since a founding member keeps
// the price for as long as they stay, except the owner's own test accounts.

import { NOTIFY_TO } from './requests.js';

const TOTAL = 10;
const OWNER_TEST_EMAILS = [NOTIFY_TO, 'fmatioli@me.com'].map((e) => e.toLowerCase());

export async function onRequestGet({ env }) {
  try {
    const marks = OWNER_TEST_EMAILS.map(() => '?').join(', ');
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM members WHERE lower(email) NOT IN (${marks})`)
      .bind(...OWNER_TEST_EMAILS)
      .first();
    const taken = Math.min(TOTAL, Number(row && row.n) || 0);
    return Response.json({ taken, total: TOTAL }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  } catch (e) {
    return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
