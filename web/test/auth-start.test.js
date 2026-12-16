import assert from 'node:assert/strict';
import test from 'node:test';
import { oauthURL } from '../src/providers.js';

test('both providers get a PKCE challenge and their own callback', () => {
  const config = { baseURL: 'https://better-pr.example', github: { clientId: 'gh' }, gitlab: { clientId: 'gl' } };
  for (const [provider, host] of [['github', 'github.com'], ['gitlab', 'gitlab.com']]) {
    const url = new URL(oauthURL(provider, config, 'state', 'verifier'));
    assert.equal(url.host, host);
    assert.equal(url.searchParams.get('redirect_uri'), `https://better-pr.example/auth/${provider}/callback`);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.ok(!url.href.includes('verifier'));
  }
});
