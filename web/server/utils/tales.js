// Tale storage and the conjure rate limit. `db` is a D1 database, or anything with D1's
// prepare(sql).bind(...).first() / .all() / .run() shape (see sqliteAsD1 for local dev and tests).

// Anyone may conjure without signing in, so these caps are what keeps the model bill bounded.
export const PER_VISITOR_PER_HOUR = 12, PER_DAY = 300;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS conjures (visitor TEXT NOT NULL, at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS conjures_by_visitor ON conjures(visitor, at)',
  `CREATE TABLE IF NOT EXISTS tales (id TEXT PRIMARY KEY, title TEXT NOT NULL, tradition TEXT NOT NULL, opening TEXT NOT NULL,
    paragraphs TEXT NOT NULL, moral TEXT NOT NULL, "cast" TEXT NOT NULL, created_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS tales_newest ON tales(created_at)',
  'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)',
  `CREATE TABLE IF NOT EXISTS login_codes (id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL, link_hash TEXT NOT NULL UNIQUE,
    attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
  'CREATE TABLE IF NOT EXISTS bookmarks (user_id TEXT NOT NULL, tale_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(user_id, tale_id))',
];
// Columns added after a table first shipped; each fails harmlessly once it exists.
const ADDED_COLUMNS = ['ALTER TABLE tales ADD COLUMN user_id TEXT'];
const ready = new WeakMap();
export function prepareSchema(db) {
  if (!ready.has(db)) ready.set(db, (async () => {
    for (const sql of SCHEMA) await db.prepare(sql).run();
    for (const sql of ADDED_COLUMNS) await db.prepare(sql).run().catch(error => { if (!/duplicate column/i.test(error.message)) throw error; });
    await db.prepare('CREATE INDEX IF NOT EXISTS tales_by_author ON tales(user_id, created_at)').run();
  })());
  return ready.get(db);
}

export class LimitError extends Error {}

// Records the attempt only when it is allowed, so refused visitors don't extend their own wait.
export async function claimConjure(db, visitor, now = Date.now()) {
  await prepareSchema(db);
  await db.prepare('DELETE FROM conjures WHERE at<?').bind(now - 86_400_000).run();
  const today = await db.prepare('SELECT COUNT(*) AS n FROM conjures').first();
  if (today.n >= PER_DAY) throw new LimitError('Weaver has told all its tales for today. Come back tomorrow.');
  const hour = await db.prepare('SELECT COUNT(*) AS n FROM conjures WHERE visitor=? AND at>?').bind(visitor, now - 3_600_000).first();
  if (hour.n >= PER_VISITOR_PER_HOUR) throw new LimitError('That is a lot of tales for one hour. Rest by the fire and come back soon.');
  await db.prepare('INSERT INTO conjures(visitor,at) VALUES(?,?)').bind(visitor, now).run();
}

const slug = (title) => title.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tale';

export async function saveTale(db, tale, userId = null, now = Date.now()) {
  await prepareSchema(db);
  const id = `${slug(tale.title)}-${crypto.randomUUID().slice(0, 6)}`;
  await db.prepare('INSERT INTO tales(id,title,tradition,opening,paragraphs,moral,"cast",user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(id, tale.title, tale.tradition, tale.opening, JSON.stringify(tale.paragraphs), tale.moral, JSON.stringify(tale.cast || []), userId, now).run();
  return id;
}

const fromRow = (row) => row && { ...row, paragraphs: JSON.parse(row.paragraphs), cast: JSON.parse(row.cast) };

export async function getTale(db, id) {
  await prepareSchema(db);
  return fromRow(await db.prepare('SELECT id,title,tradition,opening,paragraphs,moral,"cast",created_at FROM tales WHERE id=?').bind(id).first());
}

export async function listTales(db, { limit = 30, before = Number.MAX_SAFE_INTEGER } = {}) {
  await prepareSchema(db);
  const { results } = await db.prepare('SELECT id,title,tradition,"cast",moral,created_at FROM tales WHERE created_at<? ORDER BY created_at DESC LIMIT ?')
    .bind(before, limit).all();
  return results.map(row => ({ ...row, cast: JSON.parse(row.cast) }));
}

export async function setBookmark(db, userId, taleId, on, now = Date.now()) {
  await prepareSchema(db);
  if (!on) return db.prepare('DELETE FROM bookmarks WHERE user_id=? AND tale_id=?').bind(userId, taleId).run();
  if (!(await db.prepare('SELECT 1 AS ok FROM tales WHERE id=?').bind(taleId).first())) return null;
  return db.prepare('INSERT OR IGNORE INTO bookmarks(user_id,tale_id,created_at) VALUES(?,?,?)').bind(userId, taleId, now).run();
}

export async function isBookmarked(db, userId, taleId) {
  await prepareSchema(db);
  return !!(await db.prepare('SELECT 1 AS ok FROM bookmarks WHERE user_id=? AND tale_id=?').bind(userId, taleId).first());
}

export async function listBookmarks(db, userId) {
  await prepareSchema(db);
  const { results } = await db.prepare('SELECT t.id,t.title,t.tradition,t."cast",t.moral,t.created_at FROM bookmarks b JOIN tales t ON t.id=b.tale_id WHERE b.user_id=? ORDER BY b.created_at DESC LIMIT 200')
    .bind(userId).all();
  return results.map(row => ({ ...row, cast: JSON.parse(row.cast) }));
}

// Wraps node:sqlite in D1's async statement shape, for `nuxt dev` and the tests.
export function sqliteAsD1(database) {
  return {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() { return database.prepare(sql).get(...values) ?? null; },
        async all() { return { results: database.prepare(sql).all(...values) }; },
        async run() { database.prepare(sql).run(...values); return { success: true }; },
      };
      return statement;
    },
  };
}
