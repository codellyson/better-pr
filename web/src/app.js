import { createHash, randomUUID } from 'node:crypto';
import { createSession, sessionFor, createRun, transition } from './store.js';
import { bearer, cookie, digest, randomToken, readCookie, requireSameOrigin, safeEqual, tokenCipher } from './security.js';
import { api, branchSHA, checks, compareBranches, exchangeCode, getFile, getRequest, getReview, listRepositories, listRequests, oauthURL, providerUser } from './providers.js';
import { makeEngine } from './engine.js';
import { deliveryId, verifyWebhook } from './webhooks.js';

export function createApp({ db, env, staticFile, defer = task => queueMicrotask(task) }) {
  const config = {
    baseURL: env.BASE_URL || 'http://localhost:3333',
    github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET, webhookSecret: env.GITHUB_WEBHOOK_SECRET },
    gitlab: { url: env.GITLAB_URL, clientId: env.GITLAB_CLIENT_ID, clientSecret: env.GITLAB_CLIENT_SECRET, webhookSecret: env.GITLAB_WEBHOOK_SECRET },
    bootstrapCode: env.BOOTSTRAP_CODE || '',
  };
  if (!['http:', 'https:'].includes(new URL(config.baseURL).protocol)) throw new Error('Invalid BASE_URL');
  if (new URL(config.baseURL).protocol !== 'https:' && new URL(config.baseURL).hostname !== 'localhost') throw new Error('Hosted BASE_URL must use HTTPS');
  const cipher = tokenCipher(env.TOKEN_ENCRYPTION_KEY);
  if (!db.prepare('SELECT 1 FROM members LIMIT 1').get() && config.bootstrapCode.length < 16)
    throw new Error('Set BOOTSTRAP_CODE to a random value of at least 16 characters before creating the workspace');
  const ctx = { db, cipher, config };
  const engine = makeEngine(ctx);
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
${link ? `<meta http-equiv="refresh" content="0;url=${safe(link.href)}">` : ''}<title>${safe(title)} · Weaver</title>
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
  const result = sessionFor(db, bearer(req) || readCookie(req, 'weaver_session'));
  if (!result) throw Object.assign(problem('Sign in to continue', 401), { signedOut: true });
  return result;
}
function mutation(req, user) {
  // member() already resolved the session from this header, so there is no ambient cookie to forge.
  if (bearer(req)) return;
  requireSameOrigin(req, config.baseURL);
  if (!safeEqual(digest(req.headers['x-csrf-token'] || ''), user.csrf_hash)) throw problem('Invalid session token', 403);
}
function watched(provider, repo) { return db.prepare('SELECT 1 FROM watches WHERE provider=? AND path=?').get(provider, repo); }
function requireWatch(provider, repo) {
  if (!['github','gitlab'].includes(provider) || !watched(provider, repo)) throw problem('Repository is not watched in this workspace', 404);
}
function requireAdmin(user) { if (user.role !== 'admin') throw problem('Only workspace admins can do this', 403); }
function runView(run) {
  const events = db.prepare('SELECT at,state,message FROM run_events WHERE run_id=? ORDER BY id').all(run.id);
  const starter = db.prepare('SELECT name FROM members WHERE id=?').get(run.started_by);
  return { ...run, events, startedByName: starter?.name || 'Former member' };
}

