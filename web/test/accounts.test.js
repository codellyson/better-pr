import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { saveAccount } from '../src/accounts.js';
import { createRun, createSession, openDatabase } from '../src/db.js';
import { migrate } from '../src/schema.js';
import { tokenCipher } from '../src/security.js';

const account = (id, login) => ({ tokens: { access_token: `t-${login}` }, person: { id, login, name: login } });
function setup() {
  const db = openDatabase(':memory:'), ctx = { db, cipher: tokenCipher(Buffer.alloc(32).toString('base64')) };
  const all = (table, columns) => db.prepare(`SELECT ${columns} FROM ${table} ORDER BY 1,2`).all().map(row => Object.values(row).join(' '));
  return { db, ctx, all };
}
const run = { provider: 'github', repo: 'team/app', number: 1, destination: 'dev', target: 'dev', source: 'x', title: 'x', requestURL: 'x', headSHA: 'x' };

test('someone who signed in with each account separately becomes one person', () => {
  const { db, ctx, all } = setup();
  const gitlab = saveAccount(ctx, 'gitlab', account('1', 'ada'));
  const github = saveAccount(ctx, 'github', account('1', 'ada-gh'));
  assert.notEqual(gitlab, github);
  db.prepare('INSERT INTO follows(member_id,provider,path,pinned) VALUES(?,?,?,1)').run(github, 'github', 'team/app');
  db.prepare("INSERT INTO targets VALUES(?,'github','team/app','feat/','dev')").run(github);
  createRun(db, { ...run, memberId: github }); createSession(db, github);
  // Everything better-pr keeps once someone has opened it and turned notifications on.
  db.prepare('INSERT INTO watchers VALUES(?,1,1,NULL)').run(github);
  db.prepare("INSERT INTO push_subscriptions VALUES('https://push','" + github + "','s','p','a')").run();
  for (const [member, id] of [[gitlab, 'both'], [github, 'both'], [github, 'one']]) db.prepare("INSERT INTO notices VALUES(?,?,1,1,'t','b','/',0)").run(member, id);

  assert.equal(saveAccount(ctx, 'github', account('1', 'ada-gh'), gitlab), gitlab);
  assert.deepEqual(all('members', 'id, name'), [`${gitlab} ada`]);
  assert.deepEqual(all('identities', 'provider, member_id'), [`github ${gitlab}`, `gitlab ${gitlab}`]);
  assert.deepEqual(all('follows', 'member_id, path, pinned'), [`${gitlab} team/app 1`]);
  assert.deepEqual(all('targets', 'member_id, path, branches, target'), [`${gitlab} team/app feat/ dev`]);
  assert.equal(db.prepare('SELECT started_by FROM runs').get().started_by, gitlab);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.deepEqual(all('notices', 'id, member_id'), [`both ${gitlab}`, `one ${gitlab}`]);
});

test('taking one account leaves a person their other one', () => {
  const { ctx, all } = setup();
  const ada = saveAccount(ctx, 'gitlab', account('1', 'ada'));
  const sam = saveAccount(ctx, 'gitlab', account('2', 'sam'));
  saveAccount(ctx, 'github', account('2', 'sam-gh'), sam);
  saveAccount(ctx, 'github', account('2', 'sam-gh'), ada);
  assert.deepEqual(all('identities', 'login, member_id'), [`ada ${ada}`, `sam ${sam}`, `sam-gh ${ada}`]);
});

test('switching accounts waits for active runs', () => {
  const { db, ctx } = setup();
  const ada = saveAccount(ctx, 'github', account('1', 'ada'));
  createRun(db, { ...run, memberId: ada });
  assert.throws(() => saveAccount(ctx, 'github', account('2', 'other'), ada), { status: 409 });
  assert.equal(db.prepare('SELECT login FROM identities').get().login, 'ada');
});

test('repositories followed before pins existed are kept, unpinned', () => {
  const { db } = setup();
  db.exec("INSERT INTO members VALUES('a','Ada',1); INSERT INTO follows(member_id,provider,path) VALUES('a','gitlab','team/app'); ALTER TABLE follows DROP COLUMN pinned");
  migrate(db);
  assert.deepEqual({ ...db.prepare('SELECT path,pinned FROM follows').get() }, { path: 'team/app', pinned: 0 });
});

test('a database with invitations and roles keeps its people, accounts and repositories', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE members (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','member')), created_at INTEGER NOT NULL);
    CREATE TABLE oauth_states (state_hash TEXT PRIMARY KEY, nonce_hash TEXT NOT NULL, provider TEXT NOT NULL, member_id TEXT, invite_hash TEXT, verifier TEXT, expires_at INTEGER NOT NULL);
    CREATE TABLE invites (token_hash TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES members(id), used_by TEXT REFERENCES members(id), expires_at INTEGER NOT NULL);
    CREATE TABLE watches (id TEXT PRIMARY KEY, provider TEXT NOT NULL, path TEXT NOT NULL, added_by TEXT NOT NULL REFERENCES members(id), created_at INTEGER NOT NULL, UNIQUE(provider, path));
    INSERT INTO members VALUES('a','Ada','admin',1),('s','Sam','member',2);
    INSERT INTO invites VALUES('i','a','s',9);
    INSERT INTO watches VALUES('w','gitlab','team/app','a',1);`);
  migrate(db); migrate(db);
  assert.deepEqual(db.prepare('SELECT * FROM members').all().map(row => ({ ...row })), [{ id: 'a', name: 'Ada', created_at: 1 }, { id: 's', name: 'Sam', created_at: 2 }]);
  assert.deepEqual(db.prepare('SELECT member_id, path FROM follows').all().map(row => Object.values(row)), [['a', 'team/app'], ['s', 'team/app']]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('invites','watches')").get().n, 0);
});

test('a run from when the second branch was always prd still knows where it goes', () => {
  const { db, ctx } = setup();
  const ada = saveAccount(ctx, 'github', account('1', 'ada'));
  createRun(db, { ...run, destination: 'prod', memberId: ada });
  createRun(db, { ...run, number: 2, memberId: ada });
  db.exec('ALTER TABLE runs DROP COLUMN promote_to');
  migrate(db); migrate(db);
  assert.deepEqual(db.prepare('SELECT promote_to FROM runs ORDER BY number').all().map(row => row.promote_to), ['prd', null]);
});
