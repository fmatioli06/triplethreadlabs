// Gate for the member-only parts of /insiders/.
//
// This middleware file sits at functions/insiders/_middleware.js, so
// Cloudflare Pages runs it for EVERY /insiders/* request. Most of those
// routes are public (the join page, the sign-in form, the API endpoints),
// so the first job here is deciding what is actually gated:
//
//   GATED:  /insiders/shelf/  and anything under it
//           /insiders/rush/   (the interactive rush tool, a member page,
//                              never public and never a download)
//           /insiders/approval-templates/, /insiders/profit-check/ and
//           /insiders/garment-policy/ and /insiders/job-breakdown/
//           (member resource pages)
//           /insiders/files/* (direct file routes, if any are ever added)
//   OPEN:   everything else under /insiders/
//
// Outcomes for a gated route:
//   * No valid session            -> redirect to /insiders/ (the join page,
//                                     which carries the sign-in form)
//   * Session, membership lapsed  -> a locked page (200-level HTML, below),
//                                     never a raw error, with the way back in
//   * Session, membership open    -> through to the real page
//
// The download endpoints are NOT behind this middleware (they live under
// /insiders/api/), so they re-check membership themselves. Defense in depth:
// a gate bug here must not be able to leak a file on its own.

import { getSessionContext, memberAccess } from './_lib/auth.js';

function isGatedPath(pathname) {
  return (
    pathname === '/insiders/shelf' ||
    pathname.startsWith('/insiders/shelf/') ||
    pathname === '/insiders/rush' ||
    pathname.startsWith('/insiders/rush/') ||
    pathname === '/insiders/approval-templates' ||
    pathname.startsWith('/insiders/approval-templates/') ||
    pathname === '/insiders/profit-check' ||
    pathname.startsWith('/insiders/profit-check/') ||
    pathname === '/insiders/garment-policy' ||
    pathname.startsWith('/insiders/garment-policy/') ||
    pathname === '/insiders/job-breakdown' ||
    pathname.startsWith('/insiders/job-breakdown/') ||
    pathname === '/insiders/pricing-calculator' ||
    pathname.startsWith('/insiders/pricing-calculator/') ||
    pathname === '/insiders/cap-checklist' ||
    pathname.startsWith('/insiders/cap-checklist/') ||
    pathname === '/insiders/get-set-up' ||
    pathname.startsWith('/insiders/get-set-up/') ||
    pathname === '/insiders/website-setup' ||
    pathname.startsWith('/insiders/website-setup/') ||
    pathname === '/insiders/gang-sheet-builder' ||
    pathname.startsWith('/insiders/gang-sheet-builder/') ||
    pathname.startsWith('/insiders/files/')
  );
}

function lockedPage(email) {
  // Self-contained on purpose: this response replaces the shelf page, so it
  // cannot rely on the shelf's own assets being reachable.
  const safeEmail = String(email || '').replace(/[<>&"]/g, '');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Membership paused | Triple Thread Insiders</title>
</head>
<body style="margin:0;font-family:system-ui,sans-serif;background:#17181A;color:#F2F2F0;">
<main style="max-width:560px;margin:0 auto;padding:64px 24px;">
  <h1 style="font-size:28px;line-height:1.2;">Your shelf is locked right now</h1>
  <p style="line-height:1.6;color:#C9C9C4;">
    You are signed in${safeEmail ? ` as ${safeEmail}` : ''}, but your Triple Thread
    Insiders membership is not active at the moment, so the shelf stays closed.
  </p>
  <p style="line-height:1.6;color:#C9C9C4;">
    If a payment failed, updating your card where you joined reopens the shelf.
    If you canceled and want back in, rejoining with the same email restores
    your access, no new account needed.
  </p>
  <p style="margin-top:28px;">
    <a href="https://payhip.com/TripleThreadLabs/b-account/settings?tab=subscriptions" style="display:inline-block;background:#2D7A4F;color:#fff;padding:12px 22px;border-radius:6px;text-decoration:none;">Manage or restart my membership</a>
    <a href="/insiders/api/signout" style="display:inline-block;margin-left:12px;color:#C9C9C4;">Sign out</a>
  </p>
</main>
</body>
</html>`;
  return new Response(html, {
    status: 403,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  if (!isGatedPath(url.pathname)) return next();

  const session = await getSessionContext(request, env);
  if (!session) {
    // Signed out: the join page is the front door, and it carries sign-in.
    return Response.redirect(`${url.origin}/insiders/signin/`, 302);
  }

  const access = memberAccess(session.member);
  if (!access.allowed) {
    return lockedPage(session.user.email);
  }

  // Stash who this is for any downstream function that wants it.
  context.data.insidersUser = session.user;
  context.data.insidersMember = session.member;
  const res = await next();
  return personalize(res, session);
}

// Fill [data-member="..."] slots in member pages with the signed-in member's
// own details, so nobody sees a hardcoded name. The members table has no
// name column, so the email stands in for one.
function personalize(res, session) {
  const type = res.headers.get('Content-Type') || '';
  if (!type.includes('text/html')) return res;

  const email = (session.user && session.user.email) || '';
  const member = session.member || {};
  const joined = member.joined_at ? new Date(member.joined_at * 1000) : null;
  const fmt = (opts) => joined.toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
  const values = {
    email: email || 'Member',
    initial: (email.charAt(0) || 'M').toUpperCase(),
    since: joined ? `Member since ${fmt({ month: 'long', year: 'numeric' })}` : 'Insider',
    'since-short': joined ? fmt({ month: 'short', year: 'numeric' }).toUpperCase() : '\u2014',
    status: { active: 'Active', past_due: 'Payment due', canceled: 'Canceled' }[member.status] || 'Active',
  };

  const out = new HTMLRewriter()
    .on('[data-member]', {
      element(el) {
        const key = el.getAttribute('data-member');
        if (Object.prototype.hasOwnProperty.call(values, key)) el.setInnerContent(values[key]);
      },
    })
    .transform(res);

  // Personalized now, so keep it out of shared caches.
  const headers = new Headers(out.headers);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(out.body, { status: out.status, statusText: out.statusText, headers });
}
