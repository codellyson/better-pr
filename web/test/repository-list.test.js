import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequest, listRepositories, searchBranches } from '../src/providers.js';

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
