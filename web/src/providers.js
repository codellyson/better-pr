import { createHash } from 'node:crypto';

const enc = encodeURIComponent;
const jsonHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' };
const githubHeaders = { 'User-Agent': 'Weaver', 'X-GitHub-Api-Version': '2022-11-28' };

export class ProviderError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

export function oauthURL(provider, config, state, verifier) {
  const redirect = `${config.baseURL}/auth/${provider}/callback`;
  const url = new URL(provider === 'github' ? 'https://github.com/login/oauth/authorize' : 'https://gitlab.com/oauth/authorize');
  url.searchParams.set('client_id', config[provider].clientId);
  url.searchParams.set('redirect_uri', redirect);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (provider === 'github') url.searchParams.set('scope', 'read:user repo read:org');
  else {
    url.searchParams.set('scope', 'read_user api');
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.href;
}

export async function exchangeCode(provider, config, code, verifier) {
  const endpoint = provider === 'github' ? 'https://github.com/login/oauth/access_token' : 'https://gitlab.com/oauth/token';
  const body = provider === 'github'
    ? { client_id: config.github.clientId, client_secret: config.github.clientSecret, code, redirect_uri: `${config.baseURL}/auth/github/callback` }
    : { client_id: config.gitlab.clientId, client_secret: config.gitlab.clientSecret, code, grant_type: 'authorization_code', redirect_uri: `${config.baseURL}/auth/gitlab/callback`, code_verifier: verifier };
  const res = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new ProviderError(data.error_description || data.error || 'Provider sign-in failed', 401);
  return data;
}

async function refresh(identity, db, cipher, config) {
  if (!identity.refresh_token) throw new ProviderError('Provider authorization expired. Reconnect your account.', 401);
  const provider = identity.provider;
  const endpoint = provider === 'github' ? 'https://github.com/login/oauth/access_token' : 'https://gitlab.com/oauth/token';
  const body = { grant_type: 'refresh_token', client_id: config[provider].clientId,
    client_secret: config[provider].clientSecret, refresh_token: cipher.decrypt(identity.refresh_token) };
  const res = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new ProviderError('Provider authorization expired. Reconnect your account.', 401);
  db.prepare('UPDATE identities SET access_token=?,refresh_token=?,expires_at=? WHERE provider=? AND provider_id=?')
    .run(cipher.encrypt(data.access_token), cipher.encrypt(data.refresh_token || cipher.decrypt(identity.refresh_token)),
      data.expires_in ? Date.now() + data.expires_in * 1000 : null, provider, identity.provider_id);
  return data.access_token;
}

export async function api(db, cipher, config, memberId, provider, path, options = {}) {
  const identity = db.prepare('SELECT * FROM identities WHERE member_id=? AND provider=?').get(memberId, provider);
  if (!identity) throw new ProviderError(`Connect ${provider} before using this repository.`, 401);
  const token = identity.expires_at && identity.expires_at < Date.now() + 60_000
    ? await refresh(identity, db, cipher, config) : cipher.decrypt(identity.access_token);
  const base = provider === 'github' ? 'https://api.github.com' : 'https://gitlab.com/api/v4';
  const res = await fetch(base + path, { ...options, headers: {
    ...jsonHeaders, Authorization: provider === 'github' ? `Bearer ${token}` : `Bearer ${token}`,
    ...(provider === 'github' ? githubHeaders : {}), ...options.headers,
  } });
  if (res.status === 204) return null;
  const value = await res.json().catch(() => null);
  if (!res.ok) throw new ProviderError(value?.message || value?.error || `${provider} returned ${res.status}`, res.status);
  return value;
}

export async function providerUser(provider, accessToken) {
  const base = provider === 'github' ? 'https://api.github.com/user' : 'https://gitlab.com/api/v4/user';
  const res = await fetch(base, { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`,
    ...(provider === 'github' ? githubHeaders : {}) } });
  if (!res.ok) throw new ProviderError('Could not read provider account', res.status);
  const user = await res.json();
  return { id: String(user.id), login: user.login || user.username, name: user.name || user.login || user.username };
}

export async function listRequests(ctx, memberId, provider, repo) {
  const path = provider === 'github' ? `/repos/${repo}/pulls?state=open&per_page=100` : `/projects/${enc(repo)}/merge_requests?state=opened&per_page=100`;
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  return rows.map((row) => normalize(provider, repo, row));
}

export async function listRepositories(ctx, memberId, provider, page = 1) {
  const perPage = 100;
  const path = provider === 'github'
    ? `/user/repos?sort=updated&per_page=${perPage}&page=${page}`
    : `/projects?membership=true&simple=true&order_by=last_activity_at&sort=desc&per_page=${perPage}&page=${page}`;
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  if (!Array.isArray(rows)) throw new ProviderError(`Could not list ${provider} repositories`);
  return {
    items: rows.map(row => ({ provider, path: provider === 'github' ? row.full_name : row.path_with_namespace,
      private: provider === 'github' ? !!row.private : row.visibility !== 'public',
      updatedAt: provider === 'github' ? row.updated_at : row.last_activity_at }))
      .filter(row => row.path && !row.path.includes('..')),
    hasMore: rows.length === perPage,
  };
}

export function normalize(provider, repo, row) {
  if (provider === 'github') return { provider, repo, number: row.number, title: row.title,
    url: row.html_url, source: row.head.ref, target: row.base.ref, headSHA: row.head.sha,
    draft: row.draft, author: row.user?.login, updatedAt: row.updated_at, merged: !!row.merged_at,
    state: row.state };
  return { provider, repo, number: row.iid, title: row.title, url: row.web_url,
    source: row.source_branch, target: row.target_branch, headSHA: row.sha || row.diff_refs?.head_sha,
    draft: row.draft || row.work_in_progress, author: row.author?.username, updatedAt: row.updated_at,
    merged: row.state === 'merged', state: row.state };
}

export async function getRequest(ctx, memberId, provider, repo, number) {
  const path = provider === 'github' ? `/repos/${repo}/pulls/${number}` : `/projects/${enc(repo)}/merge_requests/${number}`;
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  const item = normalize(provider, repo, row);
  item.mergeable = provider === 'github' ? row.mergeable && row.mergeable_state !== 'blocked' && row.mergeable_state !== 'dirty' : row.detailed_merge_status === 'mergeable';
  item.mergeStatus = provider === 'github' ? row.mergeable_state : row.detailed_merge_status;
  item.mergeCommitSHA = row.merge_commit_sha || null;
  item.description = row.body || row.description || '';
  return item;
}

export async function getRequestExtras(ctx, memberId, item) {
  const { provider, repo, number } = item;
  if (provider === 'github') {
    const [files, commits, reviews] = await Promise.all([
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/pulls/${number}/files?per_page=100`),
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/pulls/${number}/commits?per_page=100`),
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/pulls/${number}/reviews?per_page=100`),
    ]);
    return { files: files.map(x => ({ path: x.filename, additions: x.additions, deletions: x.deletions, status: x.status, patch: x.patch || null })),
      commits: commits.map(x => ({ sha: x.sha, title: x.commit.message.split('\n')[0] })),
      reviews: reviews.map(x => ({ author: x.user?.login, state: x.state })) };
  }
  const [changes, commits, approvals] = await Promise.all([
    api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/merge_requests/${number}/changes`),
    api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/merge_requests/${number}/commits?per_page=100`),
    api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/merge_requests/${number}/approvals`),
  ]);
  return { files: (changes.changes || []).map(x => ({ path: x.new_path, status: x.new_file ? 'added' : x.deleted_file ? 'removed' : 'modified', patch: x.diff || null })),
    commits: commits.map(x => ({ sha: x.id, title: x.title })),
    reviews: { approved: approvals.approved, approvalsLeft: approvals.approvals_left } };
}

// GitHub leaves a repository out of /user/repos until its collaborator invitation is accepted.
export async function listInvitations(ctx, memberId) {
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', '/user/repository_invitations?per_page=100');
  return rows.map(row => ({ id: row.id, repo: row.repository.full_name, inviter: row.inviter?.login || null,
    permissions: row.permissions, createdAt: row.created_at, private: !!row.repository.private }));
}

// Organizations that restrict OAuth apps hide their private repos from /user/repos without an error.
// read:org lets private memberships show here, so the UI can name the organizations that list nothing.
export async function listOrganizations(ctx, memberId) {
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', '/user/orgs?per_page=100');
  return rows.map(row => row.login);
}

export async function acceptInvitation(ctx, memberId, id) {
  await api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', `/user/repository_invitations/${id}`, { method: 'PATCH' });
}

export async function checks(ctx, memberId, provider, repo, sha) {
  if (provider === 'github') {
    const [status, runs] = await Promise.all([
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/commits/${sha}/status`),
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/commits/${sha}/check-runs?per_page=100`),
    ]);
    const entries = [ ...(status.statuses || []).length ? [{ name: 'Commit statuses', state: status.state === 'success' ? 'passed' : status.state === 'pending' ? 'pending' : 'failed' }] : [],
      ...(runs.check_runs || []).map(x => ({ name: x.name, state: x.status !== 'completed' ? 'pending' : x.conclusion === 'success' || x.conclusion === 'neutral' || x.conclusion === 'skipped' ? 'passed' : 'failed' })) ];
    return checkSummary(entries);
  }
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/pipelines?sha=${sha}&per_page=20`);
  const pipeline = rows[0];
  if (!pipeline) return { state: 'missing', entries: [] };
  const state = ['success'].includes(pipeline.status) ? 'passed' : ['failed', 'canceled'].includes(pipeline.status) ? 'failed' :
    pipeline.status === 'manual' ? 'manual' : pipeline.status === 'skipped' ? 'skipped' : 'pending';
  return { state, entries: [{ name: `Pipeline #${pipeline.id}`, state, raw: pipeline.status }] };
}

