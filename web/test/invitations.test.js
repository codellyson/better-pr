import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createSession } from '../src/store.js';
import { tokenCipher } from '../src/security.js';

const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

function setup({ github = true } = {}) {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO members(id,name,role,created_at) VALUES(?,?,?,?)').run('person', 'Ada', 'member', Date.now());
  if (github) db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?)')
    .run('github', '123', 'person', 'ada', tokenCipher(KEY).encrypt('test-token'), null, null);
  const app = createApp({ db, env: { BASE_URL: 'https://weaver.example', TOKEN_ENCRYPTION_KEY: KEY, FIRST_MEMBER_EMAIL: 'first@example.com' }, staticFile() {} });
  const { token, csrf } = createSession(db, 'person');
  async function call(method, url, { withCsrf = true } = {}) {
    const headers = { origin: 'https://weaver.example', cookie: `weaver_session=${token}` };
    if (withCsrf) headers['x-csrf-token'] = csrf;
    const req = { url, method, headers, async *[Symbol.asyncIterator]() {} };
    let status, body;
    await app.handle(req, { writeHead(value) { status = value; }, end(value) { body = value; } });
    return { status, data: JSON.parse(body) };
  }
  return { call };
}

async function withGitHub(handler, work) {
  const original = globalThis.fetch, seen = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), method = options.method || 'GET';
    seen.push(`${method} ${url.pathname}`);
    const reply = handler(method, url.pathname);
    if (reply === undefined) throw new Error(`Unexpected provider call: ${method} ${url.pathname}`);
    return { ok: true, status: reply === null ? 204 : 200, json: async () => reply };
  };
  try { await work(seen); } finally { globalThis.fetch = original; }
}

test('pending GitHub invitations are listed for the signed-in member', async () => {
  const { call } = setup();
  await withGitHub((_, path) => path === '/user/orgs' ? [{ login: 'example-org' }] : path === '/user/repository_invitations' ? [{
    id: 42, permissions: 'write', created_at: '2026-10-01T00:00:00Z', inviter: { login: 'faith' },
    repository: { full_name: 'faith/pay-frontend', private: true },
  }] : undefined, async () => {
    const result = await call('GET', '/api/invitations');
    assert.equal(result.status, 200);
    assert.deepEqual(result.data.items, [{ id: 42, repo: 'faith/pay-frontend', inviter: 'faith', permissions: 'write',
      createdAt: '2026-10-01T00:00:00Z', private: true }]);
    assert.deepEqual(result.data.orgs, ['example-org']);
  });
});

test('members without GitHub see no invitations and make no provider call', async () => {
  const { call } = setup({ github: false });
  await withGitHub(() => undefined, async seen => {
    assert.deepEqual((await call('GET', '/api/invitations')).data, { items: [] });
    assert.equal(seen.length, 0);
  });
});

test('accepting an invitation needs the session token and calls GitHub with the member account', async () => {
  const { call } = setup();
  await withGitHub((method, path) => method === 'PATCH' && path === '/user/repository_invitations/42' ? null : undefined, async seen => {
    assert.equal((await call('POST', '/api/invitations/42/accept', { withCsrf: false })).status, 403);
    assert.equal(seen.length, 0);
    const accepted = await call('POST', '/api/invitations/42/accept');
    assert.equal(accepted.status, 200);
    assert.deepEqual(seen, ['PATCH /user/repository_invitations/42']);
    assert.equal((await call('POST', '/api/invitations/abc/accept')).status, 404);
  });
});
