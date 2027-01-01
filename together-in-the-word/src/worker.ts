// Together in the Word: API. Static files are served by the assets binding; only /api/* reaches this code.
interface Env { DB: D1Database; ASSETS: Fetcher; SETUP_CODE?: string; RESEND_API_KEY?: string; EMAIL_FROM?: string; EMAIL_API_URL?: string }
interface Me { id: string; email: string; name: string; color: number; photo: number | null; role: 'admin' | 'member'; group: string; mustVerify: boolean; pw_salt: string; pw_hash: string; session: string; renew?: string }
interface Ctx { db: D1Database; env: Env; body: any; p: string[]; ip: string; origin: string; me: Me }
type Reply = [unknown, Record<string, string>?, number?];
type Handler = (c: Ctx) => Promise<Reply | Response>;
const DAYS = 730;
const EMOJI = ['❤️', '🙏', '🙌', '💡'];
const COOKIE = '__Host-titw';
const SESSION_MS = 180 * 864e5;
const RESET_MS = 48 * 36e5;

class Fail extends Error { constructor(public status: number, message: string, public extra: object = {}) { super(message); } }
function need(ok: unknown, status: number, message: string): asserts ok { if (!ok) throw new Fail(status, message); }

/* ---------- small helpers ---------- */
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (s: string) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
function sameText(a: string, b: string) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return d === 0; }
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

// The browser stretches the password (PBKDF2, 600,000 rounds) and sends only the result, so
// the password itself never reaches the server. We salt and hash that result again before storing it.
const hashKey = (salt: string, key: string) => sha(salt + '.' + key);
const cleanKey = (k: unknown): string => { need(typeof k === 'string' && /^[\w-]{43}$/.test(k), 400, 'Something went wrong with that password. Try again.'); return k; };
const cleanText = (x: unknown, max: number, label: string): string => {
  need(typeof x === 'string', 400, `${label} is missing.`);
  const s = x.replace(/\r\n/g, '\n').trim();
  need(s, 400, `${label} is empty.`); need(s.length <= max, 400, `${label} is too long. Keep it under ${max} characters.`);
  return s;
};
const cleanEmail = (e: unknown): string => { const m = String(e || '').trim().toLowerCase(); need(m.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(m), 400, 'Check the email address.'); return m; };
const validDate = (s: string) => { const d = new Date(s + 'T00:00:00Z'); return !isNaN(+d) && d.toISOString().slice(0, 10) === s; };
const cleanDate = (s: any): string => { need(/^\d{4}-\d\d-\d\d$/.test(s || '') && validDate(s), 400, 'Check the start date.'); return s; };
const cleanDay = (x: unknown): number => { const n = Number(x); need(Number.isInteger(n) && n >= 1 && n <= DAYS, 400, 'That day is not in the plan.'); return n; };
const cleanColor = (c: any): number => (Number.isInteger(c) && c >= 0 && c < 8 ? c : 0);

async function throttle(db: D1Database, bucket: string, max: number, minutes: number) {
  const now = Date.now();
  const r: any = await db.prepare(`INSERT INTO attempts (bucket, count, resets_at) VALUES (?1, 1, ?2)
    ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN resets_at < ?3 THEN 1 ELSE count + 1 END,
    resets_at = CASE WHEN resets_at < ?3 THEN ?2 ELSE resets_at END RETURNING count`).bind(bucket, now + minutes * 6e4, now).first();
  need(r.count <= max, 429, 'Too many tries. Wait a few minutes and try again.');
}