function checkSummary(entries) {
  if (!entries.length) return { state: 'missing', entries };
  return { state: entries.some(x => x.state === 'failed') ? 'failed' : entries.some(x => x.state === 'pending') ? 'pending' : 'passed', entries };
}

export async function branchSHA(ctx, memberId, provider, repo, branch) {
  const path = provider === 'github' ? `/repos/${repo}/branches/${enc(branch)}` : `/projects/${enc(repo)}/repository/branches/${enc(branch)}`;
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  return row.commit.sha || row.commit.id;
}

// Same order as the desktop engine: a repo's production branch is prd, else main, else master.
export async function productionBranch(ctx, memberId, provider, repo) {
  for (const branch of ['prd', 'main', 'master']) {
    try { await branchSHA(ctx, memberId, provider, repo, branch); return branch; }
    catch (error) { if (error.status !== 404) throw error; }
  }
  return null;
}

export async function compareBranches(ctx, memberId, provider, repo, base, head) {
  if (provider === 'github') {
    const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/compare/${enc(base)}...${enc(head)}`);
    return { commits: (row.commits || []).map(x => ({ sha: x.sha, title: x.commit.message.split('\n')[0] })), aheadBy: row.ahead_by };
  }
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/repository/compare?from=${enc(base)}&to=${enc(head)}`);
  return { commits: (row.commits || []).map(x => ({ sha: x.id, title: x.title })), aheadBy: (row.commits || []).length };
}

