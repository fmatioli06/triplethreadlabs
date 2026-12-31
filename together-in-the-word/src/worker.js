// Together in the Word: API. Static files are served by the assets binding; only /api/* reaches this code.
const DAYS = 730;
const EMOJI = ['❤️', '🙏', '🙌', '💡'];
const COOKIE = '__Host-titw';
const SESSION_MS = 180 * 864e5;
const RESET_MS = 48 * 36e5;

class Fail extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const need = (ok, status, message) => { if (!ok) throw new Fail(status, message); };

/* ---------- small helpers ---------- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
function sameText(a, b) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0); return d === 0; }
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

// The browser stretches the password (PBKDF2, 600,000 rounds) and sends only the result, so
// the password itself never reaches the server. We salt and hash that result again before storing it.
const hashKey = (salt, key) => sha(salt + '.' + key);
const cleanKey = k => { need(typeof k === 'string' && /^[\w-]{43}$/.test(k), 400, 'Something went wrong with that password. Try again.'); return k; };
const cleanText = (s, max, label) => {
  need(typeof s === 'string', 400, `${label} is missing.`);
  s = s.replace(/\r\n/g, '\n').trim();
  need(s, 400, `${label} is empty.`); need(s.length <= max, 400, `${label} is too long. Keep it under ${max} characters.`);
  return s;
};
const cleanEmail = e => { e = String(e || '').trim().toLowerCase(); need(e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 400, 'Check the email address.'); return e; };
const validDate = s => { const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
const cleanDate = s => { need(/^\d{4}-\d\d-\d\d$/.test(s || '') && validDate(s), 400, 'Check the start date.'); return s; };
const cleanDay = n => { n = Number(n); need(Number.isInteger(n) && n >= 1 && n <= DAYS, 400, 'That day is not in the plan.'); return n; };
const cleanColor = c => (Number.isInteger(c) && c >= 0 && c < 8 ? c : 0);

async function throttle(db, bucket, max, minutes) {
  const now = Date.now();
  const r = await db.prepare(`INSERT INTO attempts (bucket, count, resets_at) VALUES (?1, 1, ?2)
    ON CONFLICT (bucket) DO UPDATE SET count = CASE WHEN resets_at < ?3 THEN 1 ELSE count + 1 END,
    resets_at = CASE WHEN resets_at < ?3 THEN ?2 ELSE resets_at END RETURNING count`).bind(bucket, now + minutes * 6e4, now).first();
  need(r.count <= max, 429, 'Too many tries. Wait a few minutes and try again.');
}

const cookie = (value, age) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
async function startSession(db, userId) {
  const token = randomToken();
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(token), userId, Date.now() + SESSION_MS).run();
  return { 'set-cookie': cookie(token, SESSION_MS / 1000) };
}
async function currentUser(req, db) {
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|; )${COOKIE}=([\\w-]+)`));
  if (!m) return null;
  const hash = await sha(m[1]), now = Date.now();
  const u = await db.prepare(`SELECT u.id, u.email, u.name, u.color, u.role, u.pw_salt, u.pw_hash, s.expires_at FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.removed = 0`).bind(hash, now).first();
  if (!u) return null;
  u.session = hash; u.token = m[1];
  if (u.expires_at - now < SESSION_MS - 7 * 864e5) { // keep regular readers signed in
    await db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').bind(now + SESSION_MS, hash).run();
    u.renew = cookie(m[1], SESSION_MS / 1000);
  }
  return u;
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, color: u.color, role: u.role });

async function createUser(db, body, role) {
  const name = cleanText(body.name, 40, 'Your name'), email = cleanEmail(body.email), key = cleanKey(body.key);
  const id = crypto.randomUUID(), salt = randomToken(16);
  return { id, email, stmt: db.prepare('INSERT INTO users (id, email, name, color, role, pw_salt, pw_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, email, name, cleanColor(body.color), role, salt, await hashKey(salt, key), Date.now()) };
}

/* ---------- routes anyone can call ---------- */
const open = {
  async 'POST /setup'({ db, body, env, ip }) {
    await throttle(db, 'setup:' + ip, 10, 15);
    need(env.SETUP_CODE && env.SETUP_CODE.length >= 12, 503, 'This site has no setup code yet. Set SETUP_CODE first.');
    need(typeof body.code === 'string' && sameText(await sha(body.code.trim()), await sha(env.SETUP_CODE)), 403, 'That setup code is not right.');
    need(!(await db.prepare('SELECT 1 FROM reading_group').first()), 409, 'This group is already set up. Sign in instead.');
    const group = cleanText(body.groupName, 60, 'The group name'), start = cleanDate(body.startDate);
    const u = await createUser(db, body, 'admin');
    await db.batch([db.prepare('INSERT INTO reading_group (id, name, start_date, invite, created_at) VALUES (1, ?, ?, ?, ?)').bind(group, start, randomToken(18), Date.now()), u.stmt]);
    return [{ ok: true }, await startSession(db, u.id)];
  },
  async 'POST /invite'({ db, body, ip }) {
    await throttle(db, 'invite:' + ip, 60, 15);
    const g = await db.prepare('SELECT name, start_date FROM reading_group WHERE invite = ?').bind(String(body.token || '-')).first();
    need(g, 404, 'This invitation link no longer works. Ask your group for a new one.');
    return [{ groupName: g.name, startDate: g.start_date }];
  },
  async 'POST /join'({ db, body, ip }) {
    await throttle(db, 'join:' + ip, 30, 15);
    need(await db.prepare('SELECT 1 FROM reading_group WHERE invite = ?').bind(String(body.token || '-')).first(), 404, 'This invitation link no longer works. Ask your group for a new one.');
    const u = await createUser(db, body, 'member');
    need(!(await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(u.email).first()), 409, 'That email already has an account. Sign in instead.');
    await u.stmt.run();
    return [{ ok: true }, await startSession(db, u.id)];
  },
  async 'POST /login'({ db, body, ip }) {
    const email = cleanEmail(body.email), key = cleanKey(body.key);
    await throttle(db, 'login-ip:' + ip, 60, 15);
    await throttle(db, 'login:' + email, 10, 15);
    const u = await db.prepare('SELECT id, pw_salt, pw_hash, removed FROM users WHERE email = ?').bind(email).first();
    const good = sameText(await hashKey(u?.pw_salt || 'none', key), u?.pw_hash || 'none');
    need(u && good && !u.removed, 401, 'That email and password do not match an account here.');
    await db.prepare('DELETE FROM attempts WHERE bucket = ?').bind('login:' + email).run();
    return [{ ok: true }, await startSession(db, u.id)];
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
      db.prepare('DELETE FROM resets WHERE user_id = ?').bind(u.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
      db.prepare('DELETE FROM attempts WHERE bucket = ?').bind('login:' + u.email)
    ]);
    return [{ ok: true }, await startSession(db, u.id)];
  }
};
async function resetUser(db, token) {
  const u = await db.prepare('SELECT u.id, u.email, u.name FROM resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.expires_at > ? AND u.removed = 0').bind(await sha(String(token || '')), Date.now()).first();
  need(u, 404, 'This reset link has expired or was already used. Ask your group admin for a new one.');
  return u;
}