const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
async function startSession(db: D1Database, userId: string) {
  const token = randomToken();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha(token), userId, Date.now(), Date.now() + SESSION_MS).run();
  return { 'set-cookie': cookie(token, SESSION_MS / 1000) };
}
async function currentUser(req: Request, db: D1Database): Promise<Me | null> {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`));
  if (!m) return null;
  const hash = await sha(m[1]), now = Date.now();
  // No active membership means no access, whatever else the account holds.
  const u: any = await db.prepare(`SELECT u.*, m.role, m.group_id, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
    JOIN memberships m ON m.user_id = u.id AND m.status = 'active' WHERE s.token_hash = ? AND s.expires_at > ? ORDER BY m.joined_at LIMIT 1`).bind(hash, now).first();
  if (!u) return null;
  const me: Me = { id: u.id, email: u.email, name: u.name, color: u.color, photo: u.photo, role: u.role, group: u.group_id, mustVerify: !!u.must_verify, pw_salt: u.pw_salt, pw_hash: u.pw_hash, session: hash };
  if (u.expires_at - now < SESSION_MS - 7 * 864e5) { // keep regular readers signed in
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_MS, hash).run();
    me.renew = cookie(m[1], SESSION_MS / 1000);
  }
  return me;
}
const publicUser = (u: Me) => ({ id: u.id, name: u.name, email: u.email, color: u.color, photo: u.photo, role: u.role });

/* ---------- email (optional: switches on when RESEND_API_KEY and EMAIL_FROM are set) ---------- */
const emailOn = (env: Env) => !!(env.RESEND_API_KEY && env.EMAIL_FROM);
async function sendEmail(env: Env, to: string, subject: string, text: string) {
  const r = await fetch(env.EMAIL_API_URL || 'https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject, text }) });
  if (!r.ok) { console.error('email', r.status, await r.text()); throw new Fail(502, 'The email could not be sent. Try again in a few minutes.'); }
}
async function sendCode(db: D1Database, env: Env, userId: string, email: string) {
  await throttle(db, 'code:' + userId, 5, 30);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
  await db.prepare('INSERT OR REPLACE INTO email_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)').bind(userId, await sha(userId + code), Date.now() + 30 * 6e4).run();
  await sendEmail(env, email, `${code} is your Together in the Word code`, `Your code is ${code}\n\nEnter it in the app to finish setting up your account. It works for 30 minutes.\n\nIf you did not ask for this, you can ignore it.`);
}
async function newReset(db: D1Database, userId: string, ms: number) {
  const token = randomToken();
  await db.batch([db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(userId), db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now() + ms)]);
  return token;
}

async function newUser(db: D1Database, env: Env, body: any) {
  const name = cleanText(body.name, 40, 'Your name'), email = cleanEmail(body.email), key = cleanKey(body.key);
  const id = crypto.randomUUID(), salt = randomToken(16);
  return { id, email, stmt: db.prepare('INSERT INTO users (id, email, name, color, pw_salt, pw_hash, must_verify, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, email, name, cleanColor(body.color), salt, await hashKey(salt, key), emailOn(env) ? 1 : 0, Date.now()) };
}
const membership = (db: D1Database, group: string, user: string, role: string) => db.prepare('INSERT INTO memberships (group_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').bind(group, user, role, Date.now());
const LIVE_INVITE = 'revoked_at IS NULL AND uses < max_uses AND expires_at > ?';
const DEAD_INVITE = 'This invitation has expired or was already used. Ask your group for a new one.';

/* ---------- routes anyone can call ---------- */
const open: Record<string, Handler> = {
  async 'POST /setup'({ db, body, env, ip }) {
    await throttle(db, 'setup:' + ip, 10, 15);
    need(env.SETUP_CODE && env.SETUP_CODE.length >= 12, 503, 'This site has no setup code yet. Set SETUP_CODE first.');
    need(typeof body.code === 'string' && sameText(await sha(body.code.trim()), await sha(env.SETUP_CODE)), 403, 'That setup code is not right.');
    need(!(await db.prepare('SELECT 1 FROM groups').first()), 409, 'This group is already set up. Sign in instead.');
    const name = cleanText(body.groupName, 60, 'The group name'), start = cleanDate(body.startDate), group = crypto.randomUUID(), now = Date.now();
    const u = await newUser(db, env, body);
    await db.batch([db.prepare('INSERT INTO groups (id, name, created_at) VALUES (?, ?, ?)').bind(group, name, now),
      db.prepare('INSERT INTO group_settings (group_id, start_date, updated_at) VALUES (?, ?, ?)').bind(group, start, now), u.stmt, membership(db, group, u.id, 'admin')]);
    if (emailOn(env)) await sendCode(db, env, u.id, u.email).catch(e => console.error(e.message));
    return [{ ok: true }, await startSession(db, u.id)];
  },
  async 'POST /invite'({ db, body, ip }) {
    await throttle(db, 'invite:' + ip, 60, 15);
    const g: any = await db.prepare(`SELECT g.name, s.start_date, i.email FROM invitations i JOIN groups g ON g.id = i.group_id JOIN group_settings s ON s.group_id = g.id WHERE i.token_hash = ? AND ${LIVE_INVITE}`).bind(await sha(String(body.token || '')), Date.now()).first();
    need(g, 404, DEAD_INVITE);
    return [{ groupName: g.name, startDate: g.start_date, email: g.email }];
  },
  async 'POST /join'({ db, body, env, ip }) {
    await throttle(db, 'join:' + ip, 30, 15);
    const hash = await sha(String(body.token || '')), u = await newUser(db, env, body);
    const i: any = await db.prepare(`SELECT id, group_id, email FROM invitations WHERE token_hash = ? AND ${LIVE_INVITE}`).bind(hash, Date.now()).first();
    need(i, 404, DEAD_INVITE);
    need(!i.email || i.email === u.email, 403, 'This invitation was made for a different email address.');
    need(!(await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(u.email).first()), 409, 'That email already has an account. Sign in instead.');
    // Claim a place first, so two people cannot share a single-use link.
    need(await db.prepare(`UPDATE invitations SET uses = uses + 1 WHERE id = ? AND ${LIVE_INVITE} RETURNING id`).bind(i.id, Date.now()).first(), 404, DEAD_INVITE);
    try { await db.batch([u.stmt, membership(db, i.group_id, u.id, 'member')]); }
    catch (e) { await db.prepare('UPDATE invitations SET uses = uses - 1 WHERE id = ?').bind(i.id).run(); throw e; }
    if (emailOn(env)) await sendCode(db, env, u.id, u.email).catch(e => console.error(e.message));
    return [{ ok: true }, await startSession(db, u.id)];
  },
  async 'POST /login'({ db, body, ip }) {
    const email = cleanEmail(body.email), key = cleanKey(body.key);
    await throttle(db, 'login-ip:' + ip, 60, 15);
    await throttle(db, 'login:' + email, 10, 15);
    const u: any = await db.prepare("SELECT u.id, u.pw_salt, u.pw_hash, EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id AND m.status = 'active') AS active FROM users u WHERE email = ?").bind(email).first();
    const good = sameText(await hashKey(u?.pw_salt || 'none', key), u?.pw_hash || 'none');
    need(u && good && u.active, 401, 'That email and password do not match an account here.');
    await db.prepare('DELETE FROM attempts WHERE bucket = ?').bind('login:' + email).run();
    return [{ ok: true }, await startSession(db, u.id)];
  },
  async 'GET /config'({ env }) { return [{ email: emailOn(env) }]; },
  async 'POST /forgot'({ db, body, env, ip, origin }) {
    const email = cleanEmail(body.email);
    need(emailOn(env), 503, 'Ask your group admin for a reset link.');
    await throttle(db, 'forgot-ip:' + ip, 10, 15);
    await throttle(db, 'forgot:' + email, 3, 30);
    const u: any = await db.prepare("SELECT u.id FROM users u JOIN memberships m ON m.user_id = u.id AND m.status = 'active' WHERE u.email = ?").bind(email).first();
    if (u) await sendEmail(env, email, 'Reset your Together in the Word password', `Open this link to choose a new password:\n\n${origin}/reset#${await newReset(db, u.id, 36e5)}\n\nIt works once, for one hour. If you did not ask for this, you can ignore it.`).catch(e => console.error(e.message));
    return [{ ok: true }]; // same answer either way, so nobody can test which emails have accounts
  },
  async 'POST /reset/check'({ db, body, ip }) {
    await throttle(db, 'reset:' + ip, 30, 15);
    const u = await resetUser(db, body.token);
    return [{ email: u.email, name: u.name }];
  },
  async 'POST /reset'({ db, body, ip }) {
    await throttle(db, 'reset:' + ip, 30, 15);
    const u = await resetUser(db, body.token), salt = randomToken(16);
    await db.batch([
      db.prepare('UPDATE users SET pw_salt = ?, pw_hash = ? WHERE id = ?').bind(salt, await hashKey(salt, cleanKey(body.key)), u.id),
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(u.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
      db.prepare('DELETE FROM attempts WHERE bucket = ?').bind('login:' + u.email)
    ]);
    return [{ ok: true }, await startSession(db, u.id)];
  }
};
async function resetUser(db: D1Database, token: unknown): Promise<any> {
  const u = await db.prepare(`SELECT u.id, u.email, u.name FROM password_resets r JOIN users u ON u.id = r.user_id JOIN memberships m ON m.user_id = u.id AND m.status = 'active'
    WHERE r.token_hash = ? AND r.expires_at > ?`).bind(await sha(String(token || '')), Date.now()).first();
  need(u, 404, 'This reset link has expired or was already used. Ask for a new one.');
  return u;
}

