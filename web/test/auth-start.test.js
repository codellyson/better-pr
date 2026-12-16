import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';

test('first admin must supply the bootstrap code before OAuth starts', async () => {
  const db = openDatabase(':memory:');
  const app = createApp({ db, env: {
    BASE_URL: 'https://weaver.example',
    TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    BOOTSTRAP_CODE: 'a-long-bootstrap-code',
    GITHUB_CLIENT_ID: 'client-id',
    GITHUB_CLIENT_SECRET: 'client-secret',
  }, staticFile() {} });

  async function start(invite) {
    const req = {
      url: '/auth/start', method: 'POST', headers: { origin: 'https://weaver.example' },
      async *[Symbol.asyncIterator]() { yield Buffer.from(JSON.stringify({ provider: 'github', invite })); },
    };
    let status, body;
    await app.handle(req, { writeHead(value) { status = value; }, end(value) { body = value; } });
    return { status, data: JSON.parse(body) };
  }

  assert.deepEqual(await start(''), { status: 400, data: { error: 'Enter your bootstrap code to create the workspace.' } });
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM oauth_states').get().count, 0);
  const allowed = await start('a-long-bootstrap-code');
  assert.equal(allowed.status, 200);
  assert.match(allowed.data.url, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM oauth_states').get().count, 1);
});
