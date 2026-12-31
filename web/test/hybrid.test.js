import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gitlabLine } from '../src/discussion.js';
import test from 'node:test';
import { setup } from './setup.js';

const request = 'provider=gitlab&repo=team%2Fapp&number=12';

const ship = { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'dev' };
const counts = db => ['members', 'identities', 'sessions'].map(table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);

test('anyone signs in with their account alone, and returns to the page they left', async t => {
  const { base, db, startWeb } = await setup(t);
  const done = await startWeb('', '#/review/gitlab/12/team/app');
  assert.equal(done.headers.get('location'), '/#/review/gitlab/12/team/app');
  const cookie = done.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const session = await (await fetch(`${base}/api/bootstrap`, { headers: { Cookie: cookie } })).json();
  assert.deepEqual([session.signedIn, session.identities], [true, [{ provider: 'gitlab', login: 'ada' }]]);
  for (const elsewhere of ['https://evil.example', '//evil.example', '/\\evil.example'])
    assert.equal((await startWeb(cookie, elsewhere)).headers.get('location'), '/');
  assert.deepEqual(counts(db).slice(0, 2), [1, 1], 'signing in again is the same person');
});

test('a desktop code is worth one session, and only to the app that asked', async t => {
  const { db, desktopCode, redeem } = await setup(t);
  const stolen = await desktopCode();
  assert.equal((await redeem(stolen, 'someone-else')).status, 403);
  assert.equal((await redeem(stolen)).status, 403, 'a failed attempt burns the code');
  assert.deepEqual(counts(db), [0, 0, 0], 'nothing is saved for an approval nobody claimed');

  const good = await desktopCode();
  assert.match((await (await redeem(good)).json()).token, /^[\w-]{43}$/);
  assert.equal((await redeem(good)).status, 403);
});

