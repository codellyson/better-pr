import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';

const ENV = { BASE_URL: 'https://weaver.example', TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  FIRST_MEMBER_EMAIL: 'Admin@Example.com', GITHUB_CLIENT_ID: 'client-id', GITHUB_CLIENT_SECRET: 'client-secret' };

function setup(db = openDatabase(':memory:')) {
  const outbox = [];
  const app = createApp({ db, env: ENV, staticFile() {}, mail: async message => { outbox.push(message); } });
  async function call(method, url, body, cookies = {}) {
    const headers = { origin: 'https://weaver.example',
      cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (cookies.weaver_csrf) headers['x-csrf-token'] = cookies.weaver_csrf;
    const req = { url, method, headers, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    let status, responseHeaders = {}, raw;
    await app.handle(req, { writeHead(value, h = {}) { status = value; responseHeaders = h; }, end(value) { raw = value; } });
    const set = [].concat(responseHeaders['Set-Cookie'] || []);
    const jar = Object.fromEntries(set.map(c => c.split(';')[0].split('=')).filter(([, v]) => v));
    return { status, data: raw ? JSON.parse(raw) : null, cookies: jar };
  }
  const codeFor = (email) => outbox.filter(m => m.to === email).at(-1)?.subject.match(/(\d{6})$/)?.[1];
  const linkTokenFor = (email) => outbox.filter(m => m.to === email).at(-1)?.text.match(/#verify\/([\w-]+)/)?.[1];
  return { db, outbox, call, codeFor, linkTokenFor };
}

test('a workspace with no email members needs FIRST_MEMBER_EMAIL', () => {
  assert.throws(() => createApp({ db: openDatabase(':memory:'), env: { ...ENV, FIRST_MEMBER_EMAIL: '' }, staticFile() {} }), /FIRST_MEMBER_EMAIL/);
});

test('the first-member email signs in with the emailed code', async () => {
  const { db, outbox, call, codeFor } = setup();
  assert.deepEqual((await call('POST', '/auth/email', { email: ' admin@example.com ' })).data, { ok: true });
  assert.equal(outbox.length, 1);
  const signedIn = await call('POST', '/auth/verify', { email: 'admin@example.com', code: codeFor('admin@example.com') });
  assert.equal(signedIn.status, 200);
  assert.ok(signedIn.cookies.weaver_session && signedIn.cookies.weaver_csrf);
  const boot = await call('GET', '/api/bootstrap', null, signedIn.cookies);
  assert.equal(boot.data.member.email, 'admin@example.com');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 1);
});

test('unknown emails get the same reply and no email', async () => {
  const { outbox, call } = setup();
  const reply = await call('POST', '/auth/email', { email: 'stranger@example.com' });
  assert.deepEqual([reply.status, reply.data], [200, { ok: true }]);
  assert.equal(outbox.length, 0);
  assert.equal((await call('POST', '/auth/email', { email: 'not-an-email' })).status, 400);
});

test('the emailed link signs in once', async () => {
  const { call, linkTokenFor } = setup();
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  const token = linkTokenFor('admin@example.com');
  assert.equal((await call('POST', '/auth/verify', { token })).status, 200);
  assert.equal((await call('POST', '/auth/verify', { token })).status, 400);
});

test('five wrong codes lock the code, and resends are throttled', async () => {
  const { outbox, call, codeFor } = setup();
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  const code = codeFor('admin@example.com'), wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/auth/verify', { email: 'admin@example.com', code: wrong })).status, 400);
  assert.equal((await call('POST', '/auth/verify', { email: 'admin@example.com', code })).status, 400);
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  assert.equal(outbox.length, 1, 'a second request inside a minute sends nothing');
});

test('any member can invite, and invited teammates are equal', async () => {
  const { call, codeFor, outbox } = setup();
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  const admin = (await call('POST', '/auth/verify', { email: 'admin@example.com', code: codeFor('admin@example.com') })).cookies;
  const invited = await call('POST', '/api/invites', { email: 'Teammate@Example.com' }, admin);
  assert.equal(invited.status, 201);
  assert.match(outbox.at(-1).subject, /invited you to Weaver/);
  await call('POST', '/auth/email', { email: 'teammate@example.com' });
  const teammate = await call('POST', '/auth/verify', { email: 'teammate@example.com', code: codeFor('teammate@example.com') });
  assert.equal((await call('GET', '/api/bootstrap', null, teammate.cookies)).data.member.email, 'teammate@example.com');
  assert.equal((await call('POST', '/api/invites', { email: 'other@example.com' }, teammate.cookies)).status, 201);
  await call('POST', '/auth/email', { email: 'stranger@example.com' });
  assert.equal(outbox.filter(m => m.to === 'stranger@example.com').length, 0, 'uninvited people still get nothing');
});

test('connecting a code host needs an email session first', async () => {
  const { call, codeFor } = setup();
  assert.equal((await call('POST', '/auth/start', { provider: 'github' })).status, 401);
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  const admin = (await call('POST', '/auth/verify', { email: 'admin@example.com', code: codeFor('admin@example.com') })).cookies;
  const started = await call('POST', '/auth/start', { provider: 'github' }, admin);
  assert.equal(started.status, 200);
  assert.match(started.data.url, /^https:\/\/github\.com\/login\/oauth\/authorize\?/);
});

test('a workspace created before email sign-in keeps its first member', async () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO members(id,name,role,created_at) VALUES(?,?,?,?)').run('old-admin', 'Ada', 'admin', 1);
  const { call, codeFor } = setup(db);
  await call('POST', '/auth/email', { email: 'admin@example.com' });
  assert.equal((await call('POST', '/auth/verify', { email: 'admin@example.com', code: codeFor('admin@example.com') })).status, 200);
  assert.equal(db.prepare('SELECT email FROM members WHERE id=?').get('old-admin').email, 'admin@example.com');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 1);
});
