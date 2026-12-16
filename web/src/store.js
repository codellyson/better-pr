import { randomUUID } from 'node:crypto';
import { digest, randomToken } from './security.js';

export function createSession(db, memberId) {
  db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());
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

export function createRun(db, data) {
  const id = randomUUID(), now = Date.now();
  db.prepare(`INSERT INTO runs(id,provider,repo,number,destination,target,source,title,request_url,
    started_by,state,head_sha,expected_dev_sha,expected_prod_sha,next_check_at,created_at,updated_at,promote_to)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, data.provider, data.repo, data.number, data.destination, data.target, data.source,
    data.title, data.requestURL, data.memberId, 'waiting_source', data.headSHA,
    data.devSHA ?? null, data.prodSHA ?? null, now, now, now, data.promoteTo ?? null,
  );
  db.prepare('INSERT INTO run_events(run_id,at,state,message) VALUES(?,?,?,?)')
    .run(id, now, 'waiting_source', `Waiting for ${data.provider === 'github' ? 'PR' : 'MR'} checks`);
  return db.prepare('SELECT * FROM runs WHERE id=?').get(id);
}

export function transition(db, id, state, message, extra = {}) {
  const allowed = new Set(['outcome', 'merged_sha', 'promotion_number', 'promotion_sha', 'no_ci_since',
    'next_check_at', 'error', 'expected_dev_sha', 'expected_prod_sha']);
  const fields = Object.entries(extra).filter(([key]) => allowed.has(key));
  const now = Date.now();
  // What was being checked belongs to the state it was checked in.
  const clauses = ['checks=NULL', 'state=?', 'updated_at=?', ...fields.map(([key]) => `${key}=?`)];
  db.prepare(`UPDATE runs SET ${clauses.join(',')} WHERE id=?`)
    .run(state, now, ...fields.map(([, value]) => value), id);
  db.prepare('INSERT INTO run_events(run_id,at,state,message) VALUES(?,?,?,?)').run(id, now, state, message);
  return db.prepare('SELECT * FROM runs WHERE id=?').get(id);
}

export function schedule(db, id, delayMs = 20_000) {
  db.prepare('UPDATE runs SET next_check_at=?,updated_at=? WHERE id=?').run(Date.now() + delayMs, Date.now(), id);
}