test('cancelling and provider failures go back to where sign-in started', async t => {
  const { gitlab, db, startWeb, desktopSignIn } = await setup(t);
  gitlab.state.deny = true;
  assert.equal((await startWeb('', '#/workspace')).headers.get('location'), '/?auth=cancelled#/workspace');
  assert.match(await (await desktopSignIn()).text(), /better-pr:\/\/auth\?error=cancelled/);
  gitlab.state.deny = false; gitlab.state.down = true;
  t.mock.method(console, 'error', () => {});
  assert.equal((await startWeb()).headers.get('location'), '/?auth=failed');
  assert.match(await (await desktopSignIn()).text(), /better-pr:\/\/auth\?error=failed/);
  assert.deepEqual(counts(db), [0, 0, 0]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM oauth_states').get().n + db.prepare('SELECT COUNT(*) AS n FROM desktop_logins').get().n, 0);
});

test('starting sign-in again in a second tab leaves the first one working', async t => {
  const { base } = await setup(t);
  const start = await fetch(`${base}/auth/start`, { method: 'POST', headers: { Origin: base }, body: JSON.stringify({ provider: 'gitlab' }) });
  const jar = start.headers.getSetCookie()[0].split(';')[0];
  const second = await fetch(`${base}/auth/start`, { method: 'POST', headers: { Origin: base, Cookie: jar }, body: JSON.stringify({ provider: 'gitlab' }) });
  const approved = await fetch((await start.json()).url, { redirect: 'manual' });
  const done = await fetch(approved.headers.get('location'), { redirect: 'manual', headers: { Cookie: second.headers.getSetCookie()[0].split(';')[0] } });
  assert.equal(done.headers.get('location'), '/');
});

test('a callback opened in another browser signs nobody in', async t => {
  const { base, gitlab, db } = await setup(t);
  const start = await fetch(`${base}/auth/start`, { method: 'POST', headers: { Origin: base }, body: JSON.stringify({ provider: 'gitlab' }) });
  const approved = await fetch((await start.json()).url, { redirect: 'manual' });
  const other = await fetch(approved.headers.get('location'), { redirect: 'manual' });
  assert.equal(other.headers.get('location'), '/?auth=expired');
  assert.equal(gitlab.state.tokens, 0);
  assert.deepEqual(counts(db), [0, 0, 0]);
});

test('connecting from the desktop app keeps its session', async t => {
  const { db, as, desktop, desktopCode, redeem } = await setup(t);
  const call = await desktop();
  as('sam');
  assert.deepEqual(await (await redeem(await desktopCode(), undefined, call.token)).json(), { token: null });
  const { identities } = await (await call('/api/bootstrap')).json();
  assert.deepEqual(identities.map(identity => identity.login), ['sam'], 'a second GitLab account replaces the first');
  assert.deepEqual(counts(db), [1, 1, 1]);
});

test('cookies still need the CSRF token; bearer sessions do not', async t => {
  const { base, webSignIn, desktop } = await setup(t);
  const cookie = await webSignIn();
  const post = headers => fetch(`${base}/api/watches`, { method: 'POST', headers, body: JSON.stringify(ship) });
  assert.equal((await post({ Cookie: cookie, Origin: base })).status, 403);
  assert.equal((await post({ Cookie: cookie, Origin: 'https://evil.example' })).status, 403);
  assert.equal((await (await desktop())('/api/watches', 'POST', ship)).status, 201);
});

test('GitLab decides who sees a repository, its runs, and who may stop them', async t => {
  const { gitlab, db, app, desktop } = await setup(t);
  const [ada, sam, zoe] = [await desktop('ada'), await desktop('sam'), await desktop('zoe')];
  const run = await (await ada('/api/runs', 'POST', ship)).json();
  const seen = async call => (await (await call('/api/runs')).json()).runs.map(r => r.canManage);

  assert.deepEqual(await seen(sam), [true], 'a teammate sees the run');
  assert.deepEqual(await seen(zoe), [], 'a stranger does not');
  assert.deepEqual((await (await zoe('/api/bootstrap')).json()).watches, [], 'and cannot follow the repository');
  for (const path of [`/api/runs/${run.id}`, `/api/review?${request}`])
    assert.equal((await zoe(path)).status, 404, path);
  assert.deepEqual(await (await zoe(`/api/file?${request}&path=a.js&ref=${'a'.repeat(40)}`)).json(), { content: null });
  assert.equal((await zoe(`/api/runs/${run.id}/stop`, 'POST')).status, 404);
  assert.equal((await zoe('/api/runs', 'POST', ship)).status, 404);

  gitlab.state.people[1].access = 20; app.forgetAccess();
  assert.deepEqual(await seen(sam), [false]);
  assert.equal((await sam(`/api/runs/${run.id}/stop`, 'POST')).status, 403, 'reading is not enough to stop it');
  gitlab.state.people[1].access = 30; app.forgetAccess();
  assert.equal((await sam(`/api/runs/${run.id}/stop`, 'POST')).status, 202);

  await ada('/api/watches', 'DELETE', ship);
  assert.equal((await (await sam('/api/bootstrap')).json()).watches.length, 1, 'each person keeps their own list');
  assert.equal(db.prepare('SELECT stop_requested FROM runs').get().stop_requested, 1);
});

test('simultaneous calls renew an expired token once', async t => {
  const { gitlab, db, desktop } = await setup(t);
  const call = await desktop();
  db.exec('UPDATE identities SET expires_at=1');
  const replies = await Promise.all(Array.from({ length: 6 }, () => call(`/api/status?${request}`)));
  assert.deepEqual(replies.map(r => r.status), Array(6).fill(200));
  assert.equal(gitlab.state.refreshes, 1);

  // GitLab can also drop a token before its time.
  gitlab.state.sessions.delete(`token-${gitlab.state.tokens}`);
  assert.equal((await call(`/api/status?${request}`)).status, 200);
  assert.equal(gitlab.state.refreshes, 2);
});

test('lost access asks for a reconnect; an outage does not', async t => {
  const { gitlab, db, as, desktop, desktopCode, redeem } = await setup(t);
  const call = await desktop();
  const expired = async () => (await (await call('/api/bootstrap')).json()).reconnect.includes('gitlab');
  db.exec('UPDATE identities SET expires_at=1');
  gitlab.state.down = true;
  assert.equal((await call(`/api/status?${request}`)).status, 502);
  assert.equal(await expired(), false);

  gitlab.state.down = false; gitlab.state.sessions.clear();
  const refused = await call(`/api/status?${request}`);
  assert.deepEqual([refused.status, (await refused.json()).reconnect], [401, 'gitlab']);
  assert.equal(await expired(), true);
  assert.deepEqual((await (await call('/api/requests')).json()).reconnect, ['gitlab']);

  as('ada');
  assert.equal((await redeem(await desktopCode(), undefined, call.token)).status, 200);
  assert.equal(await expired(), false);
  assert.equal((await call(`/api/status?${request}`)).status, 200);
});

test('a GitLab request arrives whole, across pages', async t => {
  const { gitlab, desktop } = await setup(t);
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
  const { app, db, desktop } = await setup(t);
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
  const { app, db, gitlab, desktop } = await setup(t);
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
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop();
  const { devSHA, prodSHA } = await (await call(`/api/preview?${request}&to=prd`)).json();
  const ship = { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'prod', promoteTo: 'prd', devSHA, prodSHA };
  assert.equal((await call('/api/runs', 'POST', ship)).ok, false, 'production needs an explicit confirmation');
  assert.equal((await call('/api/runs', 'POST', { ...ship, confirmProduction: true })).status, 201);
  for (let i = 0; i < 8; i++) { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); }
  const run = db.prepare('SELECT state, error FROM runs').get();
  assert.equal(run.state, 'done', run.error);
  assert.equal(gitlab.state.branches.prd, '9'.repeat(40));
});

