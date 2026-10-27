import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, createRun } from '../src/db.js';
import { tokenCipher } from '../src/security.js';
import { blocker, gate, makeEngine } from '../src/engine.js';
import { productionBranch } from '../src/providers.js';

const cipher = tokenCipher('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');

function workspace() {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO members(id,name,role,created_at) VALUES(?,?,?,?)').run('person', 'Ada', 'member', Date.now());
  db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?)').run('github', '123', 'person', 'ada', cipher.encrypt('test-token'), null, null);
  return { db, cipher, config: { github: {}, gitlab: {} } };
}

// Routes GitHub API calls to a handler; a handler returning undefined fails the test.
async function withGitHub(handler, work) {
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const path = new URL(input).pathname, method = options.method || 'GET';
    const reply = handler(method, path, options.body && JSON.parse(options.body));
    if (reply === undefined) throw new Error(`Unexpected provider call: ${method} ${path}`);
    const status = reply.status || 200;
    return { ok: status < 400, status, json: async () => reply.data ?? reply };
  };
  try { return await work(); } finally { globalThis.fetch = original; }
}

const pull = (base, extra = {}) => ({ number: 12, title: 'Fix cart', html_url: 'https://github.com/team/app/pull/12',
  head: { ref: 'feature', sha: 'head1' }, base: { ref: base }, state: 'open', draft: false,
  mergeable: true, mergeable_state: 'clean', user: { login: 'ada' }, ...extra });
const passing = path => /\/status$/.test(path) ? { state: 'success', statuses: [{ state: 'success' }] }
  : /\/check-runs$/.test(path) ? { check_runs: [] } : undefined;

test('requests whose checks are still running can ship and wait', () => {
  for (const mergeStatus of ['ci_still_running', 'ci_must_pass', 'checking', 'unchecked', 'blocked', 'unknown']) {
    const item = { draft: false, mergeable: false, mergeStatus };
    assert.equal(blocker(item), null, mergeStatus);
    assert.equal(gate(item, { state: 'pending' }), 'waiting', mergeStatus);
  }
  assert.equal(gate({ draft: false, mergeable: false, mergeStatus: 'ci_still_running' }, { state: 'passed' }), 'waiting');
  assert.equal(gate({ draft: false, mergeable: null }, { state: 'passed' }), 'waiting');
});

test('hard merge blockers still stop a ship before it starts', () => {
  assert.match(blocker({ draft: true, mergeable: true }), /draft/);
  assert.match(blocker({ draft: false, mergeable: false, mergeStatus: 'dirty' }), /cannot merge.*dirty/);
  assert.match(blocker({ draft: false, mergeable: false, mergeStatus: 'not_approved' }), /not_approved/);
  // GitHub "blocked" after checks pass means an approval or required check is missing.
  assert.match(gate({ draft: false, mergeable: false, mergeStatus: 'blocked' }, { state: 'passed' }), /approval/);
  assert.match(gate({ draft: false, mergeable: false, mergeStatus: 'ci_still_running' }, { state: 'failed' }), /failed/);
});

test('a mergeable request with no pipeline merges at once', () => {
  assert.equal(gate({ draft: false, mergeable: true }, { state: 'missing' }), null);
  assert.equal(gate({ draft: false, mergeable: false, mergeStatus: 'checking' }, { state: 'missing' }), 'missing');
});

test('a branch with no pipeline finishes after the grace period instead of failing', async () => {
  const ctx = workspace();
  const run = createRun(ctx.db, { provider: 'github', repo: 'team/app', number: 12, destination: 'target', target: 'main',
    source: 'feature', title: 'Fix cart', requestURL: 'https://github.com/team/app/pull/12', memberId: 'person', headSHA: 'head1' });
  let main = 'main0';
  await withGitHub((method, path) => {
    if (path === '/repos/team/app/pulls/12' && method === 'GET') return pull('main');
    if (path === '/repos/team/app/pulls/12/merge' && method === 'PUT') { main = 'merge1'; return { merged: true, sha: 'merge1' }; }
    if (path.endsWith('/branches/main')) return { commit: { sha: main } };
    if (path.endsWith('/status')) return { state: 'pending', statuses: [] };
    if (path.endsWith('/check-runs')) return { check_runs: [] };
  }, async () => {
    const engine = makeEngine(ctx);
    const read = () => ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    await engine.process(run);
    assert.equal(read().state, 'waiting_target', 'merged without waiting for checks that never appear');
    await engine.process(read());
    assert.equal(read().state, 'waiting_target', 'still inside the grace period');
    assert.ok(read().no_ci_since);
    ctx.db.prepare('UPDATE runs SET no_ci_since=? WHERE id=?').run(Date.now() - 6 * 60_000, run.id);
    await engine.process(read());
    assert.equal(read().state, 'done');
    assert.equal(read().outcome, 'merged');
    assert.match(ctx.db.prepare('SELECT message FROM run_events WHERE run_id=? ORDER BY id DESC').get(run.id).message, /no pipeline ran/);
  });
});

