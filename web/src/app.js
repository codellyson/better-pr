import { createHash } from 'node:crypto';
import { createSession, sessionFor, createRun, transition } from './store.js';
import { bearer, cookie, digest, randomToken, readCookie, requireSameOrigin, safeEqual, tokenCipher } from './security.js';
import { saveAccount } from './accounts.js';
import { accessTo, activeTeamRepositories, api, branchSHA, checks, compareBranches, createRequest, defaultBranch, exchangeCode, getFile, getRequest, getReview, gitlabPushes, listPipelines, listRepositories, markReady, oauthURL, openRequests, PROVIDER_NAME, providerUser, pushedBranches, runOnBranch, runOnRequest, searchBranches, setRequestOpen, usesChecks } from './providers.js';
import { changeDiscussion, getDiscussion } from './discussion.js';
import { heldByChecks, makeEngine } from './engine.js';
import { makeWatcher } from './notices.js';
import { validSubscription, vapidKeys } from './webpush.js';
import { deliveryId, verifyWebhook } from './webhooks.js';

export function createApp({ db, env, staticFile, defer = task => queueMicrotask(task) }) {
  const config = {
    baseURL: env.BASE_URL || 'http://localhost:3333',
    github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, webhookSecret: env.GITHUB_WEBHOOK_SECRET },
    gitlab: { url: env.GITLAB_URL, clientId: env.GITLAB_CLIENT_ID, clientSecret: env.GITLAB_CLIENT_SECRET, webhookSecret: env.GITLAB_WEBHOOK_SECRET },
  };
  if (!['http:', 'https:'].includes(new URL(config.baseURL).protocol)) throw new Error('Invalid BASE_URL');
  if (new URL(config.baseURL).protocol !== 'https:' && new URL(config.baseURL).hostname !== 'localhost') throw new Error('Hosted BASE_URL must use HTTPS');
  const cipher = tokenCipher(env.TOKEN_ENCRYPTION_KEY);
  const ctx = { db, cipher, config, access: new Map() };
  const watcher = makeWatcher(ctx);
  const engine = makeEngine(ctx, watcher.ended);
  const secure = new URL(config.baseURL).protocol === 'https:';