test('a request into main merges there, and can carry on to any branch found by search', async t => {
  const { app, db, gitlab, desktop } = await setup(t, { request: { target: 'main' } });
  const call = await desktop();
  const found = await (await call('/api/branches?provider=gitlab&repo=team%2Fapp&search=1.0')).json();
  assert.deepEqual(found.items, ['release/1.0']);
  assert.equal((await call(`/api/preview?${request}&to=main`)).status, 400, 'main cannot carry on to itself');
  assert.equal((await call(`/api/preview?${request}&to=..%2F..`)).status, 400);
  const { devSHA, prodSHA } = await (await call(`/api/preview?${request}&to=release%2F1.0`)).json();
  const ship = { provider: 'gitlab', repo: 'team/app', number: 12, destination: 'prod', devSHA, prodSHA, confirmProduction: true };
  assert.equal((await call('/api/runs', 'POST', ship)).status, 400, 'a second branch has to be chosen');
  assert.equal((await call('/api/runs', 'POST', { ...ship, promoteTo: 'release/1.0' })).status, 201);
  for (let i = 0; i < 8; i++) { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); }
  const run = db.prepare('SELECT state, error FROM runs').get();
  assert.equal(run.state, 'done', run.error);
  assert.equal(gitlab.state.branches.main, 'c'.repeat(40));
  assert.equal(gitlab.state.branches['release/1.0'], '9'.repeat(40));
  assert.equal(gitlab.state.branches.prd, 'e'.repeat(40));
});

test('each person keeps where their new requests go, per repository', async t => {
  const { desktop } = await setup(t);
  const ada = await desktop('ada'), sam = await desktop('sam'), app = { provider: 'gitlab', repo: 'team/app' };
  const kept = async call => (await (await call('/api/repository?provider=gitlab&repo=team%2Fapp')).json()).targets;
  assert.deepEqual(await kept(ada), {});
  for (const [branches, target] of [['dev', 'main'], ['dev', 'prd'], ['feat/', 'dev']])
    assert.equal((await ada('/api/targets', 'POST', { ...app, branches, target })).status, 200);
  assert.deepEqual(await kept(ada), { dev: 'prd', 'feat/': 'dev' });
  assert.deepEqual(await kept(sam), {});
  assert.equal((await ada('/api/targets', 'POST', { ...app, branches: 'dev', target: 'dev' })).status, 400);
  assert.equal((await ada('/api/targets', 'POST', { ...app, repo: 'team/other', branches: 'dev', target: 'prd' })).status, 404);
  await ada('/api/targets', 'DELETE', { ...app, branches: 'dev' });
  assert.deepEqual(await kept(ada), { 'feat/': 'dev' });
});