test('production branch is prd, else main, else master', async () => {
  const ctx = workspace();
  const repo = existing => (_, path) => {
    const branch = path.split('/').pop();
    return existing.includes(branch) ? { commit: { sha: `${branch}-sha` } } : { status: 404, data: { message: 'Branch not found' } };
  };
  assert.equal(await withGitHub(repo(['prd', 'main']), () => productionBranch(ctx, 'person', 'github', 'team/app')), 'prd');
  assert.equal(await withGitHub(repo(['main', 'master']), () => productionBranch(ctx, 'person', 'github', 'team/app')), 'main');
  assert.equal(await withGitHub(repo(['master']), () => productionBranch(ctx, 'person', 'github', 'team/app')), 'master');
  assert.equal(await withGitHub(repo([]), () => productionBranch(ctx, 'person', 'github', 'team/app')), null);
  await assert.rejects(withGitHub(() => ({ status: 500, data: { message: 'down' } }),
    () => productionBranch(ctx, 'person', 'github', 'team/app')), /down/);
});

test('a request targeting main merges into main and finishes there', async () => {
  const ctx = workspace();
  const run = createRun(ctx.db, { provider: 'github', repo: 'team/app', number: 12, destination: 'target', target: 'main',
    source: 'feature', title: 'Fix cart', requestURL: 'https://github.com/team/app/pull/12', memberId: 'person', headSHA: 'head1' });
  let main = 'main0';
  await withGitHub((method, path) => {
    if (path === '/repos/team/app/pulls/12' && method === 'GET') return pull('main');
    if (path === '/repos/team/app/pulls/12/merge' && method === 'PUT') { main = 'merge1'; return { merged: true, sha: 'merge1' }; }
    if (path.endsWith('/branches/main')) return { commit: { sha: main } };
    return passing(path);
  }, async () => {
    const engine = makeEngine(ctx);
    await engine.process(run);
    const merged = ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    assert.equal(merged.state, 'waiting_target');
    assert.equal(merged.merged_sha, 'merge1');
    await engine.process(merged);
    const done = ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    assert.equal(done.state, 'done');
    assert.equal(done.outcome, 'merged');
  });
});

test('production runs promote dev to the detected branch', async () => {
  const ctx = workspace();
  const run = createRun(ctx.db, { provider: 'github', repo: 'team/app', number: 12, destination: 'prod', target: 'dev',
    source: 'feature', title: 'Fix cart', requestURL: 'https://github.com/team/app/pull/12', memberId: 'person',
    headSHA: 'head1', devSHA: 'dev0', prodSHA: 'main0', prodBranch: 'main' });
  let dev = 'dev0', promotionBase;
  await withGitHub((method, path, body) => {
    if (path === '/repos/team/app/pulls/12' && method === 'GET') return pull('dev');
    if (path === '/repos/team/app/pulls/12/merge' && method === 'PUT') { dev = 'merge1'; return { merged: true, sha: 'merge1' }; }
    if (path.endsWith('/branches/dev')) return { commit: { sha: dev } };
    if (path.endsWith('/branches/main')) return { commit: { sha: 'main0' } };
    if (path === '/repos/team/app/pulls' && method === 'GET') return [];
    if (path === '/repos/team/app/pulls' && method === 'POST') {
      promotionBase = body.base;
      return { number: 99, title: body.title, html_url: 'https://github.com/team/app/pull/99', head: { ref: 'dev', sha: dev },
        base: { ref: body.base }, state: 'open', draft: false, user: { login: 'ada' } };
    }
    return passing(path);
  }, async () => {
    const engine = makeEngine(ctx);
    await engine.process(run);
    await engine.process(ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id));
    const promoted = ctx.db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    assert.equal(promoted.state, 'waiting_promotion');
    assert.equal(promotionBase, 'main');
  });
});

test('reopening an existing database keeps the production branch column', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'weaver-')), 'weaver.db');
  openDatabase(path).close();
  const db = openDatabase(path);
  assert.ok(db.prepare('PRAGMA table_info(runs)').all().some(column => column.name === 'prod_branch'));
});
