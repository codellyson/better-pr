import { digest, randomToken } from './security.js';

export function createSession(db, memberId) {
  const token = randomToken(), csrf = randomToken();
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)')
    .run(digest(token), memberId, digest(csrf), Date.now() + 14 * 86_400_000);
  return { token, csrf };
}

export function sessionFor(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT m.*, s.csrf_hash FROM sessions s JOIN members m ON m.id=s.member_id
    WHERE s.token_hash=? AND s.expires_at>?`).get(digest(token), Date.now()) || null;
}
