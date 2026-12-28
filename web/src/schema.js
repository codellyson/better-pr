const SCHEMA = `
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS identities (
      provider TEXT NOT NULL CHECK(provider IN ('github','gitlab')), provider_id TEXT NOT NULL,
      member_id TEXT NOT NULL REFERENCES members(id), login TEXT NOT NULL,
      access_token TEXT NOT NULL, refresh_token TEXT, expires_at INTEGER,
      PRIMARY KEY(provider, provider_id), UNIQUE(provider, member_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
      csrf_hash TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY, nonce_hash TEXT NOT NULL, provider TEXT NOT NULL,
      member_id TEXT, return_to TEXT NOT NULL, verifier TEXT, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS desktop_logins (
      state_hash TEXT PRIMARY KEY, challenge TEXT NOT NULL, code_hash TEXT UNIQUE,
      provider TEXT NOT NULL, account TEXT, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS follows (
      member_id TEXT NOT NULL REFERENCES members(id), provider TEXT NOT NULL CHECK(provider IN ('github','gitlab')),
      path TEXT NOT NULL, pinned INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(member_id, provider, path)
    );
    -- Repositories someone removed, so adding team repositories again leaves them out.
    CREATE TABLE IF NOT EXISTS unfollows (
      member_id TEXT NOT NULL REFERENCES members(id), provider TEXT NOT NULL,
      path TEXT NOT NULL, PRIMARY KEY(member_id, provider, path)
    );
    -- Where someone's new requests go: branches is one branch, or everything under a prefix such as feat/.
    CREATE TABLE IF NOT EXISTS targets (
      member_id TEXT NOT NULL REFERENCES members(id), provider TEXT NOT NULL, path TEXT NOT NULL,
      branches TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY(member_id, provider, path, branches)
    );
    -- expected_dev_sha and expected_prod_sha are the heads of target and promote_to, whatever those are called.
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
      destination TEXT NOT NULL, target TEXT NOT NULL, source TEXT NOT NULL,
      title TEXT NOT NULL, request_url TEXT NOT NULL, started_by TEXT NOT NULL REFERENCES members(id),
      state TEXT NOT NULL, outcome TEXT, head_sha TEXT NOT NULL, expected_dev_sha TEXT,
      expected_prod_sha TEXT, merged_sha TEXT, promotion_number INTEGER, promotion_sha TEXT,
      no_ci_since INTEGER, stop_requested INTEGER NOT NULL DEFAULT 0,
      next_check_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      error TEXT, promote_to TEXT, checks TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(provider, repo, number)
      WHERE state NOT IN ('done','failed','stopped','needs_confirmation');
    CREATE INDEX IF NOT EXISTS due_runs ON runs(state, next_check_at);
    CREATE TABLE IF NOT EXISTS run_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES runs(id),
      at INTEGER NOT NULL, state TEXT NOT NULL, message TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      provider TEXT NOT NULL, delivery_id TEXT NOT NULL, received_at INTEGER NOT NULL,
      PRIMARY KEY(provider, delivery_id)
    );
    -- What each person was told, and how far better-pr had looked on their behalf.
    CREATE TABLE IF NOT EXISTS notices (
      member_id TEXT NOT NULL REFERENCES members(id), id TEXT NOT NULL, at INTEGER NOT NULL, found_at INTEGER NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, path TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(member_id, id)
    );
    CREATE TABLE IF NOT EXISTS watchers (
      member_id TEXT PRIMARY KEY REFERENCES members(id), seen_at INTEGER NOT NULL, looked_at INTEGER NOT NULL, known TEXT
    );
    -- Browsers to push to, each only for as long as the session that asked for it.
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), session_hash TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

/** Creates the tables, and moves a database from when better-pr had invitations, roles and one shared repository list. */
export function migrate(db) {
  const columns = table => db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
  // Half-finished sign-ins last ten minutes: dropping them only means starting again.
  if (columns('oauth_states').includes('invite_hash')) db.exec('DROP TABLE oauth_states');
  if (columns('desktop_logins').includes('member_id')) db.exec('DROP TABLE desktop_logins');
  db.exec(SCHEMA);
  db.exec('DROP TABLE IF EXISTS invites');
  if (columns('watches').length) {
    db.exec('INSERT OR IGNORE INTO follows(member_id,provider,path) SELECT m.id, w.provider, w.path FROM watches w CROSS JOIN members m');
    db.exec('DROP TABLE watches');
  }
  // Runs from when the second branch could only be prd.
  if (!columns('runs').includes('promote_to')) {
    db.exec('ALTER TABLE runs ADD COLUMN promote_to TEXT');
    db.exec("UPDATE runs SET promote_to='prd' WHERE destination='prod'");
  }
  if (!columns('runs').includes('checks')) db.exec('ALTER TABLE runs ADD COLUMN checks TEXT');
  if (!columns('follows').includes('pinned')) db.exec('ALTER TABLE follows ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0');
  if (!columns('identities').includes('teams_synced_at')) db.exec('ALTER TABLE identities ADD COLUMN teams_synced_at INTEGER');
  if (columns('members').includes('role')) db.exec('ALTER TABLE members DROP COLUMN role');
}
