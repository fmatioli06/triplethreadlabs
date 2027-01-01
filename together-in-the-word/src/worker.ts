// Together in the Word: API. Static files are served by the assets binding; only /api/* reaches this code.
import { allowedEndpoint, pushAll, unb64, type Keys } from './push';
import { hook, hubUntil, needsRenewal, refreshPodcast, subscribe } from './recap';

interface Env { DB: D1Database; ASSETS: Fetcher; SETUP_CODE?: string; RESEND_API_KEY?: string; EMAIL_FROM?: string; EMAIL_API_URL?: string; APP_URL?: string; VAPID_PUBLIC?: string; VAPID_PRIVATE?: string; PUSH_TEST_HOST?: string; HUB_URL?: string; FEED_URL?: string }
interface Me { id: string; email: string; name: string; color: number; photo: number | null; role: 'admin' | 'member'; group: string; mustVerify: boolean; version: string; share: boolean; remindAt: string | null; tz: string; notifyReplies: boolean; notifyNews: boolean; pw_salt: string; pw_hash: string; session: string; renew?: string }
interface Ctx { db: D1Database; env: Env; body: any; p: string[]; ip: string; origin: string; me: Me; later: (p: Promise<unknown>) => void }
type Reply = [unknown, Record<string, string>?, number?];
type Handler = (c: Ctx) => Promise<Reply | Response>;
const DAYS = 730;
const EPISODES = 365;
const HEART = '❤️';
const KINDS = ['thought', 'question', 'prayer'];
const VERSIONS = ['NIV', 'ESV', 'NLT', 'CSB', 'NKJV'];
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
const cleanEpisode = (x: unknown): number => { const n = Number(x); need(Number.isInteger(n) && n >= 1 && n <= EPISODES, 400, 'That episode is not in the plan.'); return n; };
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
  const me: Me = { id: u.id, email: u.email, name: u.name, color: u.color, photo: u.photo, role: u.role, group: u.group_id, mustVerify: !!u.must_verify, version: u.version, share: !!u.share, remindAt: u.remind_at, tz: u.tz, notifyReplies: !!u.notify_replies, notifyNews: !!u.notify_news, pw_salt: u.pw_salt, pw_hash: u.pw_hash, session: hash };
  if (u.expires_at - now < SESSION_MS - 7 * 864e5) { // keep regular readers signed in
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_MS, hash).run();
    me.renew = cookie(m[1], SESSION_MS / 1000);
  }
  return me;
}
const publicUser = (u: Me) => ({ id: u.id, name: u.name, email: u.email, color: u.color, photo: u.photo, role: u.role, version: u.version, share: u.share, remindAt: u.remindAt, notifyReplies: u.notifyReplies, notifyNews: u.notifyNews });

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
  async 'GET /state'({ db, me, env }) {
    const [g, p, e, f, n]: any[] = await db.batch([
      db.prepare('SELECT g.name, s.start_date FROM groups g JOIN group_settings s ON s.group_id = g.id WHERE g.id = ?').bind(me.group),
      db.prepare('SELECT kind, n FROM progress WHERE group_id = ? AND user_id = ?').bind(me.group, me.id),
      db.prepare('SELECT episode, video_id, video_title, video_source, podcast_url, podcast_seconds, podcast_season FROM episodes WHERE video_id IS NOT NULL OR updated_at > 0'),
      db.prepare('SELECT day, label, refs, minutes FROM day_fixes'),
      db.prepare('SELECT id, body, created_at FROM announcements WHERE group_id = ? ORDER BY created_at DESC LIMIT 1').bind(me.group)]);
    const of = (kind: string) => p.results.filter((r: any) => r.kind === kind).map((r: any) => r.n);
    return [{
      me: publicUser(me), group: { name: g.results[0].name, startDate: g.results[0].start_date }, read: of('read'), recaps: of('recap'),
      episodes: Object.fromEntries(e.results.map((r: any) => [r.episode, { video: r.video_id, title: r.video_title, source: r.video_source, podcast: r.podcast_url, seconds: r.podcast_seconds, season: r.podcast_season }])),
      fixes: Object.fromEntries(f.results.map((r: any) => [r.day, [r.label, JSON.parse(r.refs), r.minutes]])),
      news: n.results[0] ? { id: n.results[0].id, body: n.results[0].body, at: n.results[0].created_at } : null, pushKey: env.VAPID_PRIVATE ? env.VAPID_PUBLIC : null
    }];
  },
  async 'GET /community'({ db, me }) {
    const [m, p, c, n, k]: any[] = await db.batch([
      db.prepare("SELECT u.id, u.name, u.color, u.photo, u.share, m.role, m.joined_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.status = 'active' ORDER BY m.joined_at, u.id").bind(me.group),
      db.prepare("SELECT user_id, SUM(kind = 'read') AS days, SUM(kind = 'recap') AS recaps FROM progress WHERE group_id = ? GROUP BY user_id").bind(me.group),
      db.prepare(`SELECT c.id, c.day, c.user_id, c.body, c.kind, c.created_at, c.parent_id, u.name, u.color, u.photo, pu.name AS to_name,
        (SELECT COUNT(*) FROM reactions r WHERE r.comment_id = c.id) AS hearts, (SELECT COUNT(*) FROM reactions r WHERE r.comment_id = c.id AND r.user_id = ?2) AS mine, (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id AND r.deleted = 0) AS replies
        FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN comments pc ON pc.id = c.parent_id LEFT JOIN users pu ON pu.id = pc.user_id WHERE c.group_id = ?1 AND c.deleted = 0 ORDER BY c.created_at DESC LIMIT 60`).bind(me.group, me.id),
      db.prepare('SELECT a.id, a.body, a.created_at, u.name FROM announcements a LEFT JOIN users u ON u.id = a.user_id WHERE a.group_id = ? ORDER BY a.created_at DESC LIMIT 10').bind(me.group),
      db.prepare("SELECT k.key, k.created_at, u.id, u.name, u.color, u.photo FROM milestones k JOIN users u ON u.id = k.user_id JOIN memberships m ON m.user_id = u.id AND m.group_id = k.group_id AND m.status = 'active' WHERE k.group_id = ? AND (u.share = 1 OR u.id = ?) ORDER BY k.created_at DESC LIMIT 12").bind(me.group, me.id)
    ]);
    const by = Object.fromEntries(p.results.map((r: any) => [r.user_id, r]));
    return [{
      // Progress leaves the server only for people who chose to share it. That includes admins' view.
      members: m.results.map((u: any) => ({ id: u.id, name: u.name, color: u.color, photo: u.photo, role: u.role, joinedAt: u.joined_at, ...((u.share || u.id === me.id) && { days: by[u.id]?.days || 0, recaps: by[u.id]?.recaps || 0, shared: !!u.share }) })),
      comments: c.results.map((x: any) => ({ id: x.id, day: x.day, userId: x.user_id, name: x.name, color: x.color, photo: x.photo, kind: x.kind, body: x.body.slice(0, 400), replyTo: x.parent_id ? x.to_name : null, at: x.created_at, hearts: x.hearts, mine: !!x.mine, replies: x.replies })),
      news: n.results.map((x: any) => ({ id: x.id, body: x.body, name: x.name, at: x.created_at })),
      milestones: k.results.map((x: any) => ({ key: x.key, at: x.created_at, id: x.id, name: x.name, color: x.color, photo: x.photo }))
    }];
  },
  async 'GET /day/:n'({ db, me, p }) {
    const day = cleanDay(p[0]);
    const [who, cs, rs]: any[] = await db.batch([
      db.prepare(`SELECT u.id, u.name, u.color, u.photo, EXISTS (SELECT 1 FROM progress p WHERE p.group_id = m.group_id AND p.user_id = u.id AND p.kind = 'read' AND p.n = ?) AS done
        FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.status = 'active' AND u.share = 1 ORDER BY m.joined_at, u.id`).bind(day, me.group),
      db.prepare('SELECT c.*, u.name, u.color, u.photo FROM comments c JOIN users u ON u.id = c.user_id WHERE c.group_id = ? AND c.day = ? ORDER BY c.created_at, c.id').bind(me.group, day),
      db.prepare('SELECT r.comment_id, r.user_id, u.name FROM reactions r JOIN comments c ON c.id = r.comment_id JOIN users u ON u.id = r.user_id WHERE c.group_id = ? AND c.day = ? ORDER BY r.created_at').bind(me.group, day)
    ]);
    const hearts: Record<string, { mine: boolean; names: string[] }> = {};
    for (const r of rs.results) { const e = (hearts[r.comment_id] ??= { mine: false, names: [] }); e.names.push(r.name); if (r.user_id === me.id) e.mine = true; }
    return [{
      who: who.results.map((u: any) => ({ ...u, done: !!u.done })),
      comments: cs.results.map((c: any) => c.deleted
        ? { id: c.id, parentId: c.parent_id, at: c.created_at, deleted: true }
        : { id: c.id, parentId: c.parent_id, userId: c.user_id, name: c.name, color: c.color, photo: c.photo, kind: c.kind, body: c.body, at: c.created_at, edited: !!c.edited_at, hearts: hearts[c.id] || { mine: false, names: [] } })
    }];
  },
  async 'PUT /day/:n/read'({ db, me, p, body }) { const day = cleanDay(p[0]); await mark(db, me, 'read', day, !!body.on); await milestones(db, me, day); return [{ ok: true }]; },
  async 'PUT /episode/:n/done'({ db, me, p, body }) { await mark(db, me, 'recap', cleanEpisode(p[0]), !!body.on); return [{ ok: true }]; },
  async 'POST /progress/through'(c) {
    const day = cleanDay(c.body.day), now = Date.now(), { db, me } = c;
    const steps = [db.prepare("INSERT OR IGNORE INTO progress (group_id, user_id, kind, n, done_at) SELECT ?1, ?2, 'read', day, ?4 FROM reading_days WHERE day <= ?3").bind(me.group, me.id, day, now)];
    if (c.body.recaps) steps.push(db.prepare("INSERT OR IGNORE INTO progress (group_id, user_id, kind, n, done_at) SELECT ?1, ?2, 'recap', episode, ?4 FROM episodes WHERE episode * 2 <= ?3").bind(me.group, me.id, day, now));
    await db.batch(steps);
    return member['GET /state'](c);
  },
  async 'POST /day/:n/comments'({ db, me, p, body, env, later }) {
    const day = cleanDay(p[0]), text = cleanText(body.body, 4000, 'Your comment'), kind = KINDS.includes(body.kind) ? body.kind : 'thought';
    await throttle(db, 'comment:' + me.id, 40, 10);
    let parent = null, tell: string | null = null;
    if (body.parentId) {
      const c: any = await db.prepare('SELECT id, parent_id, deleted, user_id FROM comments WHERE id = ? AND day = ? AND group_id = ?').bind(String(body.parentId), day, me.group).first();
      need(c && !c.deleted, 404, 'That comment was deleted.');
      parent = c.parent_id || c.id; tell = c.user_id; // one level of replies
    }
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO comments (id, group_id, day, user_id, parent_id, kind, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, me.group, day, me.id, parent, parent ? 'thought' : kind, text, Date.now()).run();
    if (tell && tell !== me.id) later(notify(env, db.prepare("SELECT d.* FROM push_devices d JOIN users u ON u.id = d.user_id JOIN memberships m ON m.user_id = u.id AND m.status = 'active' WHERE u.id = ? AND u.notify_replies = 1").bind(tell), { title: `${me.name} replied to you`, body: text.slice(0, 160), url: `/day/${day}#comment-${id}`, tag: 'reply-' + parent }));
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
  async 'PUT /comments/:id/heart'({ db, me, p, body }) {
    if (body.on) await db.prepare('INSERT OR IGNORE INTO reactions (comment_id, user_id, emoji, created_at) SELECT id, ?, ?, ? FROM comments WHERE id = ? AND group_id = ? AND deleted = 0').bind(me.id, HEART, Date.now(), p[0], me.group).run();
    else await db.prepare('DELETE FROM reactions WHERE comment_id = ? AND user_id = ?').bind(p[0], me.id).run();
    return [{ ok: true }];
  },
  async 'PATCH /me'({ db, me, body }) { // send only what changes
    const next = { ...me };
    if (body.name !== undefined) next.name = cleanText(body.name, 40, 'Your name');
    if (body.color !== undefined) next.color = cleanColor(body.color);
    if (body.version !== undefined) { need(VERSIONS.includes(body.version), 400, 'Choose a translation from the list.'); next.version = body.version; }
    for (const k of ['share', 'notifyReplies', 'notifyNews'] as const) if (body[k] !== undefined) next[k] = !!body[k];
    if (body.remindAt !== undefined) { need(body.remindAt === null || /^([01]\d|2[0-3]):(00|30)$/.test(body.remindAt), 400, 'Choose a reminder time from the list.'); next.remindAt = body.remindAt; }
    if (body.tz !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(body.tz) }); } catch { throw new Fail(400, 'That time zone is not recognized.'); } next.tz = String(body.tz).slice(0, 60); }
    await db.prepare('UPDATE users SET name = ?, color = ?, version = ?, share = ?, remind_at = ?, tz = ?, notify_replies = ?, notify_news = ? WHERE id = ?').bind(next.name, next.color, next.version, +next.share, next.remindAt, next.tz, +next.notifyReplies, +next.notifyNews, me.id).run();
    return [{ me: publicUser(next) }];
  },
  async 'POST /me/push'({ db, me, body, env }) {
    need(env.VAPID_PRIVATE, 503, 'Notifications are not set up on this site yet.');
    const { endpoint, p256dh, auth } = body; let ok = false;
    try { ok = allowedEndpoint(endpoint, env.PUSH_TEST_HOST) && endpoint.length < 1000 && unb64(p256dh).length === 65 && unb64(auth).length === 16; } catch {}
    need(ok, 400, 'This browser’s notification service is not supported.');
    await db.batch([db.prepare('INSERT INTO push_devices (endpoint, user_id, p256dh, auth, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (endpoint) DO UPDATE SET user_id = ?2, p256dh = ?3, auth = ?4, created_at = ?5').bind(endpoint, me.id, p256dh, auth, Date.now()),
      db.prepare('DELETE FROM push_devices WHERE user_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM push_devices WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 5)').bind(me.id)]);
    return [{ ok: true }];
  },
  async 'POST /me/push/off'({ db, me, body }) { await db.prepare('DELETE FROM push_devices WHERE user_id = ? AND endpoint = ?').bind(me.id, String(body.endpoint || '')).run(); return [{ ok: true }]; },
  async 'POST /me/push/test'({ db, me, env }) {
    await throttle(db, 'push-test:' + me.id, 5, 10);
    return [{ sent: await notify(env, db.prepare('SELECT * FROM push_devices WHERE user_id = ?').bind(me.id), { title: 'Notifications are on', body: 'You will hear from Together in the Word here.', url: '/', tag: 'test' }) }];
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
const mark = (db: D1Database, me: Me, kind: string, n: number, on: boolean) => (on
  ? db.prepare('INSERT OR IGNORE INTO progress (group_id, user_id, kind, n, done_at) VALUES (?, ?, ?, ?, ?)').bind(me.group, me.id, kind, n, Date.now())
  : db.prepare('DELETE FROM progress WHERE group_id = ? AND user_id = ? AND kind = ? AND n = ?').bind(me.group, me.id, kind, n)).run();
const MARKS = [50, 100, 200, 365, 500, 600, 730];
// Brings milestones in line with what is read: a whole book, or a round number of days.
async function milestones(db: D1Database, me: Me, day: number) {
  const r = await db.prepare(`SELECT b.book, (SELECT COUNT(*) FROM day_books x WHERE x.book = b.book AND NOT EXISTS (SELECT 1 FROM progress p WHERE p.group_id = ?1 AND p.user_id = ?2 AND p.kind = 'read' AND p.n = x.day)) AS left,
    (SELECT COUNT(*) FROM progress WHERE group_id = ?1 AND user_id = ?2 AND kind = 'read') AS days FROM day_books b WHERE b.day = ?3`).bind(me.group, me.id, day).all<any>();
  const add = (k: string) => db.prepare('INSERT OR IGNORE INTO milestones (group_id, user_id, key, created_at) VALUES (?, ?, ?, ?)').bind(me.group, me.id, k, Date.now()), del = (k: string) => db.prepare('DELETE FROM milestones WHERE group_id = ? AND user_id = ? AND key = ?').bind(me.group, me.id, k);
  const days = r.results[0]?.days || 0, steps = r.results.map(b => (b.left ? del : add)('book:' + b.book));
  for (const m of MARKS) { if (days === m) steps.push(add('days:' + m)); if (days === m - 1) steps.push(del('days:' + m)); }
  if (steps.length) await db.batch(steps);
}
async function notify(env: Env, devices: D1PreparedStatement, message: { title: string; body: string; url: string; tag: string }) {
  if (!env.VAPID_PUBLIC || !env.VAPID_PRIVATE) return 0;
  const list = (await devices.all<any>()).results; if (!list.length) return 0;
  const keys: Keys = { public: env.VAPID_PUBLIC, private: env.VAPID_PRIVATE, contact: env.APP_URL || 'https://example.org' }, { gone, sent } = await pushAll(keys, list, message);
  if (gone.length) await env.DB.batch(gone.map(e => env.DB.prepare('DELETE FROM push_devices WHERE endpoint = ?').bind(e)));
  return sent;
}
async function checkPassword(db: D1Database, me: Me, key: unknown) {
  await throttle(db, 'pw:' + me.id, 10, 15);
  need(sameText(await hashKey(me.pw_salt, cleanKey(key)), me.pw_hash), 403, 'That is not your current password.');
}
async function needAnotherAdmin(db: D1Database, group: string, id: string) {
  need(await db.prepare("SELECT 1 FROM memberships WHERE group_id = ? AND role = 'admin' AND status = 'active' AND user_id <> ?").bind(group, id).first(), 409, 'Make someone else an admin first. The group needs at least one.');
}

/* ---------- routes for admins ---------- */
const admin: Record<string, Handler> = {
  async 'GET /admin'({ db, me }) {
    const [m, i, e]: any[] = await db.batch([
      db.prepare('SELECT u.id, u.name, u.color, u.photo, u.email, m.role, m.status, m.joined_at FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at, u.id').bind(me.group),
      db.prepare(`SELECT id, email, max_uses, uses, expires_at FROM invitations WHERE group_id = ? AND ${LIVE_INVITE} ORDER BY created_at DESC`).bind(me.group, Date.now()),
      db.prepare("SELECT COUNT(*) AS n FROM episodes WHERE video_source IN ('auto', 'admin')")]);
    return [{
      members: m.results.map((u: any) => ({ id: u.id, name: u.name, color: u.color, photo: u.photo, email: u.email, role: u.role, removed: u.status !== 'active', joinedAt: u.joined_at })),
      invites: i.results.map((x: any) => ({ id: x.id, email: x.email, left: x.max_uses - x.uses, expiresAt: x.expires_at })), autoVideos: { until: await hubUntil(db), count: e.results[0].n }
    }];
  },
  async 'POST /admin/news'({ db, me, body, env, later }) {
    const text = cleanText(body.body, 1000, 'The announcement'), id = crypto.randomUUID(); await throttle(db, 'news:' + me.id, 10, 60);
    await db.prepare('INSERT INTO announcements (id, group_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, me.group, me.id, text, Date.now()).run();
    later(notify(env, db.prepare("SELECT d.* FROM push_devices d JOIN users u ON u.id = d.user_id JOIN memberships m ON m.user_id = u.id AND m.status = 'active' WHERE m.group_id = ? AND u.id <> ? AND u.notify_news = 1").bind(me.group, me.id), { title: 'From ' + me.name, body: text.slice(0, 200), url: '/community', tag: 'news-' + id }));
    return [{ id }, {}, 201];
  },
  async 'DELETE /admin/news/:id'({ db, me, p }) { await db.prepare('DELETE FROM announcements WHERE id = ? AND group_id = ?').bind(p[0], me.group).run(); return [{ ok: true }]; },
  async 'PUT /admin/episodes/:n'({ db, p, body }) {
    const n = cleanEpisode(p[0]), now = Date.now(), raw = String(body.video || '').trim(), pod = String(body.podcast || '').trim();
    if (raw) {
      const id = raw.match(/^[\w-]{11}$/)?.[0] || raw.match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1];
      need(id, 400, 'Paste a YouTube link, like https://www.youtube.com/watch?v=...');
      // Look the title up so the admin can see it is the right video. YouTube being slow should not block saving.
      let title: string | null = null, status = 0;
      try { const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}`, { signal: AbortSignal.timeout(5000) }); status = r.status; if (r.ok) title = String(((await r.json()) as any).title || '').slice(0, 200); } catch {}
      need(![400, 401, 403, 404].includes(status), 400, 'YouTube says that video does not exist or cannot be shown in other apps.');
      await db.prepare("UPDATE episodes SET video_id = ?, video_title = ?, video_source = 'admin', updated_at = ? WHERE episode = ?").bind(id, title, now, n).run();
    } else if (body.video !== undefined) await db.prepare('UPDATE episodes SET video_id = NULL, video_title = NULL, video_source = NULL, updated_at = ? WHERE episode = ?').bind(now, n).run();
    if (pod) { let ok = false; try { ok = new URL(pod).protocol === 'https:' && pod.length < 500; } catch {} need(ok, 400, 'Paste a full podcast link that starts with https://');
      await db.prepare("UPDATE episodes SET podcast_source = CASE WHEN podcast_url = ?1 THEN podcast_source ELSE 'admin' END, podcast_seconds = CASE WHEN podcast_url = ?1 THEN podcast_seconds END, podcast_season = CASE WHEN podcast_url = ?1 THEN podcast_season END, podcast_url = ?1, updated_at = ?2 WHERE episode = ?3").bind(pod, now, n).run(); }
    const r: any = await db.prepare('SELECT video_id, video_title, podcast_url FROM episodes WHERE episode = ?').bind(n).first();
    return [{ video: r.video_id, title: r.video_title, podcast: r.podcast_url }];
  },
  async 'PUT /admin/days/:n'({ db, p, body, env, origin }) { // correct one day's reading, or put the original back
    const day = cleanDay(p[0]); let refs: any[];
    if (body.reset) refs = JSON.parse(((await db.prepare('SELECT refs FROM reading_days WHERE day = ?').bind(day).first<any>())!).refs);
    else {
      const { verses }: any = await (await env.ASSETS.fetch(new Request(origin + '/data/plan.json'))).json(); refs = body.refs;
      need(Array.isArray(refs) && refs.length >= 1 && refs.length <= 20 && refs.every(r => { const max = Array.isArray(r) && Object.hasOwn(verses, r[0]) && verses[r[0]][r[1] - 1]; return max && (r.length === 2 || (r.length === 4 && Number.isInteger(r[2]) && Number.isInteger(r[3]) && r[2] >= 1 && r[2] <= r[3] && r[3] <= max)); }), 400, 'Check the passage. Use a format like Genesis 4-5, Psalm 119:1-88.');
    }
    const fix = body.reset ? db.prepare('DELETE FROM day_fixes WHERE day = ?').bind(day)
      : db.prepare('INSERT OR REPLACE INTO day_fixes (day, label, refs, minutes, updated_at) VALUES (?, ?, ?, ?, ?)').bind(day, cleanText(body.label, 200, 'The passage'), JSON.stringify(refs), Math.min(120, Math.max(1, Number(body.minutes) || 1)), Date.now());
    await db.batch([fix, db.prepare('DELETE FROM day_books WHERE day = ?').bind(day), ...[...new Set(refs.map(r => r[0]))].map(b => db.prepare('INSERT INTO day_books (day, book) VALUES (?, ?)').bind(day, b))]);
    return [{ ok: true }];
  },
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

async function handle(req: Request, env: Env, later: Ctx['later']): Promise<Response> {
  const url = new URL(req.url), path = url.pathname.slice(4), db = env.DB;
  if (path === '/hook/youtube') return hook(req, env);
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
  const out = await route.fn({ db, env, body, me: me!, p: path.match(route.re)!.slice(1), ip: req.headers.get('cf-connecting-ip') || 'local', origin: url.origin, later });
  if (out instanceof Response) return out;
  const [data, headers = {}, status = 200] = out;
  return json(data, status, { ...(me?.renew && !headers['set-cookie'] && { 'set-cookie': me.renew }), ...headers });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await handle(req, env, p => ctx.waitUntil(p)); }
    catch (e: any) {
      if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
      if (/UNIQUE constraint/.test(e.message)) return json({ error: 'That is already taken.' }, 409);
      console.error(e.stack || e);
      return json({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  },
  async scheduled(event: ScheduledController, env: Env) { // every half hour
    await remind(env, event.scheduledTime).catch(e => console.error('remind', e.message));
    // The rest is once a day from 09:00 UTC. The date is kept, so a missed run is made up half an hour later.
    const at = new Date(event.scheduledTime), date = at.toISOString().slice(0, 10), last: any = await env.DB.prepare("SELECT value FROM meta WHERE key = 'daily'").first();
    const due = at.getUTCHours() >= 9 && last?.value !== date;
    if (due ? await needsRenewal(env.DB) : await hubUntil(env.DB) < Date.now()) await subscribe(env).catch(e => console.error('hub', e.message));
    if (!due) return;
    await env.DB.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('daily', ?)").bind(date).run();
    await env.DB.batch(['sessions WHERE expires_at', 'password_resets WHERE expires_at', 'email_codes WHERE expires_at', 'attempts WHERE resets_at'].map(t => env.DB.prepare(`DELETE FROM ${t} < ?`).bind(Date.now())));
    await refreshPodcast(env).catch(e => console.error('podcast', e.message));
  }
};
// Each person's reminder, in their own time zone, once a day, and only if that day's reading is still open.
async function remind(env: Env, now: number) {
  const r = await env.DB.prepare("SELECT u.id, u.remind_at, u.tz, u.reminded_on, s.start_date, m.group_id FROM users u JOIN memberships m ON m.user_id = u.id AND m.status = 'active' JOIN group_settings s ON s.group_id = m.group_id WHERE u.remind_at IS NOT NULL AND EXISTS (SELECT 1 FROM push_devices d WHERE d.user_id = u.id)").all<any>();
  for (const u of r.results) {
    const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: u.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(x => [x.type, x.value]));
    const date = `${f.year}-${f.month}-${f.day}`, late = +f.hour * 60 + +f.minute - (+u.remind_at.slice(0, 2) * 60 + +u.remind_at.slice(3));
    if (late < 0 || late >= 60 || u.reminded_on === date) continue;
    const day = Math.round((Date.parse(date) - Date.parse(u.start_date)) / 864e5) + 1; if (day < 1 || day > DAYS) continue;
    await env.DB.prepare('UPDATE users SET reminded_on = ? WHERE id = ?').bind(date, u.id).run();
    const d: any = await env.DB.prepare("SELECT COALESCE(f.label, d.label) AS label, d.part, d.episode, EXISTS (SELECT 1 FROM progress p WHERE p.group_id = ?2 AND p.user_id = ?3 AND p.kind = 'read' AND p.n = d.day) AS done FROM reading_days d LEFT JOIN day_fixes f ON f.day = d.day WHERE d.day = ?1").bind(day, u.group_id, u.id).first();
    if (!d.done) await notify(env, env.DB.prepare('SELECT * FROM push_devices WHERE user_id = ?').bind(u.id), { title: `Today: ${d.label}`, body: d.part === 2 ? `Day ${day}, with Bible Recap episode ${d.episode}` : `Day ${day} of ${DAYS}`, url: `/day/${day}`, tag: 'daily' });
  }
}