test('a new request opens from one branch into another, ready to review', async t => {
  const { gitlab, desktop } = await setup(t);
  const call = await desktop(), where = 'provider=gitlab&repo=team%2Fapp';
  const create = extra => call('/api/requests', 'POST', { provider: 'gitlab', repo: 'team/app', from: 'release/1.0', to: 'main', title: 'Cut 1.0', description: 'Notes', draft: true, ...extra });
  assert.equal((await (await call(`/api/repository?${where}`)).json()).defaultBranch, 'dev');
  const { commits } = await (await call(`/api/compare?${where}&from=release%2F1.0&to=main`)).json();
  assert.equal(commits[0].message, 'Earlier change on dev\n\nWhy it changed.');
  assert.equal((await create({ title: '  ' })).status, 400);
  assert.equal((await create({ to: 'release/1.0' })).status, 400);
  assert.equal(gitlab.state.promotion, undefined);
  const made = await create();
  assert.equal(made.status, 201);
  const item = await made.json();
  assert.deepEqual([item.number, item.source, item.target, item.title, item.draft], [13, 'release/1.0', 'main', 'Draft: Cut 1.0', true]);
  assert.equal((await (await call(`/api/review?${where}&number=13`)).json()).description, 'Notes');
  const again = await create();
  assert.equal(again.status, 409);
  assert.match((await again.json()).error, /^Another open merge request already exists/);
});

test('a repository without checks merges on the second look, not after five minutes', async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop();
  gitlab.state.noChecks = true;
  assert.equal((await call('/api/runs', 'POST', ship)).status, 201);
  const step = async () => { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); return { ...db.prepare('SELECT state, error FROM runs').get() }; };
  assert.equal((await step()).state, 'waiting_source', 'checks can be seconds late');
  for (let i = 0; i < 3; i++) await step();
  assert.deepEqual({ ...db.prepare('SELECT state, error FROM runs').get() }, { state: 'done', error: null });
  assert.equal(gitlab.state.merged, true);
});

test('checks that never came stop a merge, but do not turn a finished one into a failure', async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop(), step = async () => { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); return db.prepare('SELECT state FROM runs ORDER BY created_at DESC, rowid DESC').get().state; };
  const late = () => db.exec('UPDATE runs SET no_ci_since=1');
  const pipelines = gitlab.state.pipelines;
  gitlab.state.pipelines = {}; gitlab.state.mergeStatus = 'ci_must_pass';
  assert.equal((await (await call(`/api/status?${request}`)).json()).checks.expected, true);
  await call('/api/runs', 'POST', ship);
  await step(); assert.equal(await step(), 'waiting_source', 'this repository has checks, so wait for them');
  late(); assert.equal(await step(), 'failed');
  assert.equal(gitlab.state.merged, false);

  gitlab.state.pipelines = pipelines; gitlab.state.mergeStatus = 'mergeable'; gitlab.state.requestChecksOnly = true;
  await call('/api/runs', 'POST', ship);
  assert.equal(await step(), 'waiting_target');
  await step(); assert.equal(await step(), 'done');
});

test('pipelines on some other branch do not make a request wait for checks that never run on requests', async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop(), step = async () => { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); return db.prepare('SELECT state FROM runs').get().state; };
  gitlab.state.pushChecksOnly = true; delete gitlab.state.pipelines[gitlab.state.head];
  await call('/api/runs', 'POST', ship);
  assert.equal(await step(), 'waiting_source', 'checks can be seconds late');
  assert.equal(await step(), 'waiting_target');
  assert.equal(gitlab.state.merged, true);
});

