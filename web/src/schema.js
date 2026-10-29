export const SCHEMA = `
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','member')),
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),
      csrf_hash TEXT NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      token_hash TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES members(id),
      used_by TEXT REFERENCES members(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_codes (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, link_hash TEXT NOT NULL UNIQUE,
      attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
`;


// Columns added after the first release. Each ALTER fails harmlessly on a database that already has it.
export const MIGRATIONS = [
  'ALTER TABLE members ADD COLUMN email TEXT',
  'CREATE UNIQUE INDEX IF NOT EXISTS members_email ON members(email)',
  'ALTER TABLE invites ADD COLUMN email TEXT',
];