function send(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
}
function page(res, status, title, text, link) {
  const safe = value => String(value).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
${link ? `<meta http-equiv="refresh" content="0;url=${safe(link.href)}">` : ''}<title>${safe(title)} · better-pr</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui;max-width:26rem;margin:20vh auto;padding:0 1.5rem}h1{font-size:1.25rem}</style>
<h1>${safe(title)}</h1><p>${safe(text)}</p>${link ? `<p><a href="${safe(link.href)}">${safe(link.label)}</a></p>` : ''}</html>`);
}
function redirect(res, to, headers = {}) { res.writeHead(302, { Location: to, ...headers }); res.end(); }
function problem(message, status = 400) { return Object.assign(new Error(message), { status }); }
async function bodyOf(req, limit = 1_000_000) {
  const parts = []; let size = 0;
  for await (const part of req) { size += part.length; if (size > limit) throw problem('Request is too large', 413); parts.push(part); }
  return Buffer.concat(parts);
}
function member(req) {
  const result = sessionFor(db, bearer(req) || readCookie(req, 'better_pr_session'));
  if (!result) throw Object.assign(problem('Sign in to continue', 401), { signedOut: true });
  return result;
}
const sessionHash = req => digest(bearer(req) || readCookie(req, 'better_pr_session') || '');
function mutation(req, user) {
  // member() already resolved the session from this header, so there is no ambient cookie to forge.
  if (bearer(req)) return;
  requireSameOrigin(req, config.baseURL);
  if (!safeEqual(digest(req.headers['x-csrf-token'] || ''), user.csrf_hash)) throw problem('Invalid session token', 403);
}
// Who may see a repository is the provider's decision, made on every call with the person's own account.
// This only keeps a malformed path from reaching it.
function requireRepo(provider, repo) {
  const parts = String(repo || '').split('/');
  if (!['github','gitlab'].includes(provider) || parts.length < 2 || (provider === 'github' && parts.length > 2)
    || parts.some(part => !/^[\w.-]+$/.test(part) || /^\.+$/.test(part))) throw problem('Repository not found', 404);
}
function branchName(name, other) {
  if (typeof name !== 'string' || !name || name.startsWith('.') || name.includes('..')) throw problem('Choose a branch');
  if (name === other) throw problem(`Choose a branch other than ${other}`);
  return name;
}
function configured(provider) {
  if (!['github','gitlab'].includes(provider) || !config[provider].clientId || !config[provider].clientSecret)
    throw problem('This provider is not configured', 400);
  return provider;
}
// Once a day per account, follows the team repositories that are active, except ones this person removed.
async function followTeams(user) {
  const due = db.prepare('SELECT provider FROM identities WHERE member_id=? AND (teams_synced_at IS NULL OR teams_synced_at<?)').all(user.id, Date.now() - 86_400_000);
  await Promise.all(due.map(async ({ provider }) => {
    try {
      for (const path of await activeTeamRepositories(ctx, user.id, provider))
        db.prepare('INSERT OR IGNORE INTO follows(member_id,provider,path) SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM unfollows WHERE member_id=? AND provider=? AND path=?)')
          .run(user.id, provider, path, user.id, provider, path);
      db.prepare('UPDATE identities SET teams_synced_at=? WHERE member_id=? AND provider=?').run(Date.now(), user.id, provider);
    } catch (error) { console.error(error); }
  }));
}
function followsOf(user) { return db.prepare('SELECT provider,path,pinned FROM follows WHERE member_id=? ORDER BY pinned DESC, path').all(user.id); }
// Providers this person has to connect again, or for the first time, before their repositories work.
function lostAccounts(user) {
  const accounts = db.prepare('SELECT provider,expires_at,refresh_token FROM identities WHERE member_id=?').all(user.id);
  const working = accounts.filter(a => a.refresh_token || a.expires_at == null || a.expires_at > Date.now()).map(a => a.provider);
  return [...new Set([...accounts, ...followsOf(user)].map(row => row.provider))].filter(provider => !working.includes(provider));
}
async function visibleRun(user, id) {
  const run = db.prepare('SELECT * FROM runs WHERE id=?').get(id);
  const level = run && (run.started_by === user.id ? 'merge' : await accessTo(ctx, user.id, run.provider, run.repo));
  if (!level) throw problem('Run not found', 404);
  return { run, canManage: level === 'merge' };
}
async function managedRun(user, id) {
  const { run, canManage } = await visibleRun(user, id);
  if (!canManage) throw problem('Only someone who can merge to this repository can do this', 403);
  return run;
}
function runView(run, canManage = true) {
  const events = db.prepare('SELECT at,state,message FROM run_events WHERE run_id=? ORDER BY id').all(run.id);
  const starter = db.prepare('SELECT name FROM members WHERE id=?').get(run.started_by);
  return { ...run, checks: JSON.parse(run.checks || '[]'), canManage, events, startedByName: starter?.name || 'Former member' };
}

async function route(req, res) {
  const url = new URL(req.url, config.baseURL);
  const path = url.pathname;
  // Signed-out visitors get the landing page already in the HTML, for crawlers and link previews.
  if (req.method === 'GET' && (path === '/' || path === '/app')) return staticFile(res, readCookie(req, 'better_pr_session') ? 'index.html' : 'index.landing.html');
  if (req.method === 'GET' && ['/og.png', '/icon.png', '/icon-192.png', '/icon-512.png', '/icon-maskable.png', '/apple-touch-icon.png', '/manifest.webmanifest', '/sw.js', '/robots.txt', '/sitemap.xml'].includes(path)) return staticFile(res, path.slice(1));
  if (req.method === 'GET' && (path.startsWith('/assets/') || path === '/favicon.svg')) return staticFile(res, path.slice(1));
  if (path === '/health' && req.method === 'GET') return send(res, 200, { ok: true });

  const webhook = path.match(/^\/webhooks\/(github|gitlab)$/);
  if (webhook && req.method === 'POST') {
    const provider = webhook[1], raw = await bodyOf(req);
    if (!verifyWebhook(provider, req.headers, raw, config[provider].webhookSecret)) throw problem('Invalid webhook signature', 401);
    const id = deliveryId(provider, req.headers);
    const result = db.prepare('INSERT OR IGNORE INTO webhook_deliveries VALUES(?,?,?)').run(provider, id, Date.now());
    if (result.changes) {
      let payload; try { payload = JSON.parse(raw); } catch { throw problem('Invalid webhook payload'); }
      const repo = provider === 'github' ? payload.repository?.full_name : payload.project?.path_with_namespace;
      if (repo) db.prepare("UPDATE runs SET next_check_at=? WHERE provider=? AND repo=? AND state NOT IN ('done','failed','stopped','needs_confirmation')")
        .run(Date.now(), provider, repo);
      if (repo) watcher.changed(provider, repo);
      defer(() => due().catch(console.error));
    }
    return send(res, 202, { accepted: true });
  }

  const begin = (provider, memberId, returnTo) => {
    for (const table of ['oauth_states', 'desktop_logins']) db.prepare(`DELETE FROM ${table} WHERE expires_at<?`).run(Date.now());
    // One per browser, not per attempt: a second tab must not cut off the sign-in in the first.
    const nonce = readCookie(req, 'better_pr_oauth') || randomToken(), state = randomToken(), verifier = randomToken(), expires = Date.now() + 600_000;
    db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?,?,?,?)').run(digest(state), digest(nonce), provider, memberId, returnTo, verifier, expires);
    return { state, expires, url: oauthURL(provider, config, state, verifier),
      headers: { 'Set-Cookie': cookie('better_pr_oauth', nonce, { maxAge: 600, secure }) } };
  };
  if (path === '/auth/start' && req.method === 'POST') {
    requireSameOrigin(req, config.baseURL);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const returnTo = /^#\/[\x21-\x7e]{0,500}$/.test(input.returnTo) ? input.returnTo : '';
    // Signed in already: this connects the account to the same person.
    const { url, headers } = begin(configured(input.provider), sessionFor(db, readCookie(req, 'better_pr_session'))?.id || null, returnTo);
    return send(res, 200, { url }, headers);
  }

  // The desktop app opens this in the browser. It holds the verifier behind `challenge`, so only it can redeem the code.
  if (path === '/auth/desktop' && req.method === 'GET') {
    const provider = configured(url.searchParams.get('provider')), challenge = url.searchParams.get('challenge') || '';
    if (!/^[\w-]{43}$/.test(challenge)) throw problem('Start sign-in from the better-pr app');
    const started = begin(provider, null, '');
    db.prepare('INSERT INTO desktop_logins(state_hash,challenge,provider,expires_at) VALUES(?,?,?,?)').run(digest(started.state), challenge, provider, started.expires);
    return redirect(res, started.url, started.headers);
  }
  // Nothing is saved until the app that asked comes back here: a link opened in someone else's browser connects nothing.
  if (path === '/auth/desktop/token' && req.method === 'POST') {
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const row = db.prepare('SELECT * FROM desktop_logins WHERE code_hash=? AND expires_at>?').get(digest(String(input.code || '')), Date.now());
    if (row) db.prepare('DELETE FROM desktop_logins WHERE state_hash=?').run(row.state_hash);
    const challenge = createHash('sha256').update(String(input.verifier || '')).digest('base64url');
    if (!row || !safeEqual(row.challenge, challenge)) throw problem('Sign-in expired. Try again.', 403);
    const user = sessionFor(db, bearer(req));
    const memberId = saveAccount(ctx, row.provider, JSON.parse(cipher.decrypt(row.account)), user?.id);
    ctx.access.clear();
    return send(res, 200, { token: user ? null : createSession(db, memberId).token });
  }

  const callback = path.match(/^\/auth\/(github|gitlab)\/callback$/);
  if (callback && req.method === 'GET') {
    const provider = callback[1], name = PROVIDER_NAME[provider], code = url.searchParams.get('code');
    const row = db.prepare('SELECT * FROM oauth_states WHERE state_hash=? AND provider=?').get(digest(url.searchParams.get('state') || ''), provider);
    const spent = cookie('better_pr_oauth', '', { maxAge: 0, secure });
    // Another browser's link, or one too old to know where it came from.
    if (!row || !safeEqual(row.nonce_hash, digest(readCookie(req, 'better_pr_oauth') || ''))) return redirect(res, '/?auth=expired');
    db.prepare('DELETE FROM oauth_states WHERE state_hash=?').run(row.state_hash);
    const desktop = db.prepare('SELECT 1 FROM desktop_logins WHERE state_hash=?').get(row.state_hash);
    const stop = (reason, title, text) => {
      if (!desktop) return redirect(res, `/?auth=${reason}${row.return_to}`, { 'Set-Cookie': spent });
      db.prepare('DELETE FROM desktop_logins WHERE state_hash=?').run(row.state_hash);
      return page(res, 200, title, text, { href: `better-pr://auth?error=${reason}`, label: 'Open better-pr' });
    };
    if (url.searchParams.get('error') === 'access_denied') return stop('cancelled', 'Cancelled', `better-pr was not given access to ${name}. You can close this tab.`);
    if (row.expires_at < Date.now()) return stop('expired', 'That took too long', 'Go back to better-pr and try again.');
    let account, memberId;
    try {
      if (!code) throw new Error(`${name} sent no code: ${url.searchParams.get('error')}`);
      const tokens = await exchangeCode(provider, config, code, row.verifier);
      account = { tokens, person: await providerUser(provider, tokens.access_token, config) };
      if (!desktop) memberId = saveAccount(ctx, provider, account, row.member_id);
    } catch (error) {
      if (error.status === 409) return stop('busy');
      console.error('Sign-in failed:', error);
      return stop('failed', 'Could not sign in', `${name} did not complete the sign-in. Go back to better-pr and try again.`);
    }
    if (desktop) {
      const handoff = randomToken();
      db.prepare('UPDATE desktop_logins SET code_hash=?,account=?,expires_at=? WHERE state_hash=?')
        .run(digest(handoff), cipher.encrypt(JSON.stringify(account)), Date.now() + 120_000, row.state_hash);
      return page(res, 200, `${name} approved`, 'You can close this tab and go back to better-pr.', { href: `better-pr://auth?code=${handoff}`, label: 'Open better-pr' });
    }
    ctx.access.clear();
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(readCookie(req, 'better_pr_session') || ''));
    const session = createSession(db, memberId);
    return redirect(res, `/${row.return_to}`, { 'Set-Cookie': [cookie('better_pr_session', session.token, { secure }),
      cookie('better_pr_csrf', session.csrf, { secure }), spent] });
  }

  if (!path.startsWith('/api/')) throw problem('Not found', 404);
  if (path === '/api/bootstrap' && req.method === 'GET') {
    const user = sessionFor(db, bearer(req) || readCookie(req, 'better_pr_session'));
    const providers = ['github','gitlab'].filter(p => config[p].clientId && config[p].clientSecret);
    // A dead session cookie would keep the landing page out of the HTML on every visit.
    if (!user) return send(res, 200, { signedIn: false, providers }, readCookie(req, 'better_pr_session') ? { 'Set-Cookie': cookie('better_pr_session', '', { maxAge: 0, secure }) } : {});
    const identities = db.prepare('SELECT provider,login FROM identities WHERE member_id=?').all(user.id);
    // Each visit starts the two weeks again: notifications last as long as the session does.
    db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now() + 14 * 86_400_000, sessionHash(req));
    const renewed = bearer(req) ? {} : { 'Set-Cookie': ['better_pr_session', 'better_pr_csrf'].filter(name => readCookie(req, name)).map(name => cookie(name, readCookie(req, name), { secure })) };
    await followTeams(user);
    return send(res, 200, { signedIn: true, csrf: await csrfFor(req), member: { id: user.id, name: user.name }, providers, identities,
      watches: followsOf(user), reconnect: lostAccounts(user) }, renewed);
  }
  const user = member(req);
  if (path === '/api/repositories' && req.method === 'GET') {
    const provider = url.searchParams.get('provider');
    const page = Number(url.searchParams.get('page') || 1);
    if (!['github', 'gitlab'].includes(provider) || !Number.isSafeInteger(page) || page < 1 || page > 100)
      throw problem('Invalid repository page');
    return send(res, 200, await listRepositories(ctx, user.id, provider, page));
  }
  if (path === '/api/signout' && req.method === 'POST') {
    mutation(req, user);
    db.prepare('DELETE FROM push_subscriptions WHERE session_hash=?').run(sessionHash(req));
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sessionHash(req));
    return send(res, 200, { ok: true }, { 'Set-Cookie': [cookie('better_pr_session', '', { maxAge: 0, secure }), cookie('better_pr_csrf', '', { maxAge: 0, secure })] });
  }
  if (path === '/api/notices' && req.method === 'GET') {
    watcher.seen(user.id);
    defer(() => due().catch(console.error));
    return send(res, 200, { items: db.prepare('SELECT id,at,found_at AS foundAt,title,body,path,read FROM notices WHERE member_id=? ORDER BY at DESC LIMIT 50').all(user.id) });
  }
  if (path === '/api/notices/read' && req.method === 'POST') {
    mutation(req, user);
    const { id } = JSON.parse((await bodyOf(req)).toString('utf8'));
    if (id) db.prepare('UPDATE notices SET read=1 WHERE member_id=? AND id=?').run(user.id, String(id));
    else db.prepare('UPDATE notices SET read=1 WHERE member_id=?').run(user.id);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/push' && req.method === 'GET') return send(res, 200, { key: (await vapidKeys(ctx)).publicKey });
  if (path === '/api/push' && ['POST', 'DELETE'].includes(req.method)) {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM push_subscriptions WHERE endpoint=? AND member_id=?').run(String(input.endpoint), user.id);
      return send(res, 200, { ok: true });
    }
    if (!validSubscription(input)) throw problem('This browser gave no usable push address');
    // Only that browser knows its address, so whoever is signed in there now is who it belongs to.
    const known = db.prepare('SELECT member_id FROM push_subscriptions WHERE endpoint=?').get(input.endpoint)?.member_id === user.id;
    db.prepare('INSERT OR REPLACE INTO push_subscriptions(endpoint,member_id,session_hash,p256dh,auth) VALUES(?,?,?,?,?)').run(input.endpoint, user.id, sessionHash(req), input.p256dh, input.auth);
    watcher.seen(user.id);
    if (!known) defer(() => watcher.push(user.id, [{ id: 'hello', title: 'Notifications are on', body: 'You will hear about new requests, comments, approvals and merges.', path: '/' }], input.endpoint).catch(console.error));
    return send(res, 200, { ok: true });
  }
  if (path === '/api/watches' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const provider = input.provider, repo = String(input.repo || '').trim();
    requireRepo(provider, repo);
    await api(db, cipher, config, user.id, provider, provider === 'github' ? `/repos/${repo}` : `/projects/${encodeURIComponent(repo)}`);
    db.prepare('INSERT OR IGNORE INTO follows(member_id,provider,path) VALUES(?,?,?)').run(user.id, provider, repo);
    db.prepare('DELETE FROM unfollows WHERE member_id=? AND provider=? AND path=?').run(user.id, provider, repo);
    return send(res, 201, { provider, repo });
  }
  if (path === '/api/watches' && req.method === 'DELETE') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    db.prepare('DELETE FROM follows WHERE member_id=? AND provider=? AND path=?').run(user.id, input.provider, input.repo);
    db.prepare('INSERT OR IGNORE INTO unfollows VALUES(?,?,?)').run(user.id, input.provider, input.repo);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/watches/pin' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { changes } = db.prepare('UPDATE follows SET pinned=? WHERE member_id=? AND provider=? AND path=?').run(input.pinned ? 1 : 0, user.id, String(input.provider), String(input.repo));
    if (!changes) throw problem('You no longer follow that repository', 404);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/requests' && req.method === 'GET') {
    const watches = followsOf(user);
    const identities = new Set(db.prepare('SELECT provider FROM identities WHERE member_id=?').all(user.id).map(x => x.provider));
    const results = await Promise.all([...identities].map(provider =>
      openRequests(ctx, user.id, provider, watches.filter(w => w.provider === provider).map(w => w.path))));
    const errors = results.flatMap(x => x.errors).filter(x => !x.error.reconnect).map(x => `${x.repo}: ${x.error.status === 429 ? `${PROVIDER_NAME[x.provider]} is busy, try again in a minute` : x.error.message}`);
    return send(res, 200, { items: results.flatMap(x => x.items), errors, reconnect: lostAccounts(user), verifiedAt: Date.now() });
  }
  if (path === '/api/pushed' && req.method === 'GET') {
    const logins = new Map(db.prepare('SELECT provider,login FROM identities WHERE member_id=?').all(user.id).map(x => [x.provider, x.login]));
    // A suggestion, not a listing: a repository that fails here already says so in /api/requests.
    const gitlab = logins.has('gitlab') && followsOf(user).some(w => w.provider === 'gitlab') ? await gitlabPushes(ctx, user.id).catch(() => new Map()) : new Map();
    const found = await Promise.all(followsOf(user).filter(w => logins.has(w.provider) && (w.provider !== 'gitlab' || gitlab.has(w.path)))
      .map(w => pushedBranches(ctx, user.id, w.provider, w.path, logins.get(w.provider), gitlab.get(w.path)).catch(() => [])));
    return send(res, 200, { items: found.flat().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) });
  }
  if (path === '/api/requests' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, title = String(input.title || '').trim();
    requireRepo(provider, repo);
    const from = branchName(input.from), to = branchName(input.to, from);
    if (!title) throw problem('Give it a title');
    const item = await createRequest(ctx, user.id, provider, repo, { from, to, title, description: String(input.description || ''), draft: input.draft === true });
    return send(res, 201, item);
  }
  if (path === '/api/requests' && req.method === 'PATCH') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, number = Number(input.number);
    requireRepo(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0 || (input.ready !== true && typeof input.open !== 'boolean')) throw problem('Invalid request');
    if (input.ready) {
      await markReady(ctx, user.id, provider, repo, number);
      return send(res, 200, { ok: true });
    }
    if (!input.open && db.prepare("SELECT 1 FROM runs WHERE provider=? AND repo=? AND number=? AND state NOT IN ('done','failed','stopped','needs_confirmation')").get(provider, repo, number))
      throw problem('This request is being merged. Stop the merge first.', 409);
    const changed = await setRequestOpen(ctx, user.id, provider, repo, number, input.open);
    if (!input.open) watcher.forget(user.id, { provider, repo, number });
    return send(res, 200, changed);
  }
  if ((path === '/api/review' || path === '/api/status') && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo'), number = Number(url.searchParams.get('number'));
    requireRepo(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0) throw problem('Invalid request number');
    const item = await getRequest(ctx, user.id, provider, repo, number);
    if (path === '/api/review') return send(res, 200, await getReview(ctx, user.id, item));
    const check = await checks(ctx, user.id, provider, repo, item.headSHA);
    if (check.state === 'missing' && heldByChecks(item, check)) check.expected = await usesChecks(ctx, user.id, provider, repo, item.target, 'request');
    return send(res, 200, { ...item, checks: check, heldByChecks: heldByChecks(item, check), verifiedAt: Date.now() });
  }
  if (path === '/api/pipelines' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, number = Number(input.number);
    requireRepo(provider, repo);
    if (provider !== 'gitlab') throw problem('Only GitLab pipelines can be started here');
    if (input.branch !== undefined) await runOnBranch(ctx, user.id, repo, branchName(input.branch));
    else if (!Number.isSafeInteger(number) || number <= 0) throw problem('Invalid request number');
    else await runOnRequest(ctx, user.id, repo, number);
    return send(res, 201, { ok: true });
  }
  if (path === '/api/pipelines' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    requireRepo(provider, repo);
    if (provider !== 'gitlab') throw problem('Only GitLab pipelines are listed here');
    return send(res, 200, { items: await listPipelines(ctx, user.id, repo) });
  }
  if (path === '/api/discussion' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo'), number = Number(url.searchParams.get('number'));
    requireRepo(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0) throw problem('Invalid request number');
    return send(res, 200, await getDiscussion(ctx, user.id, provider, repo, number));
  }
  if (path === '/api/discussion' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo, number, action } = input, body = String(input.body ?? '').trim(), id = value => Number.isSafeInteger(value) && value !== 0;
    requireRepo(provider, repo);
    if (!id(number) || number < 0) throw problem('Invalid request number');
    const valid = {
      comment: () => typeof input.target?.path === 'string' && ['additions', 'deletions'].includes(input.target.side) && id(input.target.line) && /^[0-9a-f]{40,64}$/.test(input.headSHA),
      reply: () => id(input.id), edit: () => id(input.id), delete: () => id(input.id), resolve: () => typeof input.threadId === 'string',
      submit: () => ['APPROVE', 'REQUEST_CHANGES', 'COMMENT'].includes(input.verdict) && /^[0-9a-f]{40,64}$/.test(input.headSHA) && (!input.pendingId || id(input.pendingId)),
      discard: () => id(input.pendingId),
    };
    if (!Object.hasOwn(valid, action) || !valid[action]()) throw problem('Invalid review');
    if (['comment', 'reply', 'edit'].includes(action) && !body) throw problem('Write a comment first');
    await changeDiscussion(ctx, user.id, provider, repo, number, { ...input, body });
    return send(res, 200, { ok: true });
  }
  if (path === '/api/file' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    const file = url.searchParams.get('path') || '', ref = url.searchParams.get('ref') || '';
    requireRepo(provider, repo);
    if (!file || file.split('/').some(part => part === '..' || part === '.') || !/^[0-9a-f]{40,64}$/.test(ref)) throw problem('Invalid file');
    return send(res, 200, { content: await getFile(ctx, user.id, provider, repo, file, ref) });
  }
  if (path === '/api/repository' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    requireRepo(provider, repo);
    const [branch, access] = await Promise.all([defaultBranch(ctx, user.id, provider, repo), accessTo(ctx, user.id, provider, repo)]);
    const targets = db.prepare('SELECT branches,target FROM targets WHERE member_id=? AND provider=? AND path=?').all(user.id, provider, repo);
    return send(res, 200, { defaultBranch: branch, canMerge: access === 'merge', targets: Object.fromEntries(targets.map(x => [x.branches, x.target])) });
  }
  if (path === '/api/targets' && ['POST', 'DELETE'].includes(req.method)) {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, branches = branchName(input.branches);
    requireRepo(provider, repo);
    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM targets WHERE member_id=? AND provider=? AND path=? AND branches=?').run(user.id, provider, repo, branches);
      return send(res, 200, { ok: true });
    }
    const target = branchName(input.target, branches);
    if (!followsOf(user).some(w => w.provider === provider && w.path === repo)) throw problem('You no longer follow that repository', 404);
    db.prepare('INSERT OR REPLACE INTO targets(member_id,provider,path,branches,target) VALUES(?,?,?,?,?)').run(user.id, provider, repo, branches, target);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/compare' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    requireRepo(provider, repo);
    const from = branchName(url.searchParams.get('from')), to = branchName(url.searchParams.get('to'), from);
    return send(res, 200, await compareBranches(ctx, user.id, provider, repo, to, from));
  }
  if (path === '/api/branches' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    requireRepo(provider, repo);
    return send(res, 200, { items: await searchBranches(ctx, user.id, provider, repo, (url.searchParams.get('search') || '').slice(0, 200)) });
  }
  if (path === '/api/preview' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo'), number = Number(url.searchParams.get('number'));
    requireRepo(provider, repo);
    const item = await getRequest(ctx, user.id, provider, repo, number);
    const to = branchName(url.searchParams.get('to'), item.target);
    const [devSHA, prodSHA] = await Promise.all([item.target, to].map(b => branchSHA(ctx, user.id, provider, repo, b)));
    const comparison = await compareBranches(ctx, user.id, provider, repo, to, item.target);
    return send(res, 200, { devSHA, prodSHA, ridingCommits: comparison.commits, aheadBy: comparison.aheadBy, verifiedAt: Date.now() });
  }
  const runPreview = path.match(/^\/api\/runs\/([a-f\d-]+)\/preview$/);
  if (runPreview && req.method === 'GET') {
    const run = await managedRun(user, runPreview[1]);
    if (run.destination !== 'prod' || !run.merged_sha) throw problem('This run has no second branch to preview', 404);
    const [devSHA, prodSHA] = await Promise.all([run.target, run.promote_to].map(b => branchSHA(ctx, user.id, run.provider, run.repo, b)));
    const comparison = await compareBranches(ctx, user.id, run.provider, run.repo, run.promote_to, run.target);
    return send(res, 200, { devSHA, prodSHA, ridingCommits: comparison.commits, aheadBy: comparison.aheadBy, verifiedAt: Date.now() });
  }
  if (path === '/api/runs' && req.method === 'GET') {
    const levels = new Map(await Promise.all(followsOf(user).map(async ({ provider, path }) =>
      [`${provider}:${path}`, await accessTo(ctx, user.id, provider, path).catch(() => null)])));
    const open = [...levels].filter(([, level]) => level).map(([key]) => key);
    const rows = db.prepare(`SELECT * FROM runs WHERE started_by=? OR provider||':'||repo IN (SELECT value FROM json_each(?))
      ORDER BY created_at DESC LIMIT 100`).all(user.id, JSON.stringify(open));
    return send(res, 200, { runs: rows.map(run => runView(run, run.started_by === user.id || levels.get(`${run.provider}:${run.repo}`) === 'merge')), reconnect: lostAccounts(user) });
  }
  const runRoute = path.match(/^\/api\/runs\/([a-f\d-]+)$/);
  if (runRoute && req.method === 'GET') {
    const { run, canManage } = await visibleRun(user, runRoute[1]);
    return send(res, 200, runView(run, canManage));
  }
  if (path === '/api/runs' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, number = Number(input.number);
    requireRepo(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0 || !['dev','prod'].includes(input.destination)) throw problem('Invalid ship request');
    const item = await getRequest(ctx, user.id, provider, repo, number);
    if (item.state !== 'open' && item.state !== 'opened') throw problem('The request is no longer open', 409);
    if (input.headSHA && input.headSHA !== item.headSHA) throw problem('New commits arrived since you opened this. Refresh and review them first.', 409);
    if (item.draft || (item.mergeable === false && !['blocked', 'ci_must_pass'].includes(item.mergeStatus))) throw problem('This request is not mergeable yet', 409);
    let devSHA = null, prodSHA = null, promoteTo = null;
    if (input.destination === 'prod') {
      if (input.confirmProduction !== true) throw problem('Review what would be merged before shipping', 409);
      promoteTo = branchName(input.promoteTo, item.target);
      [devSHA, prodSHA] = await Promise.all([item.target, promoteTo].map(b => branchSHA(ctx, user.id, provider, repo, b)));
      if (input.devSHA !== devSHA || input.prodSHA !== prodSHA) throw problem('The branches changed since you reviewed this. Review it again.', 409);
    }
    let run;
    try { run = createRun(db, { ...item, destination: input.destination, memberId: user.id, requestURL: item.url, devSHA, prodSHA, promoteTo }); }
    catch (error) {
      if (!String(error.message).includes('UNIQUE')) throw error;
      const active = db.prepare("SELECT id FROM runs WHERE provider=? AND repo=? AND number=? AND state NOT IN ('done','failed','stopped','needs_confirmation')")
        .get(provider, repo, number);
      throw problem(`This request already has an active run${active ? ` (${active.id})` : ''}.`, 409);
    }
    defer(() => engine.process(run).catch(console.error));
    return send(res, 201, runView(run));
  }
  const stopRoute = path.match(/^\/api\/runs\/([a-f\d-]+)\/stop$/);
  if (stopRoute && req.method === 'POST') {
    mutation(req, user);
    const run = await managedRun(user, stopRoute[1]);
    if (['done','failed','stopped','needs_confirmation'].includes(run.state)) throw problem('This run has already ended', 409);
    db.prepare('UPDATE runs SET stop_requested=1,next_check_at=? WHERE id=?').run(Date.now(), run.id);
    defer(() => engine.due().catch(console.error));
    return send(res, 202, { message: 'Stop requested. An in-flight provider merge may still finish.' });
  }
  const confirmRoute = path.match(/^\/api\/runs\/([a-f\d-]+)\/confirm$/);
  if (confirmRoute && req.method === 'POST') {
    mutation(req, user);
    const run = await managedRun(user, confirmRoute[1]);
    if (!['needs_confirmation','failed'].includes(run.state) || run.destination !== 'prod' || !run.merged_sha || run.promotion_sha || run.stop_requested)
      throw problem('This run cannot continue', 409);
    if (run.started_by !== user.id) throw problem('The original shipper must reconfirm with their provider identity', 403);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const [devSHA, prodSHA] = await Promise.all([run.target, run.promote_to].map(b => branchSHA(ctx, user.id, run.provider, run.repo, b)));
    if (input.devSHA !== devSHA || input.prodSHA !== prodSHA || input.confirmProduction !== true)
      throw problem('The branches changed since you reviewed this. Review it again.', 409);
    const check = await checks(ctx, user.id, run.provider, run.repo, devSHA);
    if (check.state !== 'passed' && (check.state !== 'missing' || await usesChecks(ctx, user.id, run.provider, run.repo, run.target, 'push'))) throw problem(`${run.target} checks are ${check.state}. Wait for them to pass.`, 409);
    let nextState = 'creating_promotion', promotionSHA = null;
    if (run.promotion_number) {
      const promotion = await getRequest(ctx, user.id, run.provider, run.repo, run.promotion_number);
      if (promotion.merged) {
        if (!promotion.mergeCommitSHA || promotion.mergeCommitSHA !== prodSHA)
          throw problem(`The request was merged but ${run.promote_to} has moved. Inspect it on the provider.`, 409);
        nextState = 'waiting_prod'; promotionSHA = prodSHA;
      } else if (promotion.state === 'open' || promotion.state === 'opened') nextState = 'waiting_promotion';
      else throw problem(`The request into ${run.promote_to} is closed. Inspect it on the provider.`, 409);
    }
    const resumed = transition(db, run.id, nextState, `Confirmed ${run.target} and ${run.promote_to} as they are now.`,
      { expected_dev_sha: devSHA, expected_prod_sha: prodSHA, promotion_sha: promotionSHA, outcome: null, error: null, next_check_at: Date.now() });
    defer(() => engine.process(resumed).catch(console.error));
    return send(res, 202, runView(resumed));
  }
  const recheckRoute = path.match(/^\/api\/runs\/([a-f\d-]+)\/recheck$/);
  if (recheckRoute && req.method === 'POST') {
    mutation(req, user);
    const run = await managedRun(user, recheckRoute[1]);
    if (run.state !== 'failed' || !run.merged_sha || (run.destination === 'prod' && !run.promotion_sha))
      throw problem('This run has no completed merge to recheck', 409);
    const branch = run.destination === 'prod' ? run.promote_to : run.target;
    const expected = run.destination === 'prod' ? run.promotion_sha : run.merged_sha;
    const check = await checks(ctx, user.id, run.provider, run.repo, expected);
    if (!['passed', 'manual', 'skipped'].includes(check.state)) throw problem(`${branch} checks are ${check.state}.`, 409);
    const complete = transition(db, run.id, 'done', check.state === 'passed' ? `Merged into ${branch}; checks passed.` : `Merged into ${branch}.`,
      { outcome: run.destination === 'prod' ? 'live_prod' : 'merged_dev', error: null });
    return send(res, 200, runView(complete));
  }
  throw problem('Not found', 404);
}

