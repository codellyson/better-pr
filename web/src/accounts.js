import { randomUUID } from 'node:crypto';

const ACTIVE = "state NOT IN ('done','failed','stopped','needs_confirmation')";

/**
 * Saves a GitHub or GitLab account someone just proved is theirs, and returns whose it is.
 * With `memberId` it joins that person; otherwise it signs in its owner, or starts a new person.
 */
export function saveAccount({ db, cipher }, provider, { tokens, person }, memberId = null) {
  const owner = db.prepare('SELECT member_id FROM identities WHERE provider=? AND provider_id=?').get(provider, person.id)?.member_id;
  let id = memberId || owner;
  if (!id) {
    id = randomUUID();
    db.prepare('INSERT INTO members VALUES(?,?,?)').run(id, person.name, Date.now());
  }
  const replaced = db.prepare('SELECT provider_id FROM identities WHERE provider=? AND member_id=? AND provider_id<>?').get(provider, id, person.id);
  if (replaced) {
    if (db.prepare(`SELECT 1 FROM runs WHERE started_by=? AND provider=? AND ${ACTIVE} LIMIT 1`).get(id, provider))
      throw Object.assign(new Error('Finish or stop your active runs before switching accounts.'), { status: 409 });
    db.prepare('DELETE FROM identities WHERE provider=? AND provider_id=?').run(provider, replaced.provider_id);
  }
  if (owner && owner !== id) moveAccount(db, provider, owner, id);
  db.prepare(`INSERT INTO identities(provider,provider_id,member_id,login,access_token,refresh_token,expires_at)
    VALUES(?,?,?,?,?,?,?) ON CONFLICT(provider,provider_id) DO UPDATE SET
    login=excluded.login,access_token=excluded.access_token,refresh_token=excluded.refresh_token,expires_at=excluded.expires_at`)
    .run(provider, person.id, id, person.login, cipher.encrypt(tokens.access_token),
      cipher.encrypt(tokens.refresh_token), tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : null);
  return id;
}

// Someone signed in with each account separately, then connected them: the account's repositories and runs follow it.
function moveAccount(db, provider, from, to) {
  db.prepare('UPDATE identities SET member_id=? WHERE provider=? AND member_id=?').run(to, provider, from);
  db.prepare('UPDATE runs SET started_by=? WHERE provider=? AND started_by=?').run(to, provider, from);
  db.prepare('INSERT OR IGNORE INTO follows(member_id,provider,path,pinned) SELECT ?, provider, path, pinned FROM follows WHERE provider=? AND member_id=?').run(to, provider, from);
  db.prepare('DELETE FROM follows WHERE provider=? AND member_id=?').run(provider, from);
  db.prepare('INSERT OR IGNORE INTO unfollows SELECT ?, provider, path FROM unfollows WHERE provider=? AND member_id=?').run(to, provider, from);
  db.prepare('DELETE FROM unfollows WHERE provider=? AND member_id=?').run(provider, from);
  db.prepare('INSERT OR IGNORE INTO targets SELECT ?, provider, path, branches, target FROM targets WHERE provider=? AND member_id=?').run(to, provider, from);
  db.prepare('DELETE FROM targets WHERE provider=? AND member_id=?').run(provider, from);
  if (db.prepare('SELECT 1 FROM identities WHERE member_id=?').get(from)) return;
  // Nothing signs in as `from` any more. Old runs through an account it had replaced still need a person.
  db.prepare('UPDATE runs SET started_by=? WHERE started_by=?').run(to, from);
  db.prepare('DELETE FROM follows WHERE member_id=?').run(from);
  db.prepare('DELETE FROM unfollows WHERE member_id=?').run(from);
  db.prepare('DELETE FROM targets WHERE member_id=?').run(from);
  db.prepare('UPDATE OR IGNORE notices SET member_id=? WHERE member_id=?').run(to, from);
  for (const table of ['notices', 'watchers', 'push_subscriptions', 'sessions']) db.prepare(`DELETE FROM ${table} WHERE member_id=?`).run(from);
  db.prepare('DELETE FROM members WHERE id=?').run(from);
}