async function route(req, res) {
  const url = new URL(req.url, config.baseURL);
  const path = url.pathname;
  if (req.method === 'GET' && (path === '/' || path === '/app')) return staticFile(res, 'index.html');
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
      if (repo && watched(provider, repo)) db.prepare("UPDATE runs SET next_check_at=? WHERE provider=? AND repo=? AND state NOT IN ('done','failed','stopped','needs_confirmation')")
        .run(Date.now(), provider, repo);
      defer(() => engine.due().catch(console.error));
    }
    return send(res, 202, { accepted: true });
  }

  if (path === '/auth/start' && req.method === 'POST') {
    requireSameOrigin(req, config.baseURL);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const provider = input.provider;
    if (!['github','gitlab'].includes(provider) || !config[provider].clientId || !config[provider].clientSecret)
      throw problem('This provider is not configured', 400);
    const existing = sessionFor(db, readCookie(req, 'weaver_session'));
    const state = randomToken(), nonce = randomToken(), verifier = randomToken();
    const invitation = String(input.invite || '').trim();
    if (!db.prepare('SELECT 1 FROM members LIMIT 1').get() && !invitation)
      throw problem('Enter your bootstrap code to create the workspace.', 400);
    // The bootstrap code is accepted only while no member exists.
    if (!existing && invitation && !safeEqual(invitation, config.bootstrapCode)) {
      const invite = db.prepare('SELECT 1 FROM invites WHERE token_hash=? AND used_by IS NULL AND expires_at>?').get(digest(invitation), Date.now());
      if (!invite) throw problem('Invitation is invalid or expired', 403);
    }
    if (!existing && !invitation) {
      // Existing connected identities may sign in without another invitation.
    }
    db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?,?,?,?)').run(digest(state), digest(nonce), provider,
      existing?.id || null, invitation ? digest(invitation) : null, verifier, Date.now() + 600_000);
    return send(res, 200, { url: oauthURL(provider, config, state, verifier) },
      { 'Set-Cookie': cookie('weaver_oauth', nonce, { maxAge: 600, secure }) });
  }

  // The desktop app opens this in the browser. It holds the verifier behind `challenge`, so only it can redeem the code.
  if (path === '/auth/desktop' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), challenge = url.searchParams.get('challenge') || '';
    if (!['github','gitlab'].includes(provider) || !config[provider].clientId || !config[provider].clientSecret)
      throw problem('This provider is not configured', 400);
    if (!/^[\w-]{43}$/.test(challenge)) throw problem('Start sign-in from the Weaver app');
    const state = randomToken(), nonce = randomToken(), verifier = randomToken(), expires = Date.now() + 600_000;
    db.prepare('DELETE FROM desktop_logins WHERE expires_at<?').run(Date.now());
    db.prepare('INSERT INTO oauth_states VALUES(?,?,?,?,?,?,?)').run(digest(state), digest(nonce), provider, null, null, verifier, expires);
    db.prepare('INSERT INTO desktop_logins(state_hash,challenge,expires_at) VALUES(?,?,?)').run(digest(state), challenge, expires);
    return redirect(res, oauthURL(provider, config, state, verifier), { 'Set-Cookie': cookie('weaver_oauth', nonce, { maxAge: 600, secure }) });
  }
  if (path === '/auth/desktop/token' && req.method === 'POST') {
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const row = db.prepare('SELECT * FROM desktop_logins WHERE code_hash=? AND expires_at>?').get(digest(String(input.code || '')), Date.now());
    if (row) db.prepare('DELETE FROM desktop_logins WHERE state_hash=?').run(row.state_hash);
    const challenge = createHash('sha256').update(String(input.verifier || '')).digest('base64url');
    if (!row || !safeEqual(row.challenge, challenge)) throw problem('Sign-in expired. Try again.', 403);
    return send(res, 200, { token: createSession(db, row.member_id).token });
  }

  const callback = path.match(/^\/auth\/(github|gitlab)\/callback$/);
  if (callback && req.method === 'GET') {
    const provider = callback[1], state = url.searchParams.get('state'), code = url.searchParams.get('code');
    const row = state && db.prepare('SELECT * FROM oauth_states WHERE state_hash=? AND provider=? AND expires_at>?')
      .get(digest(state), provider, Date.now());
    if (!row || !code || !safeEqual(row.nonce_hash, digest(readCookie(req, 'weaver_oauth') || '')))
      throw problem('Sign-in expired. Try again.', 403);
    db.prepare('DELETE FROM oauth_states WHERE state_hash=?').run(row.state_hash);
    const tokens = await exchangeCode(provider, config, code, row.verifier);
    const person = await providerUser(provider, tokens.access_token, config);
    const desktop = db.prepare('SELECT 1 FROM desktop_logins WHERE state_hash=?').get(row.state_hash);
    const existingIdentity = db.prepare('SELECT member_id FROM identities WHERE provider=? AND provider_id=?').get(provider, person.id);
    let memberId = row.member_id || existingIdentity?.member_id;
    if (row.member_id && existingIdentity && existingIdentity.member_id !== row.member_id)
      throw problem('That provider identity belongs to another workspace member', 409);
    if (!memberId) {
      const count = db.prepare('SELECT COUNT(*) AS n FROM members').get().n;
      if (!row.invite_hash) throw problem(desktop ? `This account is not in the workspace yet. Join at ${config.baseURL} with your invitation, then sign in from the app again.`
        : 'An invitation is required to join this workspace', 403);
      if (!count) {
        if (!safeEqual(row.invite_hash, digest(config.bootstrapCode))) throw problem('Invalid bootstrap code', 403);
      } else {
        const invite = db.prepare('SELECT * FROM invites WHERE token_hash=? AND used_by IS NULL AND expires_at>?').get(row.invite_hash, Date.now());
        if (!invite) throw problem('Invitation is invalid or expired', 403);
      }
      memberId = randomUUID();
      db.prepare('INSERT INTO members VALUES(?,?,?,?)').run(memberId, person.name, count ? 'member' : 'admin', Date.now());
      if (count) db.prepare('UPDATE invites SET used_by=? WHERE token_hash=?').run(memberId, row.invite_hash);
    }
    const priorProvider = db.prepare('SELECT provider_id FROM identities WHERE provider=? AND member_id=?').get(provider, memberId);
    if (priorProvider && priorProvider.provider_id !== person.id) {
      const active = db.prepare("SELECT 1 FROM runs WHERE started_by=? AND provider=? AND state NOT IN ('done','failed','stopped','needs_confirmation') LIMIT 1")
        .get(memberId, provider);
      if (active) throw problem('Finish or stop your active runs before switching provider accounts', 409);
      db.prepare('DELETE FROM identities WHERE provider=? AND member_id=?').run(provider, memberId);
    }
    db.prepare(`INSERT INTO identities(provider,provider_id,member_id,login,access_token,refresh_token,expires_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(provider,provider_id) DO UPDATE SET
      login=excluded.login,access_token=excluded.access_token,refresh_token=excluded.refresh_token,expires_at=excluded.expires_at`)
      .run(provider, person.id, memberId, person.login, cipher.encrypt(tokens.access_token),
        cipher.encrypt(tokens.refresh_token), tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : null);
    if (desktop) {
      const code = randomToken();
      db.prepare('UPDATE desktop_logins SET code_hash=?,member_id=?,expires_at=? WHERE state_hash=?')
        .run(digest(code), memberId, Date.now() + 120_000, row.state_hash);
      return page(res, 200, 'Signed in', 'You can close this tab and go back to Weaver.', { href: `weaver://auth?code=${code}`, label: 'Open Weaver' });
    }
    const session = createSession(db, memberId);
    return redirect(res, '/', { 'Set-Cookie': [cookie('weaver_session', session.token, { secure }),
      cookie('weaver_csrf', session.csrf, { secure }), cookie('weaver_oauth', '', { maxAge: 0, secure })] });
  }

  if (!path.startsWith('/api/')) throw problem('Not found', 404);
  if (path === '/api/bootstrap' && req.method === 'GET') {
    const user = sessionFor(db, bearer(req) || readCookie(req, 'weaver_session'));
    const providers = ['github','gitlab'].filter(p => config[p].clientId && config[p].clientSecret);
    if (!user) return send(res, 200, { signedIn: false, providers, firstMember: !db.prepare('SELECT 1 FROM members LIMIT 1').get() });
    const identities = db.prepare('SELECT provider,login,expires_at FROM identities WHERE member_id=?').all(user.id);
    return send(res, 200, { signedIn: true, csrf: await csrfFor(req), member: { id: user.id, name: user.name, role: user.role }, providers, identities,
      watches: db.prepare('SELECT provider,path FROM watches ORDER BY path').all() });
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
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(bearer(req) || readCookie(req, 'weaver_session')));
    return send(res, 200, { ok: true }, { 'Set-Cookie': [cookie('weaver_session', '', { maxAge: 0, secure }), cookie('weaver_csrf', '', { maxAge: 0, secure })] });
  }
  if (path === '/api/invites' && req.method === 'POST') {
    mutation(req, user); requireAdmin(user);
    const code = randomToken();
    db.prepare('INSERT INTO invites VALUES(?,?,?,?)').run(digest(code), user.id, null, Date.now() + 7 * 86_400_000);
    return send(res, 201, { code, expiresAt: Date.now() + 7 * 86_400_000 });
  }
  if (path === '/api/watches' && req.method === 'POST') {
    mutation(req, user); requireAdmin(user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const provider = input.provider, repo = String(input.repo || '').trim();
    if (!['github','gitlab'].includes(provider) || !/^[\w.-]+\/[\w./-]+$/.test(repo) || repo.includes('..')) throw problem('Enter a valid owner/repository path');
    await api(db, cipher, config, user.id, provider, provider === 'github' ? `/repos/${repo}` : `/projects/${encodeURIComponent(repo)}`);
    db.prepare('INSERT OR IGNORE INTO watches VALUES(?,?,?,?,?)').run(randomUUID(), provider, repo, user.id, Date.now());
    return send(res, 201, { provider, repo });
  }
  if (path === '/api/watches' && req.method === 'DELETE') {
    mutation(req, user); requireAdmin(user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    db.prepare('DELETE FROM watches WHERE provider=? AND path=?').run(input.provider, input.repo);
    return send(res, 200, { ok: true });
  }
  if (path === '/api/requests' && req.method === 'GET') {
    const watches = db.prepare('SELECT provider,path FROM watches ORDER BY path').all();
    const identities = new Set(db.prepare('SELECT provider FROM identities WHERE member_id=?').all(user.id).map(x => x.provider));
    const results = await Promise.all(watches.filter(w => identities.has(w.provider)).map(async w => {
      try { return { items: await listRequests(ctx, user.id, w.provider, w.path) }; }
      catch (error) { return { error: `${w.path}: ${error.message}` }; }
    }));
    return send(res, 200, { items: results.flatMap(x => x.items || []), errors: results.flatMap(x => x.error ? [x.error] : []), verifiedAt: Date.now() });
  }
  if ((path === '/api/review' || path === '/api/status') && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo'), number = Number(url.searchParams.get('number'));
    requireWatch(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0) throw problem('Invalid request number');
    const item = await getRequest(ctx, user.id, provider, repo, number);
    if (path === '/api/review') return send(res, 200, await getReview(ctx, user.id, item));
    return send(res, 200, { ...item, checks: await checks(ctx, user.id, provider, repo, item.headSHA), verifiedAt: Date.now() });
  }
  if (path === '/api/file' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo');
    const file = url.searchParams.get('path') || '', ref = url.searchParams.get('ref') || '';
    requireWatch(provider, repo);
    if (!file || file.split('/').some(part => part === '..' || part === '.') || !/^[0-9a-f]{40,64}$/.test(ref)) throw problem('Invalid file');
    return send(res, 200, { content: await getFile(ctx, user.id, provider, repo, file, ref) });
  }
  if (path === '/api/preview' && req.method === 'GET') {
    const provider = url.searchParams.get('provider'), repo = url.searchParams.get('repo'), number = Number(url.searchParams.get('number'));
    requireWatch(provider, repo);
    const item = await getRequest(ctx, user.id, provider, repo, number);
    if (item.target !== 'dev') throw problem('Production promotion requires a request targeting dev');
    const [devSHA, prodSHA] = await Promise.all(['dev','prd'].map(b => branchSHA(ctx, user.id, provider, repo, b)));
    const comparison = await compareBranches(ctx, user.id, provider, repo, 'prd', 'dev');
    return send(res, 200, { devSHA, prodSHA, ridingCommits: comparison.commits, aheadBy: comparison.aheadBy, verifiedAt: Date.now() });
  }
  const runPreview = path.match(/^\/api\/runs\/([a-f\d-]+)\/preview$/);
  if (runPreview && req.method === 'GET') {
    const run = db.prepare('SELECT * FROM runs WHERE id=?').get(runPreview[1]);
    if (!run || run.destination !== 'prod' || !run.merged_sha) throw problem('Production preview is unavailable for this run', 404);
    if (run.started_by !== user.id && user.role !== 'admin') throw problem('Only the shipper or an admin can review this run', 403);
    const [devSHA, prodSHA] = await Promise.all(['dev','prd'].map(b => branchSHA(ctx, user.id, run.provider, run.repo, b)));
    const comparison = await compareBranches(ctx, user.id, run.provider, run.repo, 'prd', 'dev');
    return send(res, 200, { devSHA, prodSHA, ridingCommits: comparison.commits, aheadBy: comparison.aheadBy, verifiedAt: Date.now() });
  }
  if (path === '/api/runs' && req.method === 'GET') {
    return send(res, 200, { runs: db.prepare('SELECT * FROM runs ORDER BY created_at DESC LIMIT 100').all().map(runView) });
  }
  const runRoute = path.match(/^\/api\/runs\/([a-f\d-]+)$/);
  if (runRoute && req.method === 'GET') {
    const run = db.prepare('SELECT * FROM runs WHERE id=?').get(runRoute[1]);
    if (!run) throw problem('Run not found', 404);
    return send(res, 200, runView(run));
  }
  if (path === '/api/runs' && req.method === 'POST') {
    mutation(req, user);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const { provider, repo } = input, number = Number(input.number);
    requireWatch(provider, repo);
    if (!Number.isSafeInteger(number) || number <= 0 || !['dev','prod'].includes(input.destination)) throw problem('Invalid ship request');
    const item = await getRequest(ctx, user.id, provider, repo, number);
    if (item.state !== 'open' && item.state !== 'opened') throw problem('The request is no longer open', 409);
    if (item.target !== 'dev') throw problem('This release ships requests targeting dev', 409);
    if (input.headSHA && input.headSHA !== item.headSHA) throw problem('New commits arrived since you opened this. Refresh and review them first.', 409);
    if (item.draft || item.mergeable === false) throw problem('This request is not mergeable yet', 409);
    let devSHA = null, prodSHA = null;
    if (input.destination === 'prod') {
      if (input.confirmProduction !== true) throw problem('Confirm the production preview before shipping', 409);
      [devSHA, prodSHA] = await Promise.all(['dev','prd'].map(b => branchSHA(ctx, user.id, provider, repo, b)));
      if (input.devSHA !== devSHA || input.prodSHA !== prodSHA) throw problem('The production preview changed. Review it again.', 409);
    }
    let run;
    try { run = createRun(db, { ...item, destination: input.destination, memberId: user.id, requestURL: item.url, devSHA, prodSHA }); }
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
    const run = db.prepare('SELECT * FROM runs WHERE id=?').get(stopRoute[1]);
    if (!run) throw problem('Run not found', 404);
    if (run.started_by !== user.id && user.role !== 'admin') throw problem('Only the shipper or an admin can stop this run', 403);
    if (['done','failed','stopped','needs_confirmation'].includes(run.state)) throw problem('This run has already ended', 409);
    db.prepare('UPDATE runs SET stop_requested=1,next_check_at=? WHERE id=?').run(Date.now(), run.id);
    defer(() => engine.due().catch(console.error));
    return send(res, 202, { message: 'Stop requested. An in-flight provider merge may still finish.' });
  }
  const confirmRoute = path.match(/^\/api\/runs\/([a-f\d-]+)\/confirm$/);
  if (confirmRoute && req.method === 'POST') {
    mutation(req, user);
    const run = db.prepare('SELECT * FROM runs WHERE id=?').get(confirmRoute[1]);
    if (!run || !['needs_confirmation','failed'].includes(run.state) || run.destination !== 'prod' || !run.merged_sha || run.promotion_sha || run.stop_requested)
      throw problem('This run cannot resume production promotion', 409);
    if (run.started_by !== user.id) throw problem('The original shipper must reconfirm with their provider identity', 403);
    const input = JSON.parse((await bodyOf(req)).toString('utf8'));
    const [devSHA, prodSHA] = await Promise.all(['dev','prd'].map(b => branchSHA(ctx, user.id, run.provider, run.repo, b)));
    if (input.devSHA !== devSHA || input.prodSHA !== prodSHA || input.confirmProduction !== true)
      throw problem('The production preview changed. Review it again.', 409);
    const check = await checks(ctx, user.id, run.provider, run.repo, devSHA);
    if (check.state !== 'passed') throw problem(`Dev checks are ${check.state}. Wait for them to pass.`, 409);
    let nextState = 'creating_promotion', promotionSHA = null;
    if (run.promotion_number) {
      const promotion = await getRequest(ctx, user.id, run.provider, run.repo, run.promotion_number);
      if (promotion.merged) {
        if (!promotion.mergeCommitSHA || promotion.mergeCommitSHA !== prodSHA)
          throw problem('The promotion was merged but production has moved. Inspect it on the provider.', 409);
        nextState = 'waiting_prod'; promotionSHA = prodSHA;
      } else if (promotion.state === 'open' || promotion.state === 'opened') nextState = 'waiting_promotion';
      else throw problem('The promotion is closed. Inspect it on the provider.', 409);
    }
    const resumed = transition(db, run.id, nextState, 'Shipper confirmed the current dev and production heads after reconnecting or reviewing a new preview.',
      { expected_dev_sha: devSHA, expected_prod_sha: prodSHA, promotion_sha: promotionSHA, outcome: null, error: null, next_check_at: Date.now() });
    defer(() => engine.process(resumed).catch(console.error));
    return send(res, 202, runView(resumed));
  }
  const recheckRoute = path.match(/^\/api\/runs\/([a-f\d-]+)\/recheck$/);
  if (recheckRoute && req.method === 'POST') {
    mutation(req, user);
    const run = db.prepare('SELECT * FROM runs WHERE id=?').get(recheckRoute[1]);
    if (!run || run.state !== 'failed' || !run.merged_sha || (run.destination === 'prod' && !run.promotion_sha))
      throw problem('This run has no completed merge to recheck', 409);
    if (run.started_by !== user.id && user.role !== 'admin') throw problem('Only the shipper or an admin can recheck this run', 403);
    const branch = run.destination === 'prod' ? 'prd' : run.target;
    const expected = run.destination === 'prod' ? run.promotion_sha : run.merged_sha;
    const actual = await branchSHA(ctx, user.id, run.provider, run.repo, branch);
    if (actual !== expected) throw problem(`${branch} moved since this run. Inspect its current state on the provider.`, 409);
    const check = await checks(ctx, user.id, run.provider, run.repo, actual);
    if (check.state !== 'passed') throw problem(`${branch} checks are ${check.state}. The run remains failed until verification passes.`, 409);
    const complete = transition(db, run.id, 'done', `${branch} checks passed on recheck.`,
      { outcome: run.destination === 'prod' ? 'live_prod' : 'merged_dev', error: null });
    return send(res, 200, runView(complete));
  }
  throw problem('Not found', 404);
}

async function csrfFor(req) {
  // The token is exposed only through this same-origin authenticated endpoint.
  const token = readCookie(req, 'weaver_csrf');
  const user = sessionFor(db, readCookie(req, 'weaver_session'));
  return token && user && safeEqual(digest(token), user.csrf_hash) ? token : null;
}

  return {
    due: () => engine.due(),
    async handle(req, res) {
      try { await route(req, res); }
      catch (error) {
        const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
        if (status === 500) console.error(error);
        const message = status === 500 ? 'Unexpected server error' : error.message;
        // People land on these two in a browser tab, not through the app's own requests.
        if (req.method === 'GET' && req.url.startsWith('/auth/')) return page(res, status, 'Could not sign in', message);
        send(res, status, { error: message, signedOut: error.signedOut });
      }
    },
  };
}