async function csrfFor(req) {
  // The token is exposed only through this same-origin authenticated endpoint.
  const token = readCookie(req, 'better_pr_csrf');
  const user = sessionFor(db, readCookie(req, 'better_pr_session'));
  return token && user && safeEqual(digest(token), user.csrf_hash) ? token : null;
}

  const due = () => Promise.all([engine.due(), watcher.due()]);

  return {
    due,
    /** When `due` next has something to do, or null. */
    nextDue() {
      const run = db.prepare("SELECT MIN(next_check_at) AS at FROM runs WHERE state NOT IN ('done','failed','stopped','needs_confirmation')").get()?.at;
      return [run, watcher.nextDue()].filter(at => at != null).reduce((a, b) => a == null ? b : Math.min(a, b), null);
    },
    forgetAccess: () => ctx.access.clear(),
    async handle(req, res) {
      try { await route(req, res); }
      catch (error) {
        const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
        if (status === 500) console.error(error);
        const message = status === 500 ? 'Unexpected server error' : error.message;
        // People land on these two in a browser tab, not through the app's own requests.
        if (req.method === 'GET' && req.url.startsWith('/auth/')) return page(res, status, 'Could not sign in', message);
        send(res, status, { error: message, signedOut: error.signedOut, reconnect: error.reconnect });
      }
    },
  };
}