test('active team repositories are followed once a day, except ones the person removed', async t => {
  const { db, gitlab, desktop } = await setup(t);
  gitlab.state.teamRepos = true;
  const call = await desktop();
  const watched = async () => (await (await call('/api/bootstrap')).json()).watches.map(w => w.path);
  assert.deepEqual(await watched(), ['team/app', 'team/site'], 'group projects, not personal ones');
  assert.equal((await call('/api/watches', 'DELETE', { provider: 'gitlab', repo: 'team/site' })).status, 200);
  db.exec('UPDATE identities SET teams_synced_at=0');
  assert.deepEqual(await watched(), ['team/app'], 'a removed repository stays removed');
  assert.equal((await call('/api/watches', 'POST', { provider: 'gitlab', repo: 'team/site' })).status, 201);
  assert.equal(db.prepare('SELECT count(*) n FROM unfollows').get().n, 0, 'adding it back forgets the removal');
});

test('a pinned repository comes first, for that person only', async t => {
  const { desktop } = await setup(t);
  const [ada, sam] = [await desktop('ada'), await desktop('sam')];
  const site = { provider: 'gitlab', repo: 'team/site' };
  for (const call of [ada, sam]) await call('/api/watches', 'POST', site);
  const watched = async call => (await (await call('/api/bootstrap')).json()).watches.map(w => `${w.path} ${w.pinned}`);
  assert.equal((await ada('/api/watches/pin', 'POST', { ...site, pinned: true })).status, 200);
  await ada('/api/watches', 'POST', site);
  assert.deepEqual(await watched(ada), ['team/site 1', 'team/app 0'], 'following it again keeps the pin');
  assert.deepEqual(await watched(sam), ['team/app 0', 'team/site 0']);
  await ada('/api/watches/pin', 'POST', { ...site, pinned: false });
  assert.deepEqual(await watched(ada), ['team/app 0', 'team/site 0']);
  assert.equal((await ada('/api/watches/pin', 'POST', { provider: 'gitlab', repo: 'team/other', pinned: true })).status, 404);
});

test('the inbox reads GitLab once per group, and says when GitLab is busy', async t => {
  const { gitlab, desktop } = await setup(t);
  const call = await desktop();
  await call('/api/watches', 'POST', { provider: 'gitlab', repo: 'team/site' });
  gitlab.state.groupReads = 0;
  const inbox = await (await call('/api/requests')).json();
  assert.deepEqual(inbox.items.map(x => `${x.repo}!${x.number}`), ['team/app!12']);
  assert.deepEqual(inbox.errors, []);
  assert.equal(gitlab.state.groupReads, 1, 'two repositories in one group, one call');
  gitlab.state.busy = true;
  assert.deepEqual((await (await call('/api/requests')).json()).errors, ['team/app: GitLab is busy, try again in a minute', 'team/site: GitLab is busy, try again in a minute']);
});