export async function mergeRequest(ctx, memberId, item, sha) {
  const { provider, repo, number } = item;
  if (provider === 'github') return api(ctx.db, ctx.cipher, ctx.config, memberId, provider,
    `/repos/${repo}/pulls/${number}/merge`, { method: 'PUT', body: JSON.stringify({ sha, merge_method: 'merge' }) });
  return api(ctx.db, ctx.cipher, ctx.config, memberId, provider,
    `/projects/${enc(repo)}/merge_requests/${number}/merge`, { method: 'PUT', body: JSON.stringify({ sha, should_remove_source_branch: false }) });
}

export async function findPromotion(ctx, memberId, provider, repo, runId, prodBranch) {
  const rows = await listRequests(ctx, memberId, provider, repo);
  return rows.find(x => x.source === 'dev' && x.target === prodBranch && x.title.includes(`[Weaver ${runId}]`)) || null;
}

export async function createPromotion(ctx, memberId, provider, repo, title, prodBranch) {
  const body = provider === 'github' ? { title, head: 'dev', base: prodBranch, body: 'Production promotion started from Weaver.' }
    : { title, source_branch: 'dev', target_branch: prodBranch, description: 'Production promotion started from Weaver.' };
  const path = provider === 'github' ? `/repos/${repo}/pulls` : `/projects/${enc(repo)}/merge_requests`;
  return normalize(provider, repo, await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path, { method: 'POST', body: JSON.stringify(body) }));
}
