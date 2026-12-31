import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequest, listRepositories, markReady, pushedBranches, searchBranches, usesChecks } from '../src/providers.js';

test('GitHub repository listing pages through all accessible results', async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  const ctx = {
    db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' },
    config: {},
  };
  globalThis.fetch = async url => {
    urls.push(String(url));
    const page = Number(new URL(url).searchParams.get('page'));
    const count = page === 1 ? 100 : 3;
    return Response.json(Array.from({ length: count }, (_, index) => ({
      full_name: `team/repo-${(page - 1) * 100 + index + 1}`,
      private: true,
      updated_at: '2026-10-27T00:00:00Z',
    })));
  };
  try {
    const first = await listRepositories(ctx, 'member', 'github', 1);
    const second = await listRepositories(ctx, 'member', 'github', 2);
    assert.equal(first.items.length, 100);
    assert.equal(first.hasMore, true);
    assert.equal(second.items.length, 3);
    assert.equal(second.hasMore, false);
    assert.equal(second.items[2].path, 'team/repo-103');
    assert.ok(urls.every(url => new URL(url).searchParams.get('per_page') === '100'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GitHub branch search lists the latest work first', async () => {
  const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
  const original = globalThis.fetch;
  let repository = { refs: { nodes: [{ name: 'old/1.0', target: { committedDate: '2025-01-01T00:00:00Z' } }, { name: 'release/1.0', target: { committedDate: '2026-01-01T00:00:00Z' } }] } }, sent;
  globalThis.fetch = async (url, options) => { assert.equal(url, 'https://api.github.com/graphql'); sent = JSON.parse(options.body).variables; return new Response(JSON.stringify({ data: { repository } })); };
  try {
    assert.deepEqual(await searchBranches(ctx, 'person', 'github', 'team/app', '1.0'), ['release/1.0', 'old/1.0']);
    assert.deepEqual(sent, { owner: 'team', name: 'app', search: '1.0' });
    repository = null;
    await assert.rejects(searchBranches(ctx, 'person', 'github', 'team/app', ''), { status: 404 });
  } finally { globalThis.fetch = original; }
});

test('a refused GitHub pull request says why, not just that it failed', async () => {
  const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
  const original = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, options) => { sent = JSON.parse(options.body); return new Response(JSON.stringify({ message: 'Validation Failed', errors: [{ message: 'A pull request already exists for team:fix.' }] }), { status: 422 }); };
  try {
    await assert.rejects(createRequest(ctx, 'person', 'github', 'team/app', { from: 'fix', to: 'main', title: 'Fix', description: 'Why', draft: true }),
      { message: 'A pull request already exists for team:fix.' });
    assert.deepEqual(sent, { title: 'Fix', head: 'fix', base: 'main', body: 'Why', draft: true });
  } finally { globalThis.fetch = original; }
});

test('on GitHub, marks a draft ready, and says why when it may not', async () => {
  const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
  const original = globalThis.fetch;
  let sent, answer = { data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } };
  globalThis.fetch = async (url, options) => {
    if (!url.endsWith('/graphql')) return new Response(JSON.stringify({ node_id: 'PR_3', draft: true }));
    sent = JSON.parse(options.body); return new Response(JSON.stringify(answer));
  };
  try {
    await markReady(ctx, 'person', 'github', 'team/app', 3);
    assert.match(sent.query, /markPullRequestReadyForReview/);
    assert.deepEqual(sent.variables, { id: 'PR_3' });
    answer = { data: null, errors: [{ type: 'FORBIDDEN', message: 'ada does not have the correct permissions' }] };
    await assert.rejects(markReady(ctx, 'person', 'github', 'team/app', 3), { status: 403, message: 'ada does not have the correct permissions' });
  } finally { globalThis.fetch = original; }
});

test('on GitHub, offers only your own recent branches that have no request', async () => {
  const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
  const branch = (name, extra = {}, request) => ({ name, target: { oid: name, committedDate: new Date().toISOString(), committedViaWeb: false, messageHeadline: name, author: { user: { login: 'ada' } }, ...extra },
    associatedPullRequests: { nodes: request ? [request] : [] } });
  const nodes = [branch('ready'), branch('more-since-merge', {}, { state: 'MERGED', headRefOid: 'older' }), branch('open', {}, { state: 'OPEN', headRefOid: 'older' }),
    branch('merged', {}, { state: 'MERGED', headRefOid: 'merged' }), branch('main'), branch('dev', { committedViaWeb: true }),
    branch('sams', { author: { user: { login: 'sam' } } }), branch('unknown', { author: { user: null } }), branch('old', { committedDate: '2020-01-01T00:00:00Z' })];
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { repository: { defaultBranchRef: { target: { oid: 'main' } }, refs: { nodes } } } }));
  try { assert.deepEqual((await pushedBranches(ctx, 'person', 'github', 'team/app', 'ada')).map(x => x.branch), ['ready', 'more-since-merge']); }
  finally { globalThis.fetch = original; }
});

test('on GitHub, knows a repository where nothing checks requests', async () => {
  const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) },
    cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
  const original = globalThis.fetch;
  let runs = 0, apps = ['github-actions'], code = 200;
  globalThis.fetch = async url => new Response(JSON.stringify(url.includes('/actions/runs') ? { total_count: runs } : url.includes('/check-runs') ? { check_runs: apps.map(slug => ({ app: { slug } })) } : { statuses: [] }), { status: code });
  const uses = () => usesChecks(ctx, 'person', 'github', 'team/app', 'main', 'request');
  try {
    assert.equal(await uses(), false, 'a deploy workflow on main does not check requests');
    runs = 3; assert.equal(await uses(), true);
    runs = 0; apps = ['vercel']; assert.equal(await uses(), true);
    code = 403; assert.equal(await uses(), true, 'unsure means wait');
  } finally { globalThis.fetch = original; }
});
