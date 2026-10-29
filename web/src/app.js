import { randomUUID } from 'node:crypto';
import { createSession, sessionFor } from './store.js';
import { cookie, digest, randomToken, readCookie, requireSameOrigin, safeEqual } from './security.js';
import { issueLoginCode, normalEmail, redeemLoginCode, validEmail } from './login.js';
import { makeMailer } from './mailer.js';

export function createApp({ db, env, staticFile, mail }) {
  const config = {
    baseURL: env.BASE_URL || 'http://localhost:3333',
    firstMemberEmail: normalEmail(env.FIRST_MEMBER_EMAIL),
  };
  if (!['http:', 'https:'].includes(new URL(config.baseURL).protocol)) throw new Error('Invalid BASE_URL');
  if (new URL(config.baseURL).protocol !== 'https:' && new URL(config.baseURL).hostname !== 'localhost') throw new Error('Hosted BASE_URL must use HTTPS');
  // Until someone has signed in by email, FIRST_MEMBER_EMAIL is the only way into the workspace.
  if (!db.prepare('SELECT 1 FROM members WHERE email IS NOT NULL').get() && !validEmail(config.firstMemberEmail))
    throw new Error('Set FIRST_MEMBER_EMAIL to the email address of the first workspace member');
  const sendMail = mail || makeMailer(env, config.baseURL);
  const secure = new URL(config.baseURL).protocol === 'https:';

function send(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
}
function redirect(res, to, headers = {}) { res.writeHead(302, { Location: to, ...headers }); res.end(); }
function problem(message, status = 400) { return Object.assign(new Error(message), { status }); }
async function bodyOf(req, limit = 1_000_000) {
  const parts = []; let size = 0;
  for await (const part of req) { size += part.length; if (size > limit) throw problem('Request is too large', 413); parts.push(part); }
  return Buffer.concat(parts);
}
function member(req) {
  const result = sessionFor(db, readCookie(req, 'weaver_session'));
  if (!result) throw problem('Sign in to continue', 401);
  return result;
}
function mutation(req, user) {
  requireSameOrigin(req, config.baseURL);
  if (!safeEqual(digest(req.headers['x-csrf-token'] || ''), user.csrf_hash)) throw problem('Invalid session token', 403);
}
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function pendingInvite(email) { return db.prepare('SELECT * FROM invites WHERE email=? AND used_by IS NULL AND expires_at>?').get(email, Date.now()); }
// The first-member address opens the workspace only while nobody has signed in by email yet.
function opensWorkspace(email) { return email === config.firstMemberEmail && !db.prepare('SELECT 1 FROM members WHERE email IS NOT NULL').get(); }
function signInAllowed(email) { return !!(db.prepare('SELECT 1 FROM members WHERE email=?').get(email) || pendingInvite(email) || opensWorkspace(email)); }
function memberForEmail(email) {
  const existing = db.prepare('SELECT id FROM members WHERE email=?').get(email);
  if (existing) return existing.id;
  const invite = pendingInvite(email);
  if (invite) {
    const id = randomUUID();
    db.prepare('INSERT INTO members(id,name,role,created_at,email) VALUES(?,?,?,?,?)').run(id, email.split('@')[0], 'member', Date.now(), email);
    db.prepare('UPDATE invites SET used_by=? WHERE token_hash=?').run(id, invite.token_hash);
    return id;
  }
  if (!opensWorkspace(email)) return null;
  // A workspace created before email sign-in keeps its first member.
  const first = db.prepare('SELECT id FROM members ORDER BY created_at LIMIT 1').get();
  if (first) { db.prepare('UPDATE members SET email=? WHERE id=?').run(email, first.id); return first.id; }
  const id = randomUUID();
  db.prepare('INSERT INTO members(id,name,role,created_at,email) VALUES(?,?,?,?,?)').run(id, email.split('@')[0], 'member', Date.now(), email);
  return id;
}

async function route(req, res) {
  const url = new URL(req.url, config.baseURL);
  const path = url.pathname;
  if (req.method === 'GET' && (path === '/' || path === '/app')) return staticFile(res, 'index.html');
  if (req.method === 'GET' && (path.startsWith('/assets/') || path.startsWith('/fonts/'))) return staticFile(res, path.slice(1));
  if (path === '/health' && req.method === 'GET') return send(res, 200, { ok: true });

  if (path === '/auth/email' && req.method === 'POST') {
    requireSameOrigin(req, config.baseURL);
    const email = normalEmail(JSON.parse((await bodyOf(req, 10_000)).toString('utf8')).email);
    if (!validEmail(email)) throw problem('Enter a valid email address');
    // The reply is the same whether or not the address may sign in, so it can't be used to probe membership.
    const issued = signInAllowed(email) && issueLoginCode(db, email);
    if (issued) {
      const link = `${config.baseURL}/#verify/${issued.token}`;
      await sendMail({ to: email, subject: `Your Weaver sign-in code: ${issued.code}`,
        text: `Sign in to Weaver:\n${link}\n\nOr enter this code: ${issued.code}\n\nThe link and code expire in 15 minutes. If you didn't ask for this, ignore this email.`,
        html: `<p><a href="${link}">Sign in to Weaver</a></p><p>Or enter this code: <strong style="font-size:20px;letter-spacing:3px">${issued.code}</strong></p><p>The link and code expire in 15 minutes. If you didn't ask for this, ignore this email.</p>` });
    }
    return send(res, 200, { ok: true });
  }

  if (path === '/auth/verify' && req.method === 'POST') {
    requireSameOrigin(req, config.baseURL);
    const input = JSON.parse((await bodyOf(req, 10_000)).toString('utf8'));
    const token = typeof input.token === 'string' && input.token.length <= 100 ? input.token : null;
    const email = normalEmail(input.email), code = String(input.code || '').trim();
    if (!token && (!validEmail(email) || !/^\d{6}$/.test(code))) throw problem('Enter the six-digit code from the email');
    const verified = redeemLoginCode(db, token ? { token } : { email, code });
    if (!verified) throw problem('That code or link is wrong or has expired. Request a new one.', 400);
    const memberId = memberForEmail(verified);
    if (!memberId) throw problem('This email has no invitation. Ask someone in the workspace to invite you.', 403);
    const session = createSession(db, memberId);
    return send(res, 200, { ok: true }, { 'Set-Cookie': [cookie('weaver_session', session.token, { secure }), cookie('weaver_csrf', session.csrf, { secure })] });
  }

  if (!path.startsWith('/api/')) throw problem('Not found', 404);
  if (path === '/api/bootstrap' && req.method === 'GET') {
    const user = sessionFor(db, readCookie(req, 'weaver_session'));
    if (!user) return send(res, 200, { signedIn: false, firstMember: !db.prepare('SELECT 1 FROM members WHERE email IS NOT NULL').get() });
    return send(res, 200, { signedIn: true, csrf: await csrfFor(req), member: { id: user.id, name: user.name, email: user.email } });
  }
  const user = member(req);
  if (path === '/api/signout' && req.method === 'POST') {
    mutation(req, user);
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(readCookie(req, 'weaver_session')));
    return send(res, 200, { ok: true }, { 'Set-Cookie': [cookie('weaver_session', '', { maxAge: 0, secure }), cookie('weaver_csrf', '', { maxAge: 0, secure })] });
  }
  if (path === '/api/invites' && req.method === 'POST') {
    mutation(req, user);
    const email = normalEmail(JSON.parse((await bodyOf(req, 10_000)).toString('utf8')).email);
    if (!validEmail(email)) throw problem('Enter a valid email address');
    if (db.prepare('SELECT 1 FROM members WHERE email=?').get(email)) throw problem('That person is already in this workspace', 409);
    const expiresAt = Date.now() + 7 * 86_400_000;
    db.prepare('DELETE FROM invites WHERE email=? AND used_by IS NULL').run(email);
    db.prepare('INSERT INTO invites(token_hash,created_by,used_by,expires_at,email) VALUES(?,?,?,?,?)').run(digest(randomToken()), user.id, null, expiresAt, email);
    await sendMail({ to: email, subject: `${user.name} invited you to Weaver`,
      text: `${user.name} invited you to their Weaver workspace.\n\nSign in at ${config.baseURL} with ${email}. The invitation expires in seven days.`,
      html: `<p>${escapeHTML(user.name)} invited you to their Weaver workspace.</p><p><a href="${config.baseURL}">Sign in</a> with ${escapeHTML(email)}. The invitation expires in seven days.</p>` });
    return send(res, 201, { email, expiresAt });
  }
  throw problem('Not found', 404);
}

async function csrfFor(req) {
  // The token is exposed only through this same-origin authenticated endpoint.
  const token = readCookie(req, 'weaver_csrf');
  const user = sessionFor(db, readCookie(req, 'weaver_session'));
  return token && user && safeEqual(digest(token), user.csrf_hash) ? token : null;
}

  return {
    async handle(req, res) {
      try { await route(req, res); }
      catch (error) {
        const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
        if (status === 500) console.error(error);
        send(res, status, { error: status === 500 ? 'Unexpected server error' : error.message });
      }
    },
  };
}
