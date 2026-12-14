import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { prepareSchema } from './tales.js';

// Email sign-in: one six-digit code and one link token per request. Anyone may sign up.
const CODE_TTL_MS = 15 * 60_000, RESEND_MS = 60_000, MAX_ATTEMPTS = 5, SESSION_MS = 30 * 86_400_000;

export const normalEmail = (value) => String(value || '').trim().toLowerCase();
export const validEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const digest = (value) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const sameHash = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
// The email is part of the hash so a leaked row can't be matched against the six-digit space alone.
const codeHash = (email, code) => digest(`${email}:${code}`);

// Returns { code, token }, or null while a code sent in the last minute is still waiting.
export async function issueLoginCode(db, email, now = Date.now()) {
  await prepareSchema(db);
  const recent = await db.prepare('SELECT created_at FROM login_codes WHERE email=? ORDER BY created_at DESC LIMIT 1').bind(email).first();
  if (recent && now - recent.created_at < RESEND_MS) return null;
  await db.prepare('DELETE FROM login_codes WHERE email=? OR expires_at<?').bind(email, now).run();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), link = token();
  await db.prepare('INSERT INTO login_codes(id,email,code_hash,link_hash,attempts,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
    .bind(crypto.randomUUID(), email, codeHash(email, code), digest(link), 0, now + CODE_TTL_MS, now).run();
  return { code, token: link };
}

// Returns the verified email and consumes the code, or null. Wrong codes count toward a per-code limit.
export async function redeemLoginCode(db, { email, code, token: link }, now = Date.now()) {
  await prepareSchema(db);
  if (link) {
    const row = await db.prepare('SELECT * FROM login_codes WHERE link_hash=? AND expires_at>?').bind(digest(link), now).first();
    if (!row) return null;
    await db.prepare('DELETE FROM login_codes WHERE id=?').bind(row.id).run();
    return row.email;
  }
  const row = await db.prepare('SELECT * FROM login_codes WHERE email=? AND expires_at>?').bind(email, now).first();
  if (!row || row.attempts >= MAX_ATTEMPTS) return null;
  if (!sameHash(row.code_hash, codeHash(email, code))) {
    await db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE id=?').bind(row.id).run();
    return null;
  }
  await db.prepare('DELETE FROM login_codes WHERE id=?').bind(row.id).run();
  return row.email;
}

export async function userForEmail(db, email, now = Date.now()) {
  const existing = await db.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  if (existing) return existing;
  const user = { id: crypto.randomUUID(), email, created_at: now };
  await db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').bind(user.id, user.email, user.created_at).run();
  return user;
}

// Returns the session token for the cookie; only its hash is stored.
export async function createSession(db, userId, now = Date.now()) {
  const value = token();
  await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').bind(digest(value), userId, now + SESSION_MS).run();
  return value;
}

export async function userForSession(db, value, now = Date.now()) {
  if (!value) return null;
  await prepareSchema(db);
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').bind(digest(value), now).first();
}

export async function deleteSession(db, value) {
  if (value) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(digest(value)).run();
}