test('someone comments on a line, answers, resolves and approves without leaving better-pr', async t => {
  const { gitlab, desktop, db } = await setup(t);
  gitlab.state.discussions = [{ id: 'd1', individual_note: true, notes: [{ id: 1, body: 'Is this ready?', author: { username: 'ada' }, created_at: '2026-12-16T09:00:00Z', system: false, resolvable: false }] },
    { id: 'd2', notes: [{ id: 2, body: 'assigned to @ada', system: true }] }];
  const call = await desktop('sam'), headSHA = gitlab.state.head, on = { provider: 'gitlab', repo: 'team/app', number: 12 };
  const read = async () => (await call(`/api/discussion?${request}`)).json();
  const change = async (action, input, status = 200) => { const answer = await call('/api/discussion', 'POST', { ...on, action, ...input }); assert.equal(answer.status, status); return answer.json(); };
  const target = { path: 'src/cart.js', side: 'additions', line: 1 };

  assert.deepEqual((await read()).threads.map(x => [x.path, x.line, x.comments[0].body]), [['', undefined, 'Is this ready?']], 'system notes are left out');
  await change('reply', { id: 1, body: 'Almost' });
  await change('comment', { target, headSHA, body: 'Rename this', draft: false });
  assert.deepEqual(gitlab.state.discussions.at(-1).notes[0].position, { position_type: 'text', base_sha: 'b'.repeat(40), start_sha: 'd'.repeat(40), head_sha: headSHA,
    old_path: 'src/cart.js', new_path: 'src/cart.js', old_line: 1, new_line: 1 }, 'an unchanged line is named on both sides');
  const [general, line] = (await read()).threads;
  assert.deepEqual(general.comments.map(x => x.body), ['Is this ready?', 'Almost']);
  assert.deepEqual([line.path, line.line, line.outdated, line.resolved], ['src/cart.js', 1, false, false]);
  await change('edit', { id: line.rootId, body: 'Rename a' });
  await change('resolve', { threadId: line.threadId });
  assert.deepEqual((await read()).threads.map(x => [x.comments[0].body, x.resolved]), [['Is this ready?', undefined], ['Rename a', true]]);

  await change('comment', { target: { ...target, line: 2 }, headSHA, body: 'Why 3?', draft: true });
  let draft = await read();
  assert.ok(draft.pendingReview && draft.threads.at(-1).pending);
  assert.equal(gitlab.state.discussions.length, 3, 'a draft is not published yet');
  await change('delete', { id: draft.threads.at(-1).rootId });
  assert.equal((await read()).pendingReview, undefined);
  await change('comment', { target: { ...target, line: 2 }, headSHA, body: 'Why 3?', draft: true });

  assert.equal((await change('submit', { verdict: 'APPROVE', headSHA: 'f'.repeat(40), body: '', pendingId: 1 }, 409)).error, 'SHA does not match HEAD of source branch');
  assert.equal(gitlab.state.drafts.length, 1, 'a refused approval sends nothing');
  for (let i = 0; i < 2; i++) await change('submit', { verdict: 'APPROVE', headSHA, body: '', pendingId: 1 });
  const done = await read();
  assert.deepEqual(done.summaries.map(x => [x.author.login, x.state]), [['sam', 'approved']], 'approving twice is harmless');
  assert.deepEqual([done.pendingReview, done.threads.at(-1).comments[0].body, done.threads.at(-1).pending], [undefined, 'Why 3?', false]);

  gitlab.state.people.find(p => p.username === 'sam').access = 20; gitlab.state.approvals = [];
  assert.match((await change('submit', { verdict: 'APPROVE', headSHA, body: '' }, 403)).error, /does not let you approve/);
  assert.ok(db.prepare("SELECT refresh_token FROM identities WHERE login='sam'").get().refresh_token, 'a refusal is not a dead sign-in');
  await change('reply', { id: 1, body: '  ' }, 400); await change('constructor', {}, 400);
});

test('GitLab is told both numbers of an unchanged line, also outside the hunks', () => {
  const patch = '@@ -10,3 +10,4 @@\n a\n-b\n+c\n+d\n e\n@@ -30,2 +31,2 @@\n f\n-g\n+h\n';
  assert.deepEqual([[ 'additions', 5 ], ['additions', 11], ['deletions', 11], ['additions', 13], ['deletions', 12], ['additions', 20], ['additions', 32], ['additions', 40]].map(x => gitlabLine(patch, ...x)),
    [{ old_line: 5, new_line: 5 }, { new_line: 11 }, { old_line: 11 }, { old_line: 12, new_line: 13 }, { old_line: 12, new_line: 13 }, { old_line: 19, new_line: 20 }, { new_line: 32 }, { old_line: 39, new_line: 40 }]);
});

// Each of these once showed up in red after, or instead of, a perfectly good merge.
for (const [name, during, ending] of [
  ['its pipeline is skipped', state => { state.pipelineStatus = 'skipped'; }, 'Merged into dev. Its pipeline was skipped.'],
  ['its pipeline ends in a manual step', state => { state.pipelineStatus = 'manual'; }, 'Merged into dev. Its pipeline waits for someone to start a manual step.'],
  ['a newer merge cancels its pipeline', state => { state.pipelineStatus = 'canceled'; }, /^Merged into dev. Its checks were canceled/],
  ['someone else merges into the branch meanwhile', state => { state.branches.dev = '8'.repeat(40); }, 'Merged into dev; checks passed.'],
  ['GitLab is busy for a moment', state => { state.refuse = [429, 503]; }, 'Merged into dev; checks passed.'],
]) test(`a merge is done when ${name}`, async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop(), step = async () => { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); return db.prepare('SELECT state FROM runs').get().state; };
  await call('/api/runs', 'POST', ship);
  for (let i = 0; i < 3 && !gitlab.state.merged; i++) await step();
  during(gitlab.state);
  for (let i = 0; i < 4; i++) await step();
  const { state, message } = db.prepare('SELECT state, message FROM run_events ORDER BY id DESC').get();
  assert.equal(state, 'done'); assert.match(message, ending instanceof RegExp ? ending : new RegExp(`^${ending}$`));
});

