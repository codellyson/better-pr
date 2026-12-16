import assert from 'node:assert/strict';
import test from 'node:test';
import { providerUser } from '../src/providers.js';

test('GitHub profile request identifies better-pr to the REST API', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.github.com/user');
    assert.equal(options.headers['User-Agent'], 'better-pr');
    assert.equal(options.headers['X-GitHub-Api-Version'], '2022-11-28');
    assert.equal(options.headers.Authorization, 'Bearer example-token');
    return { ok: true, json: async () => ({ id: 123, login: 'ada', name: 'Ada' }) };
  };
  try {
    assert.deepEqual(await providerUser('github', 'example-token'), { id: '123', login: 'ada', name: 'Ada' });
  } finally {
    globalThis.fetch = original;
  }
});
