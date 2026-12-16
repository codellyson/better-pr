import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/db.js';
import { startFakeGitLab } from './fake-gitlab.js';

const BOOTSTRAP = 'a-long-bootstrap-code';
const request = 'provider=gitlab&repo=team%2Fapp&number=12';

async function setup(t) {
  const gitlab = await startFakeGitLab();
  const db = openDatabase(':memory:');
  let app;
  const server = createServer((req, res) => app.handle(req, res));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const base = `http://localhost:${server.address().port}`;
  app = createApp({ db, staticFile() {}, defer() {}, env: { BASE_URL: base, GITLAB_URL: gitlab.url, BOOTSTRAP_CODE: BOOTSTRAP,
    TOKEN_ENCRYPTION_KEY: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', GITLAB_CLIENT_ID: 'id', GITLAB_CLIENT_SECRET: 'secret' } });
  t.after(() => { server.close(); gitlab.close(); });

  // Follows a sign-in the way a browser does: to the provider and back, carrying the state cookie.
  async function browse(url, cookie) {
    const provider = await fetch(url, { redirect: 'manual' });
    return fetch(provider.headers.get('location'), { redirect: 'manual', headers: { Cookie: cookie } });
  }
  async function webSignIn() {
    const start = await fetch(`${base}/auth/start`, { method: 'POST', headers: { Origin: base }, body: JSON.stringify({ provider: 'gitlab', invite: BOOTSTRAP }) });
    const done = await browse((await start.json()).url, start.headers.getSetCookie()[0].split(';')[0]);
    return done.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  }
  async function desktopSignIn(verifier = 'v'.repeat(43)) {
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const start = await fetch(`${base}/auth/desktop?provider=gitlab&challenge=${challenge}`, { redirect: 'manual' });
    return browse(start.headers.get('location'), start.headers.getSetCookie()[0].split(';')[0]);
  }
  const redeem = (code, verifier = 'v'.repeat(43)) => fetch(`${base}/auth/desktop/token`, { method: 'POST', body: JSON.stringify({ code, verifier }) });
  async function desktop() {
    const html = await (await desktopSignIn()).text();
    const { token } = await (await redeem(html.match(/weaver:\/\/auth\?code=([\w-]+)/)[1])).json();
    const call = (path, method = 'GET', body) => fetch(base + path, { method, headers: { Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
    await call('/api/watches', 'POST', { provider: 'gitlab', repo: 'team/app' });
    return call;
  }
  return { gitlab, db, base, app, webSignIn, desktopSignIn, redeem, desktop };
}

test('a desktop code is worth one session, and only to the app that asked', async t => {
  const { webSignIn, desktopSignIn, redeem } = await setup(t);
  await webSignIn();
  const code = async () => (await (await desktopSignIn()).text()).match(/weaver:\/\/auth\?code=([\w-]+)/)[1];

  const stolen = await code();
  assert.equal((await redeem(stolen, 'someone-else')).status, 403);
  assert.equal((await redeem(stolen)).status, 403, 'a failed attempt burns the code');

  const good = await code();
  assert.match((await (await redeem(good)).json()).token, /^[\w-]{43}$/);
  assert.equal((await redeem(good)).status, 403);
});

test('desktop sign-in does not let an uninvited account in', async t => {
  const { db, desktopSignIn } = await setup(t);
  const response = await desktopSignIn();
  assert.equal(response.status, 403);
  assert.match(await response.text(), /not in the workspace yet/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM members').get().n, 0);
});

test('cookies still need the CSRF token; bearer sessions do not', async t => {
  const { base, webSignIn, desktop } = await setup(t);
  const cookie = await webSignIn();
  const post = headers => fetch(`${base}/api/invites`, { method: 'POST', headers });
  assert.equal((await post({ Cookie: cookie, Origin: base })).status, 403);
  assert.equal((await post({ Cookie: cookie, Origin: 'https://evil.example' })).status, 403);
  assert.equal((await (await desktop())('/api/invites', 'POST')).status, 201);
});

test('a GitLab request arrives whole, across pages', async t => {
  const { gitlab, webSignIn, desktop } = await setup(t);
  await webSignIn();
  const call = await desktop();
  const review = await (await call(`/api/review?${request}`)).json();
  assert.deepEqual(review.files.map(f => [f.path, f.status, f.truncated]), [['src/cart.js', 'modified', false],
    ['test/cart.test.js', 'added', false], ['docs/cart.md', 'renamed', false], ['package-lock.json', 'modified', true]]);
  assert.equal(review.files[2].previousPath, 'docs/old.md');
  assert.equal(review.baseSHA, 'b'.repeat(40));

  gitlab.state.files = Array.from({ length: 230 }, (_, i) => ({ old_path: `f${i}`, new_path: `f${i}`, diff: '@@ -1 +1 @@\n-a\n+b\n' }));
  assert.equal((await (await call(`/api/review?${request}`)).json()).files.length, 230);
});

test('merging to dev follows the merge commit, not the source head', async t => {
  const { app, db, webSignIn, desktop } = await setup(t);
  await webSignIn();
  const call = await desktop();
  const ship = headSHA => call('/api/runs', 'POST', { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'dev', headSHA });
  assert.equal((await ship('9'.repeat(40))).status, 409, 'commits nobody reviewed are not merged');
  assert.equal((await ship('a'.repeat(40))).status, 201);
  for (let i = 0; i < 3; i++) { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); }
  const { runs } = await (await call('/api/runs')).json();
  assert.equal(runs[0].state, 'done', runs[0].error);
  assert.equal(runs[0].merged_sha, 'c'.repeat(40));
});

test('a request whose pipeline is still running waits instead of failing', async t => {
  const { app, db, gitlab, webSignIn, desktop } = await setup(t);
  await webSignIn();
  const call = await desktop();
  gitlab.state.mergeStatus = 'ci_still_running';
  assert.equal((await call('/api/runs', 'POST', { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'dev' })).status, 201);
  await app.due();
  assert.equal(db.prepare('SELECT state FROM runs').get().state, 'waiting_source');
  gitlab.state.mergeStatus = 'mergeable';
  for (let i = 0; i < 3; i++) { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); }
  assert.equal(db.prepare('SELECT state FROM runs').get().state, 'done');
});

test('dev, then production ships the confirmed snapshot', async t => {
  const { app, db, gitlab, webSignIn, desktop } = await setup(t);
  await webSignIn();
  const call = await desktop();
  const { devSHA, prodSHA } = await (await call(`/api/preview?${request}`)).json();
  const ship = { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'prod', devSHA, prodSHA };
  assert.equal((await call('/api/runs', 'POST', ship)).ok, false, 'production needs an explicit confirmation');
  assert.equal((await call('/api/runs', 'POST', { ...ship, confirmProduction: true })).status, 201);
  for (let i = 0; i < 8; i++) { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); }
  const run = db.prepare('SELECT state, error FROM runs').get();
  assert.equal(run.state, 'done', run.error);
  assert.equal(gitlab.state.branches.prd, '9'.repeat(40));
});