test('a merge survives GitLab refusing for a moment, and one done elsewhere counts as done', async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop(), step = async () => { db.exec('UPDATE runs SET next_check_at=0'); await app.due(); return db.prepare('SELECT state FROM runs ORDER BY rowid DESC').get().state; };
  gitlab.state.refuseMerge = [405, 429];
  await call('/api/runs', 'POST', ship);
  for (let i = 0; i < 6; i++) await step();
  assert.deepEqual([await step(), gitlab.state.merged], ['done', true]);

  gitlab.state.merged = false; gitlab.state.mergeStatus = 'checking';
  await call('/api/runs', 'POST', ship);
  assert.equal(await step(), 'waiting_source');
  gitlab.state.merged = true;
  for (let i = 0; i < 3; i++) await step();
  assert.equal(await step(), 'done');
});

test('a pushed branch is offered until it has a request', async t => {
  const { desktop } = await setup(t);
  const call = await desktop(), pushed = async () => (await (await call('/api/pushed')).json()).items.map(x => x.branch);
  assert.deepEqual(await pushed(), ['feat/coupons'], 'not shared branches, deleted ones, or other people\'s');
  assert.equal((await call('/api/requests', 'POST', { provider: 'gitlab', repo: 'team/app', from: 'feat/coupons', to: 'dev', title: 'Coupons' })).status, 201);
  assert.deepEqual(await pushed(), []);
});

test('a run says which check it is waiting for', async t => {
  const { app, db, gitlab, desktop } = await setup(t);
  const call = await desktop();
  gitlab.state.pipelines[gitlab.state.head] = Date.now() + 60_000;
  await call('/api/runs', 'POST', ship);
  db.exec('UPDATE runs SET next_check_at=0'); await app.due();
  const [run] = (await (await call('/api/runs')).json()).runs;
  assert.equal(run.state, 'waiting_source');
  assert.deepEqual(run.checks.map(x => [x.name, x.state]), [['lint', 'pending'], ['build', 'pending'], ['unit tests', 'pending'], ['e2e', 'pending']]);
});

test('a failed pipeline is run again the way it ran before, or the only way the project allows', async t => {
  const { gitlab: { state }, desktop } = await setup(t, { pipelineMs: 60_000 });
  const call = await desktop(), checks = async () => (await (await call(`/api/status?${request}`)).json()).checks.state;
  const run = () => call('/api/pipelines', 'POST', { provider: 'gitlab', repo: 'team/app', number: 12 });
  state.pipelineStatus = 'failed';
  assert.equal(await checks(), 'failed');
  assert.equal((await run()).status, 201);
  assert.equal(await checks(), 'pending');
  state.pipelineSource = 'merge_request_event'; await run();
  assert.deepEqual(state.started.splice(0), ['fix/cart', 'request']);

  state.pushChecksOnly = true; await run();
  Object.assign(state, { pushChecksOnly: false, requestChecksOnly: true }); await run();
  assert.deepEqual(state.started.splice(0), ['fix/cart', 'request']);

  Object.assign(state, { fork: true, requestChecksOnly: false, pushChecksOnly: true });
  assert.equal((await run()).status, 400);
  assert.deepEqual(state.started, [], 'a fork never starts a branch here that shares its name');
});