/* ---------- routes for signed-in members ---------- */
const member = {
  async 'GET /state'({ db, me }) {
    const [g, p] = await db.batch([db.prepare('SELECT name, start_date, invite FROM reading_group'), db.prepare('SELECT day, ot, nt FROM progress WHERE user_id = ?').bind(me.id)]);
    const group = g.results[0];
    return [{ me: publicUser(me), group: { name: group.name, startDate: group.start_date, ...(me.role === 'admin' && { invite: group.invite }) }, progress: Object.fromEntries(p.results.map(r => [r.day, r.ot + r.nt * 2])) }];
  },
  async 'GET /group'({ db, me }) {
    const [m, p, c] = await db.batch([
      db.prepare('SELECT id, name, color, role, removed, created_at' + (me.role === 'admin' ? ', email' : '') + ' FROM users' + (me.role === 'admin' ? '' : ' WHERE removed = 0') + ' ORDER BY created_at'),
      db.prepare('SELECT user_id, SUM(ot + nt) AS parts, SUM(ot * nt) AS days, MAX(CASE WHEN ot = 1 AND nt = 1 THEN day END) AS latest FROM progress GROUP BY user_id'),
      db.prepare(`SELECT c.id, c.day, c.user_id, c.body, c.created_at, c.parent_id, u.name, u.color FROM comments c JOIN users u ON u.id = c.user_id
        WHERE c.deleted = 0 ORDER BY c.created_at DESC LIMIT 12`)
    ]);
    const by = Object.fromEntries(p.results.map(r => [r.user_id, r]));
    return [{
      members: m.results.map(u => ({ id: u.id, name: u.name, color: u.color, role: u.role, removed: !!u.removed, email: u.email, parts: by[u.id]?.parts || 0, days: by[u.id]?.days || 0, latest: by[u.id]?.latest || 0 })),
      recent: c.results.map(x => ({ id: x.id, day: x.day, userId: x.user_id, name: x.name, color: x.color, body: x.body.slice(0, 220), reply: !!x.parent_id, at: x.created_at }))
    }];
  },
  async 'GET /day/:n'({ db, me, p }) {
    const day = cleanDay(p[0]);
    const [who, note, cs, rs] = await db.batch([
      db.prepare('SELECT u.id, u.name, u.color, COALESCE(p.ot, 0) AS ot, COALESCE(p.nt, 0) AS nt FROM users u LEFT JOIN progress p ON p.user_id = u.id AND p.day = ? WHERE u.removed = 0 ORDER BY u.created_at').bind(day),
      db.prepare('SELECT body, updated_at FROM notes WHERE user_id = ? AND day = ?').bind(me.id, day),
      db.prepare('SELECT c.*, u.name, u.color, u.removed FROM comments c JOIN users u ON u.id = c.user_id WHERE c.day = ? ORDER BY c.created_at, c.id').bind(day),
      db.prepare('SELECT r.comment_id, r.emoji, r.user_id, u.name FROM reactions r JOIN comments c ON c.id = r.comment_id JOIN users u ON u.id = r.user_id WHERE c.day = ? ORDER BY u.created_at').bind(day)
    ]);
    const react = {};
    for (const r of rs.results) { const e = ((react[r.comment_id] ??= {})[r.emoji] ??= { n: 0, mine: false, names: [] }); e.n++; e.names.push(r.name); if (r.user_id === me.id) e.mine = true; }
    return [{
      who: who.results.map(u => ({ id: u.id, name: u.name, color: u.color, ot: !!u.ot, nt: !!u.nt })),
      note: note.results[0] ? { body: note.results[0].body, at: note.results[0].updated_at } : { body: '', at: 0 },
      comments: cs.results.map(c => c.deleted
        ? { id: c.id, parentId: c.parent_id, at: c.created_at, deleted: true, reactions: {} }
        : { id: c.id, parentId: c.parent_id, userId: c.user_id, name: c.name, color: c.color, body: c.body, at: c.created_at, edited: !!c.edited_at, reactions: react[c.id] || {} })
    }];
  },
  async 'PUT /day/:n/progress'({ db, me, p, body }) {
    const day = cleanDay(p[0]), v = x => (x === undefined ? null : x ? 1 : 0);
    const r = await db.prepare(`INSERT INTO progress (user_id, day, ot, nt, updated_at) VALUES (?1, ?2, COALESCE(?3, 0), COALESCE(?4, 0), ?5)
      ON CONFLICT (user_id, day) DO UPDATE SET ot = COALESCE(?3, ot), nt = COALESCE(?4, nt), updated_at = ?5 RETURNING ot, nt`).bind(me.id, day, v(body.ot), v(body.nt), Date.now()).first();
    return [{ value: r.ot + r.nt * 2 }];
  },
  async 'POST /progress/through'({ db, me, body }) {
    const day = cleanDay(body.day);
    await db.prepare(`INSERT INTO progress (user_id, day, ot, nt, updated_at)
      WITH RECURSIVE d(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM d WHERE n < ?2) SELECT ?1, n, 1, 1, ?3 FROM d WHERE true
      ON CONFLICT (user_id, day) DO UPDATE SET ot = 1, nt = 1, updated_at = ?3 WHERE ot + nt < 2`).bind(me.id, day, Date.now()).run();
    return member['GET /state']({ db, me });
  },
  async 'PUT /day/:n/note'({ db, me, p, body }) {
    const day = cleanDay(p[0]), text = String(body.body ?? '');
    need(text.length <= 20000, 400, 'That note is too long. Keep it under 20,000 characters.');
    const now = Date.now();
    // Only overwrite the version this device last saw, so two devices cannot silently erase each other.
    const r = await db.prepare(`INSERT INTO notes (user_id, day, body, updated_at) SELECT ?1, ?2, ?3, ?4 WHERE ?5 = 0 OR EXISTS (SELECT 1 FROM notes WHERE user_id = ?1 AND day = ?2)
      ON CONFLICT (user_id, day) DO UPDATE SET body = ?3, updated_at = ?4 WHERE updated_at = ?5 RETURNING updated_at`).bind(me.id, day, text, now, Number(body.base) || 0).first();
    if (!r) {
      const cur = await db.prepare('SELECT body, updated_at FROM notes WHERE user_id = ? AND day = ?').bind(me.id, day).first();
      throw new Fail(409, 'This note was changed on another device.', { note: { body: cur?.body || '', at: cur?.updated_at || 0 } });
    }
    return [{ at: r.updated_at }];
  },
  async 'POST /day/:n/comments'({ db, me, p, body }) {
    const day = cleanDay(p[0]), text = cleanText(body.body, 4000, 'Your comment');
    await throttle(db, 'comment:' + me.id, 40, 10);
    let parent = null;
    if (body.parentId) {
      const c = await db.prepare('SELECT id, parent_id, deleted FROM comments WHERE id = ? AND day = ?').bind(String(body.parentId), day).first();
      need(c && !c.deleted, 404, 'That comment was deleted.');
      parent = c.parent_id || c.id; // one level of replies
    }
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO comments (id, day, user_id, parent_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, day, me.id, parent, text, Date.now()).run();
    return [{ id }, {}, 201];
  },
  async 'PATCH /comments/:id'({ db, me, p, body }) {
    const text = cleanText(body.body, 4000, 'Your comment');
    const r = await db.prepare('UPDATE comments SET body = ?, edited_at = ? WHERE id = ? AND user_id = ? AND deleted = 0 RETURNING id').bind(text, Date.now(), p[0], me.id).first();
    need(r, 403, 'You can only edit your own comments.');
    return [{ ok: true }];
  },
  async 'DELETE /comments/:id'({ db, me, p }) {
    const c = await db.prepare('SELECT id, user_id, parent_id, (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS replies FROM comments c WHERE id = ? AND deleted = 0').bind(p[0]).first();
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
    if (body.on) {
      const r = await db.prepare('INSERT OR IGNORE INTO reactions (comment_id, user_id, emoji) SELECT id, ?, ? FROM comments WHERE id = ? AND deleted = 0').bind(me.id, body.emoji, p[0]).run();
      need(r.success, 404, 'That comment was deleted.');
    } else await db.prepare('DELETE FROM reactions WHERE comment_id = ? AND user_id = ? AND emoji = ?').bind(p[0], me.id, body.emoji).run();
    return [{ ok: true }];
  },
  async 'PATCH /me'({ db, me, body }) {
    const name = cleanText(body.name, 40, 'Your name');
    await db.prepare('UPDATE users SET name = ?, color = ? WHERE id = ?').bind(name, cleanColor(body.color), me.id).run();
    return [{ me: publicUser({ ...me, name, color: cleanColor(body.color) }) }];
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
    const r = await db.prepare("SELECT day, body FROM notes WHERE user_id = ? AND body <> '' ORDER BY day").bind(me.id).all();
    return [{ notes: r.results }];
  },
  async 'POST /me/delete'({ db, me, body }) {
    await checkPassword(db, me, body.key);
    if (me.role === 'admin') await needAnotherAdmin(db, me.id);
    // Other people's replies stay: their threads keep an empty placeholder owned by an admin.
    const heir = await db.prepare("SELECT id FROM users WHERE role = 'admin' AND removed = 0 AND id <> ? LIMIT 1").bind(me.id).first();
    await db.batch([
      db.prepare("UPDATE comments SET deleted = 1, body = '', user_id = ?2 WHERE user_id = ?1 AND parent_id IS NULL AND EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = comments.id AND r.user_id <> ?1)").bind(me.id, heir.id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(me.id)
    ]);
    return [{ ok: true }, { 'set-cookie': cookie('', 0) }];
  },
  async 'POST /logout'({ db, me }) {
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.session).run();
    return [{ ok: true }, { 'set-cookie': cookie('', 0) }];
  }
};
async function checkPassword(db, me, key) {
  await throttle(db, 'pw:' + me.id, 10, 15);
  need(sameText(await hashKey(me.pw_salt, cleanKey(key)), me.pw_hash), 403, 'That is not your current password.');
}
async function needAnotherAdmin(db, id) {
  need(await db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND removed = 0 AND id <> ?").bind(id).first(), 409, 'Make someone else an admin first. The group needs at least one.');
}

/* ---------- routes for admins ---------- */
const admin = {
  async 'PATCH /admin/group'({ db, body }) {
    await db.prepare('UPDATE reading_group SET name = ?, start_date = ?').bind(cleanText(body.name, 60, 'The group name'), cleanDate(body.startDate)).run();
    return [{ ok: true }];
  },
  async 'POST /admin/invite'({ db, body }) {
    const invite = body.on ? randomToken(18) : null;
    await db.prepare('UPDATE reading_group SET invite = ?').bind(invite).run();
    return [{ invite }];
  },
  async 'POST /admin/members/:id'({ db, me, p, body }) {
    const u = await db.prepare('SELECT id, role, removed FROM users WHERE id = ?').bind(p[0]).first();
    need(u, 404, 'That member no longer has an account.');
    const set = (sql, ...a) => db.prepare(sql).bind(...a, u.id);
    switch (body.action) {
      case 'remove':
        need(u.id !== me.id, 400, 'You cannot remove yourself. Delete your account from Profile instead.');
        await db.batch([set("UPDATE users SET removed = 1, role = 'member' WHERE id = ?"), set('DELETE FROM sessions WHERE user_id = ?'), set('DELETE FROM resets WHERE user_id = ?'),
          db.prepare('UPDATE reading_group SET invite = ? WHERE invite IS NOT NULL').bind(randomToken(18))]); // the old link stops working for them too
        break;
      case 'restore': await set('UPDATE users SET removed = 0 WHERE id = ?').run(); break;
      case 'promote': need(!u.removed, 400, 'Let them back in first.'); await set("UPDATE users SET role = 'admin' WHERE id = ?").run(); break;
      case 'demote': await needAnotherAdmin(db, u.id); await set("UPDATE users SET role = 'member' WHERE id = ?").run(); break;
      case 'reset': {
        need(!u.removed, 400, 'Let them back in first.');
        const token = randomToken();
        await db.batch([set('DELETE FROM resets WHERE user_id = ?'), db.prepare('INSERT INTO resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha(token), u.id, Date.now() + RESET_MS)]);
        return [{ token }];
      }
      default: throw new Fail(400, 'Unknown action.');
    }
    return [{ ok: true }];
  }
};

/* ---------- routing ---------- */
const compile = (table, level) => Object.entries(table).map(([k, fn]) => { const [method, path] = k.split(' '); return { method, re: new RegExp('^' + path.replace(/:\w+/g, '([\\w-]+)') + '$'), fn, level }; });
const ROUTES = [...compile(open, 0), ...compile(member, 1), ...compile(admin, 2)];

async function handle(req, env) {
  const url = new URL(req.url), path = url.pathname.slice(4), db = env.DB;
  const route = ROUTES.map(r => ({ ...r, m: r.method === req.method && path.match(r.re) })).find(r => r.m);
  need(route, 404, 'Not found.');
  let body = {};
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
  const ctx = { db, env, body, p: route.m.slice(1), ip: req.headers.get('cf-connecting-ip') || 'local' };
  if (route.level) {
    ctx.me = await currentUser(req, db);
    if (!ctx.me) throw new Fail(401, 'Sign in to continue.', { needsSetup: !(await db.prepare('SELECT 1 FROM reading_group').first()) });
    need(route.level < 2 || ctx.me.role === 'admin', 403, 'Only group admins can do that.');
  }
  const [data, headers = {}, status = 200] = await route.fn(ctx);
  return json(data, status, { ...(ctx.me?.renew && !headers['set-cookie'] && { 'set-cookie': ctx.me.renew }), ...headers });
}

export default {
  async fetch(req, env) {
    if (!new URL(req.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await handle(req, env); }
    catch (e) {
      if (e instanceof Fail) return json({ error: e.message, ...e.extra }, e.status);
      if (/UNIQUE constraint/.test(e.message)) return json({ error: 'That is already taken.' }, 409);
      console.error(e.stack || e);
      return json({ error: 'Something went wrong on our side. Try again.' }, 500);
    }
  },
  async scheduled(_event, env) { // daily tidy-up
    const now = Date.now();
    await env.DB.batch(['sessions WHERE expires_at', 'resets WHERE expires_at', 'attempts WHERE resets_at'].map(t => env.DB.prepare(`DELETE FROM ${t} < ?`).bind(now)));
  }
};