/* ---------- signed in, but the email may still need confirming ---------- */
const pending: Record<string, Handler> = {
  async 'POST /verify'({ db, me, body }) {
    await throttle(db, 'verify:' + me.id, 8, 30);
    need(await db.prepare('DELETE FROM email_codes WHERE user_id = ? AND code_hash = ? AND expires_at > ? RETURNING user_id').bind(me.id, await sha(me.id + String(body.code || '').replace(/\s/g, '')), Date.now()).first(), 400, 'That code is not right, or it has expired.');
    await db.prepare('UPDATE users SET must_verify = 0 WHERE id = ?').bind(me.id).run();
    return [{ ok: true }];
  },
  async 'POST /verify/resend'({ db, env, me }) { need(me.mustVerify && emailOn(env), 400, 'Your email is already confirmed.'); await sendCode(db, env, me.id, me.email); return [{ ok: true }]; },
  async 'POST /logout'({ db, me }) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.session).run();
    return [{ ok: true }, { 'set-cookie': cookie('', 0) }];
  }
};

/* ---------- routes for members ---------- */
const member: Record<string, Handler> = {
  async 'GET /state'({ db, me }) {
    const [g, p]: any[] = await db.batch([
      db.prepare('SELECT g.name, s.start_date FROM groups g JOIN group_settings s ON s.group_id = g.id WHERE g.id = ?').bind(me.group),
      db.prepare('SELECT day, ot, nt FROM completions WHERE group_id = ? AND user_id = ?').bind(me.group, me.id)]);
    return [{ me: publicUser(me), group: { name: g.results[0].name, startDate: g.results[0].start_date }, progress: Object.fromEntries(p.results.map((r: any) => [r.day, r.ot + r.nt * 2])) }];
  },
  async 'GET /group'({ db, me }) {
    const boss = me.role === 'admin';
    const [m, p, c, i]: any[] = await db.batch([
      db.prepare(`SELECT u.id, u.name, u.color, u.photo, u.email, m.role, m.status FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ${boss ? '' : "AND m.status = 'active'"} ORDER BY m.joined_at, u.id`).bind(me.group),
      db.prepare('SELECT user_id, SUM(ot + nt) AS parts, SUM(ot * nt) AS days FROM completions WHERE group_id = ? GROUP BY user_id').bind(me.group),
      db.prepare(`SELECT c.id, c.day, c.user_id, c.body, c.created_at, c.parent_id, u.name, u.color, u.photo FROM comments c JOIN users u ON u.id = c.user_id
        WHERE c.group_id = ? AND c.deleted = 0 ORDER BY c.created_at DESC LIMIT 12`).bind(me.group),
      db.prepare(`SELECT id, email, max_uses, uses, expires_at FROM invitations WHERE group_id = ? AND ${LIVE_INVITE} ORDER BY created_at DESC`).bind(boss ? me.group : '', Date.now())
    ]);
    const by = Object.fromEntries(p.results.map((r: any) => [r.user_id, r]));
    return [{
      members: m.results.map((u: any) => ({ id: u.id, name: u.name, color: u.color, photo: u.photo, role: u.role, removed: u.status !== 'active', ...(boss && { email: u.email }), parts: by[u.id]?.parts || 0, days: by[u.id]?.days || 0 })),
      recent: c.results.map((x: any) => ({ id: x.id, day: x.day, userId: x.user_id, name: x.name, color: x.color, photo: x.photo, body: x.body.slice(0, 220), reply: !!x.parent_id, at: x.created_at })),
      ...(boss && { invites: i.results.map((x: any) => ({ id: x.id, email: x.email, left: x.max_uses - x.uses, expiresAt: x.expires_at })) })
    }];
  },
  async 'GET /day/:n'({ db, me, p }) {
    const day = cleanDay(p[0]);
    const [who, note, cs, rs]: any[] = await db.batch([
      db.prepare(`SELECT u.id, u.name, u.color, u.photo, COALESCE(p.ot, 0) AS ot, COALESCE(p.nt, 0) AS nt FROM memberships m JOIN users u ON u.id = m.user_id
        LEFT JOIN completions p ON p.group_id = m.group_id AND p.user_id = u.id AND p.day = ? WHERE m.group_id = ? AND m.status = 'active' ORDER BY m.joined_at, u.id`).bind(day, me.group),
      db.prepare('SELECT body, updated_at FROM private_notes WHERE user_id = ? AND day = ?').bind(me.id, day),
      db.prepare('SELECT c.*, u.name, u.color, u.photo FROM comments c JOIN users u ON u.id = c.user_id WHERE c.group_id = ? AND c.day = ? ORDER BY c.created_at, c.id').bind(me.group, day),
      db.prepare('SELECT r.comment_id, r.emoji, r.user_id, u.name FROM reactions r JOIN comments c ON c.id = r.comment_id JOIN users u ON u.id = r.user_id WHERE c.group_id = ? AND c.day = ? ORDER BY r.created_at').bind(me.group, day)
    ]);
    const react: Record<string, Record<string, { n: number; mine: boolean; names: string[] }>> = {};
    for (const r of rs.results) { const e = ((react[r.comment_id] ??= {})[r.emoji] ??= { n: 0, mine: false, names: [] }); e.n++; e.names.push(r.name); if (r.user_id === me.id) e.mine = true; }
    return [{
      who: who.results.map((u: any) => ({ ...u, ot: !!u.ot, nt: !!u.nt })),
      note: note.results[0] ? { body: note.results[0].body, at: note.results[0].updated_at } : { body: '', at: 0 },
      comments: cs.results.map((c: any) => c.deleted
        ? { id: c.id, parentId: c.parent_id, at: c.created_at, deleted: true, reactions: {} }
        : { id: c.id, parentId: c.parent_id, userId: c.user_id, name: c.name, color: c.color, photo: c.photo, body: c.body, at: c.created_at, edited: !!c.edited_at, reactions: react[c.id] || {} })
    }];
  },
  async 'PUT /day/:n/progress'({ db, me, p, body }) {
    const day = cleanDay(p[0]), v = (x: unknown) => (x === undefined ? null : x ? 1 : 0);
    const r: any = await db.prepare(`INSERT INTO completions (group_id, user_id, day, ot, nt, updated_at) VALUES (?1, ?2, ?3, COALESCE(?4, 0), COALESCE(?5, 0), ?6)
      ON CONFLICT (group_id, user_id, day) DO UPDATE SET ot = COALESCE(?4, ot), nt = COALESCE(?5, nt), updated_at = ?6 RETURNING ot, nt`).bind(me.group, me.id, day, v(body.ot), v(body.nt), Date.now()).first();
    return [{ value: r.ot + r.nt * 2 }];
  },
  async 'POST /progress/through'(c) {
    const day = cleanDay(c.body.day);
    await c.db.prepare(`INSERT INTO completions (group_id, user_id, day, ot, nt, updated_at) SELECT ?1, ?2, day, 1, 1, ?4 FROM reading_days WHERE day <= ?3
      ON CONFLICT (group_id, user_id, day) DO UPDATE SET ot = 1, nt = 1, updated_at = ?4 WHERE ot + nt < 2`).bind(c.me.group, c.me.id, day, Date.now()).run();
    return member['GET /state'](c);
  },
  async 'PUT /day/:n/note'({ db, me, p, body }) {
    const day = cleanDay(p[0]), text = String(body.body ?? '');
    need(text.length <= 20000, 400, 'That note is too long. Keep it under 20,000 characters.');
    // Only overwrite the version this device last saw, so two devices cannot silently erase each other.
    const r: any = await db.prepare(`INSERT INTO private_notes (user_id, day, body, updated_at) SELECT ?1, ?2, ?3, ?4 WHERE ?5 = 0 OR EXISTS (SELECT 1 FROM private_notes WHERE user_id = ?1 AND day = ?2)
      ON CONFLICT (user_id, day) DO UPDATE SET body = ?3, updated_at = MAX(?4, updated_at + 1) WHERE updated_at = ?5 RETURNING updated_at`).bind(me.id, day, text, Date.now(), Number(body.base) || 0).first();
    if (!r) {
      const cur: any = await db.prepare('SELECT body, updated_at FROM private_notes WHERE user_id = ? AND day = ?').bind(me.id, day).first();
      throw new Fail(409, 'This note was changed on another device.', { note: { body: cur?.body || '', at: cur?.updated_at || 0 } });
    }
    return [{ at: r.updated_at }];
  },
  async 'POST /day/:n/comments'({ db, me, p, body }) {
    const day = cleanDay(p[0]), text = cleanText(body.body, 4000, 'Your comment');
    await throttle(db, 'comment:' + me.id, 40, 10);
    let parent = null;
    if (body.parentId) {
      const c: any = await db.prepare('SELECT id, parent_id, deleted FROM comments WHERE id = ? AND day = ? AND group_id = ?').bind(String(body.parentId), day, me.group).first();
      need(c && !c.deleted, 404, 'That comment was deleted.');
      parent = c.parent_id || c.id; // one level of replies
    }
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO comments (id, group_id, day, user_id, parent_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, me.group, day, me.id, parent, text, Date.now()).run();
    return [{ id }, {}, 201];
  },
  async 'PATCH /comments/:id'({ db, me, p, body }) {
    const text = cleanText(body.body, 4000, 'Your comment');
    need(await db.prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ? AND user_id = ? AND group_id = ? AND deleted = 0 RETURNING id').bind(text, Date.now(), p[0], me.id, me.group).first(), 403, 'You can only edit your own comments.');
    return [{ ok: true }];
  },
  async 'DELETE /comments/:id'({ db, me, p }) {
    const c: any = await db.prepare('SELECT id, user_id, parent_id, (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS replies FROM comments c WHERE id = ? AND group_id = ? AND deleted = 0').bind(p[0], me.group).first();
    need(c, 404, 'That comment was already deleted.');
    need(c.user_id === me.id || me.role === 'admin', 403, 'You can only delete your own comments.');
    // Wipe the words either way. Keep an empty placeholder only while replies hang from it.
    const steps = c.replies
      ? [db.prepare("UPDATE comments SET deleted = 1, body = '' WHERE id = ?").bind(c.id), db.prepare('DELETE FROM reactions WHERE comment_id = ?').bind(c.id)]
      : [db.prepare('DELETE FROM comments WHERE id = ?').bind(c.id)];
    if (c.parent_id) steps.push(db.prepare('DELETE FROM comments WHERE id = ?1 AND deleted = 1 AND NOT EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = ?1)').bind(c.parent_id));
    await db.batch(steps);
    return [{ ok: true }];
  },
  async 'PUT /comments/:id/reaction'({ db, me, p, body }) {
    need(EMOJI.includes(body.emoji), 400, 'That reaction is not available.');
    if (body.on) await db.prepare('INSERT OR IGNORE INTO reactions (comment_id, user_id, emoji, created_at) SELECT id, ?, ?, ? FROM comments WHERE id = ? AND group_id = ? AND deleted = 0').bind(me.id, body.emoji, Date.now(), p[0], me.group).run();
    else await db.prepare('DELETE FROM reactions WHERE comment_id = ? AND user_id = ? AND emoji = ?').bind(p[0], me.id, body.emoji).run();
    return [{ ok: true }];
  },
  async 'PATCH /me'({ db, me, body }) {
    const name = cleanText(body.name, 40, 'Your name'), color = cleanColor(body.color);
    await db.prepare('UPDATE users SET name = ?, color = ? WHERE id = ?').bind(name, color, me.id).run();
    return [{ me: publicUser({ ...me, name, color }) }];
  },
  async 'PUT /me/photo'({ db, me, body }) {
    if (!body.jpeg) { await db.batch([db.prepare('DELETE FROM photos WHERE user_id = ?').bind(me.id), db.prepare('UPDATE users SET photo = NULL WHERE id = ?').bind(me.id)]); return [{ photo: null }]; }
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(String(body.jpeg)), c => c.charCodeAt(0)); } catch { throw new Fail(400, 'That photo could not be read.'); }
    need(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length < 60000, 400, 'That photo could not be used. Try another one.');
    const photo = Date.now();
    await db.batch([db.prepare('INSERT OR REPLACE INTO photos (user_id, jpeg) VALUES (?, ?)').bind(me.id, bytes), db.prepare('UPDATE users SET photo = ? WHERE id = ?').bind(photo, me.id)]);
    return [{ photo }];
  },
  async 'GET /photo/:id'({ db, me, p }) {
    const r: any = await db.prepare('SELECT ph.jpeg FROM photos ph JOIN memberships m ON m.user_id = ph.user_id AND m.group_id = ? WHERE ph.user_id = ?').bind(me.group, p[0]).first();
    need(r, 404, 'No photo.');
    return new Response(new Uint8Array(r.jpeg), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
  },
  async 'POST /me/password'({ db, me, body }) {
    await checkPassword(db, me, body.oldKey);
    const salt = randomToken(16);
    await db.batch([
      db.prepare('UPDATE users SET pw_salt = ?, pw_hash = ? WHERE id = ?').bind(salt, await hashKey(salt, cleanKey(body.key)), me.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').bind(me.id, me.session)
    ]);
    return [{ ok: true }];
  },
  async 'GET /me/notes'({ db, me }) {
    const r = await db.prepare("SELECT day, body FROM private_notes WHERE user_id = ? AND body <> '' ORDER BY day").bind(me.id).all();
    return [{ notes: r.results }];
  },
  async 'POST /me/delete'({ db, me, body }) {
    await checkPassword(db, me, body.key);
    if (me.role === 'admin') await needAnotherAdmin(db, me.group, me.id);
    // Other people's replies stay: their threads keep an empty placeholder owned by an admin.
    const heir: any = await db.prepare("SELECT user_id AS id FROM memberships WHERE group_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ? LIMIT 1").bind(me.group, me.id).first();
    await db.batch([
      db.prepare("UPDATE comments SET deleted = 1, body = '', user_id = ?2 WHERE user_id = ?1 AND parent_id IS NULL AND EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = comments.id AND r.user_id <> ?1)").bind(me.id, heir.id),
      db.prepare('DELETE FROM reactions WHERE comment_id IN (SELECT id FROM comments WHERE deleted = 1)'),
      db.prepare('DELETE FROM users WHERE id = ?').bind(me.id)
    ]);
    return [{ ok: true }, { 'set-cookie': cookie('', 0) }];
  }
};
async function checkPassword(db: D1Database, me: Me, key: unknown) {
  await throttle(db, 'pw:' + me.id, 10, 15);
  need(sameText(await hashKey(me.pw_salt, cleanKey(key)), me.pw_hash), 403, 'That is not your current password.');
}
async function needAnotherAdmin(db: D1Database, group: string, id: string) {
  need(await db.prepare("SELECT 1 FROM memberships WHERE group_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ?").bind(group, id).first(), 409, 'Make someone else an admin first. The group needs at least one.');
}

/* ---------- routes for admins ---------- */
const admin: Record<string, Handler> = {
  async 'PATCH /admin/group'({ db, me, body }) {
    const name = cleanText(body.name, 60, 'The group name'), start = cleanDate(body.startDate);
    await db.batch([db.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, me.group), db.prepare('UPDATE group_settings SET start_date = ?, updated_at = ? WHERE group_id = ?').bind(start, Date.now(), me.group)]);
    return [{ ok: true }];
  },
  async 'POST /admin/invites'({ db, me, body }) {
    await throttle(db, 'make-invite:' + me.id, 60, 60);
    const email = body.email ? cleanEmail(body.email) : null, uses = email ? 1 : Number(body.uses ?? 1), days = Number(body.days ?? 14), token = randomToken(24);
    need(Number.isInteger(uses) && uses >= 1 && uses <= 30, 400, 'Choose between 1 and 30 people.');
    need(Number.isInteger(days) && days >= 1 && days <= 60, 400, 'Choose between 1 and 60 days.');
    await db.prepare('INSERT INTO invitations (id, group_id, token_hash, email, max_uses, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), me.group, await sha(token), email, uses, Date.now(), Date.now() + days * 864e5).run();
    return [{ token }, {}, 201]; // shown once; only its hash is stored
  },
  async 'DELETE /admin/invites/:id'({ db, me, p }) {
    await db.prepare('UPDATE invitations SET revoked_at = ? WHERE id = ? AND group_id = ? AND revoked_at IS NULL').bind(Date.now(), p[0], me.group).run();
    return [{ ok: true }];
  },
  async 'POST /admin/members/:id'({ db, me, p, body }) {
    const u: any = await db.prepare('SELECT user_id AS id, role, status FROM memberships WHERE user_id = ? AND group_id = ?').bind(p[0], me.group).first();
    need(u, 404, 'That member no longer has an account.');
    const active = u.status === 'active', set = (fields: string) => db.prepare(`UPDATE memberships SET ${fields} WHERE user_id = ? AND group_id = ?`).bind(u.id, me.group);
    switch (body.action) {
      case 'remove':
        need(u.id !== me.id, 400, 'You cannot remove yourself. Delete your account from Profile instead.');
        await db.batch([set("status = 'removed', role = 'member'"), db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id), db.prepare('DELETE FROM password_resets WHERE user_id = ?').bind(u.id)]);
        break;
      case 'restore': await set("status = 'active'").run(); break;
      case 'promote': need(active, 400, 'Let them back in first.'); await set("role = 'admin'").run(); break;
      case 'demote': await needAnotherAdmin(db, me.group, u.id); await set("role = 'member'").run(); break;
      case 'reset': need(active, 400, 'Let them back in first.'); return [{ token: await newReset(db, u.id, RESET_MS) }];
      default: throw new Fail(400, 'Unknown action.');
    }
    return [{ ok: true }];
  }
};