test('a pipeline runs by hand on any branch, and shows up in the list', async t => {
  const { gitlab: { state }, desktop } = await setup(t, { pipelineMs: 60_000 });
  const call = await desktop(), run = branch => call('/api/pipelines', 'POST', { provider: 'gitlab', repo: 'team/app', branch });
  assert.equal((await run('release/1.0')).status, 201);
  await call('/api/pipelines', 'POST', { provider: 'gitlab', repo: 'team/app', number: 12 });
  const { items } = await (await call('/api/pipelines?provider=gitlab&repo=team%2Fapp')).json();
  assert.deepEqual(items.slice(0, 3).map(x => [x.branch, x.request, x.state]), [['fix/cart', undefined, 'pending'], ['release/1.0', undefined, 'pending'], ['tmp/experiment', undefined, 'passed']]);
  state.byHand.unshift({ id: 950, ref: 'refs/merge-requests/12/head', at: 0 });
  assert.equal((await (await call('/api/pipelines?provider=gitlab&repo=team%2Fapp')).json()).items[0].request, 12);
  const gone = await run('fix/gone');
  assert.deepEqual([gone.status, (await gone.json()).error], [400, 'Reference not found']);
  assert.equal((await run('')).status, 400);
  state.people[0].access = 20;
  assert.equal((await run('dev')).status, 403);
  assert.deepEqual(state.started, ['release/1.0', 'fix/cart']);
});

test('a pipeline that cannot start says why', async t => {
  const { gitlab: { state }, desktop } = await setup(t);
  const call = await desktop(), run = async (provider = 'gitlab') => {
    const res = await call('/api/pipelines', 'POST', { provider, repo: 'team/app', number: 12 });
    return [res.status, (await res.json()).error];
  };
  state.noChecks = true;
  assert.deepEqual(await run(), [400, 'The rules configuration prevented any jobs from being added to the pipeline.']);
  state.people[0].access = 20;
  assert.deepEqual(await run(), [403, 'Your GitLab account may not run pipelines in this repository.']);
  state.closed = true;
  assert.deepEqual(await run(), [409, 'The request is no longer open']);
  assert.equal((await run('github'))[0], 400);
});

test('a draft is marked ready, and can merge', async t => {
  const { gitlab: { state }, desktop } = await setup(t);
  const call = await desktop(), draft = async () => !!(await (await call(`/api/status?${request}`)).json()).draft;
  for (const title of ['Draft: Fix cart totals', '[draft] Draft: Fix cart totals', '(Draft)Fix cart totals']) {
    state.title = title;
    assert.equal(await draft(), true);
    assert.equal((await call('/api/runs', 'POST', ship)).status, 409);
    assert.equal((await call('/api/requests', 'PATCH', { provider: 'gitlab', repo: 'team/app', number: 12, ready: true })).status, 200);
    assert.deepEqual([await draft(), state.title], [false, 'Fix cart totals']);
  }
  assert.equal((await call('/api/runs', 'POST', ship)).status, 201);
});

test('a request closes and reopens, but not while it is being merged', async t => {
  const { desktop } = await setup(t);
  const call = await desktop(), set = open => call('/api/requests', 'PATCH', { provider: 'gitlab', repo: 'team/app', number: 12, open });
  assert.equal((await (await set(false)).json()).state, 'closed');
  assert.equal((await call('/api/runs', 'POST', ship)).status, 409);
  assert.equal((await (await set(true)).json()).state, 'opened');
  assert.equal((await call('/api/runs', 'POST', ship)).status, 201);
  assert.equal((await set(false)).status, 409);
});

test('signed-out visitors get the landing page in the HTML; signed-in people get the app shell', async t => {
  const { base, webSignIn } = await setup(t);
  assert.equal(await (await fetch(`${base}/`)).text(), 'index.landing.html');
  assert.equal(await (await fetch(`${base}/`, { headers: { Cookie: await webSignIn() } })).text(), 'index.html');
  for (const { src } of [...JSON.parse(readFileSync(new URL('../../client/app/public/manifest.webmanifest', import.meta.url))).icons, { src: '/manifest.webmanifest' }, { src: '/apple-touch-icon.png' }, { src: '/og.png' }])
    assert.equal(await (await fetch(base + src)).text(), src.slice(1));
  const dead = await fetch(`${base}/api/bootstrap`, { headers: { Cookie: 'better_pr_session=gone' } });
  assert.match(dead.headers.get('set-cookie'), /better_pr_session=;.*Max-Age=0/i);
});
