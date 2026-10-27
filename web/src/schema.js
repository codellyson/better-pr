export const SCHEMA = `
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','member')),
      created_at INTEGER NOT NULL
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
      member_id TEXT, invite_hash TEXT, verifier TEXT, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      token_hash TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES members(id),
      used_by TEXT REFERENCES members(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS watches (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL CHECK(provider IN ('github','gitlab')),
      path TEXT NOT NULL, added_by TEXT NOT NULL REFERENCES members(id),
      created_at INTEGER NOT NULL, UNIQUE(provider, path)
    );
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL,
      destination TEXT NOT NULL, target TEXT NOT NULL, source TEXT NOT NULL,
      title TEXT NOT NULL, request_url TEXT NOT NULL, started_by TEXT NOT NULL REFERENCES members(id),
      state TEXT NOT NULL, outcome TEXT, head_sha TEXT NOT NULL, expected_dev_sha TEXT,
      expected_prod_sha TEXT, merged_sha TEXT, promotion_number INTEGER, promotion_sha TEXT,
      no_ci_since INTEGER, stop_requested INTEGER NOT NULL DEFAULT 0,
      next_check_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      error TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_run ON runs(provider, repo, number)
      WHERE state NOT IN ('done','failed','stopped','needs_confirmation');
    CREATE INDEX IF NOT EXISTS due_runs ON runs(state, next_check_at);
    CREATE TABLE IF NOT EXISTS run_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES runs(id),
      at INTEGER NOT NULL, state TEXT NOT NULL, message TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_codes (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, link_hash TEXT NOT NULL UNIQUE,
      attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      provider TEXT NOT NULL, delivery_id TEXT NOT NULL, received_at INTEGER NOT NULL,
      PRIMARY KEY(provider, delivery_id)
    );`;


// Columns added after the first release. Each ALTER fails harmlessly on a database that already has it.
export const MIGRATIONS = [
  'ALTER TABLE runs ADD COLUMN prod_branch TEXT',
  'ALTER TABLE members ADD COLUMN email TEXT',
  'CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members(email)',
  'ALTER TABLE invites ADD COLUMN email TEXT',
];