/* ---------- routing ---------- */
const compile = (table: Record<string, Handler>, level: number) => Object.entries(table).map(([k, fn]) => { const [method, path] = k.split(' '); return { method, re: new RegExp('^' + path.replace(/:\w+/g, '([\\w-]+)') + '$'), fn, level }; });
const ROUTES = [...compile(open, 0), ...compile(pending, 1), ...compile(member, 2), ...compile(admin, 3)];

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.slice(4), db = env.DB;
  const route = ROUTES.find(r => r.method === req.method && r.re.test(path));
  need(route, 404, 'Not found.');
  let body: any = {};
  if (req.method !== 'GET') {
    // Other sites cannot send this content type or a matching Origin with our cookie.
    need((req.headers.get('content-type') || '').startsWith('application/json'), 415, 'Send JSON.');
    const origin = req.headers.get('origin');
    need(!origin || origin === url.origin, 403, 'Wrong origin.');
    const text = await req.text();
    need(text.length < 100000, 413, 'That is too large.');
    try { body = JSON.parse(text || '{}'); } catch { throw new Fail(400, 'Could not read that request.'); }
    need(body && typeof body === 'object' && !Array.isArray(body), 400, 'Could not read that request.');
  }
  const me = route.level ? await currentUser(req, db) : null;
  if (route.level) {
    if (!me) throw new Fail(401, 'Sign in to continue.', { needsSetup: !(await db.prepare('SELECT 1 FROM groups').first()) });
    if (route.level > 1 && me.mustVerify) throw new Fail(403, 'Confirm your email first.', { verify: me.email });
    need(route.level < 3 || me.role === 'admin', 403, 'Only group admins can do that.');
  }
  const out = await route.fn({ db, env, body, me: me!, p: path.match(route.re)!.slice(1), ip: req.headers.get('cf-connecting-ip') || 'local', origin: url.origin });
  if (out instanceof Response) return out;
  const [data, headers = {}, status = 200] = out;
  return json(data, status, { ...(me?.renew && !headers['set-cookie'] && { 'set-cookie': me.renew }), ...headers });
}

export default {
  async fetch(req: Request, env: Env) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await handle(req, env); }
    catch (e: any) {
      if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
      if (/UNIQUE constraint/.test(e.message)) return json({ error: 'That is already taken.' }, 409);
      console.error(e.stack || e);
      return json({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  },
  async scheduled(_event: ScheduledController, env: Env) { // daily tidy-up
    const now = Date.now();
    await env.DB.batch(['sessions WHERE expires_at', 'password_resets WHERE expires_at', 'email_codes WHERE expires_at', 'attempts WHERE resets_at'].map(t => env.DB.prepare(`DELETE FROM ${t} < ?`).bind(now)));
  }
};
