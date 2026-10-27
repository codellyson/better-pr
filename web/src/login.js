import { randomInt, randomUUID } from 'node:crypto';
import { digest, randomToken, safeEqual } from './security.js';

const TTL_MS = 15 * 60_000, RESEND_MS = 60_000, MAX_ATTEMPTS = 5;

export const normalEmail = (value) => String(value || '').trim().toLowerCase();
export const validEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
// The email is part of the hash so a leaked row can't be matched against the six-digit space alone.
const codeHash = (email, code) => digest(`${email}:${code}`);

// Issues one code and one link token per email, replacing any earlier pair. Returns null while throttled.
export function issueLoginCode(db, email, now = Date.now()) {
  const recent = db.prepare('SELECT created_at FROM login_codes WHERE email=? ORDER BY created_at DESC LIMIT 1').get(email);
  if (recent && now - recent.created_at < RESEND_MS) return null;
  db.prepare('DELETE FROM login_codes WHERE email=? OR expires_at<?').run(email, now);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0'), token = randomToken();
  db.prepare('INSERT INTO login_codes(id,email,code_hash,link_hash,attempts,expires_at,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(randomUUID(), email, codeHash(email, code), digest(token), 0, now + TTL_MS, now);
  return { code, token };
}

// Returns the verified email and consumes the code, or null. Wrong codes count toward a per-code limit.
export function redeemLoginCode(db, { email, code, token }, now = Date.now()) {
  if (token) {
    const row = db.prepare('SELECT * FROM login_codes WHERE link_hash=? AND expires_at>?').get(digest(token), now);
    if (!row) return null;
    db.prepare('DELETE FROM login_codes WHERE id=?').run(row.id);
    return row.email;
  }
  const row = db.prepare('SELECT * FROM login_codes WHERE email=? AND expires_at>?').get(email, now);
  if (!row || row.attempts >= MAX_ATTEMPTS) return null;
  if (!safeEqual(row.code_hash, codeHash(email, code))) {
    db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE id=?').run(row.id);
    return null;
  }
  db.prepare('DELETE FROM login_codes WHERE id=?').run(row.id);
  return row.email;
}
