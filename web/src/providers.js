import { createHash } from 'node:crypto';

const enc = encodeURIComponent;
export const PROVIDER_NAME = { github: 'GitHub', gitlab: 'GitLab' };
const jsonHeaders = { Accept: 'application/json', 'Content-Type': 'application/json' };
const gitlabURL = config => config.gitlab?.url || 'https://gitlab.com';
const githubHeaders = { 'User-Agent': 'better-pr', 'X-GitHub-Api-Version': '2022-11-28' };

export class ProviderError extends Error {
  constructor(message, status = 502, reconnect) { super(message); this.status = status; this.reconnect = reconnect; }
}

export function oauthURL(provider, config, state, verifier) {
  const redirect = `${config.baseURL}/auth/${provider}/callback`;
  const url = new URL(provider === 'github' ? 'https://github.com/login/oauth/authorize' : `${gitlabURL(config)}/oauth/authorize`);
  url.searchParams.set('client_id', config[provider].clientId);
  url.searchParams.set('redirect_uri', redirect);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  url.searchParams.set('scope', provider === 'github' ? 'read:user repo' : 'read_user api');
  url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
  url.searchParams.set('code_challenge_method', 'S256');
  return url.href;
}

export async function exchangeCode(provider, config, code, verifier) {
  const endpoint = provider === 'github' ? 'https://github.com/login/oauth/access_token' : `${gitlabURL(config)}/oauth/token`;
  const body = { client_id: config[provider].clientId, client_secret: config[provider].clientSecret, code, code_verifier: verifier,
    grant_type: 'authorization_code', redirect_uri: `${config.baseURL}/auth/${provider}/callback` };
  const res = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new ProviderError(data.error_description || data.error || 'Provider sign-in failed', 401);
  return data;
}

// Marks an account as needing its owner, unless a newer token arrived meanwhile.
function expire(db, identity) {
  db.prepare('UPDATE identities SET refresh_token=NULL,expires_at=0 WHERE provider=? AND provider_id=? AND access_token=?')
    .run(identity.provider, identity.provider_id, identity.access_token);
  throw new ProviderError(`${PROVIDER_NAME[identity.provider]} access expired. Reconnect to continue.`, 401, identity.provider);
}

// A refresh token works once, so calls that need a new token at the same moment share one refresh.
const refreshing = new WeakMap();
function refresh(identity, db, cipher, config) {
  if (!refreshing.has(db)) refreshing.set(db, new Map());
  const pending = refreshing.get(db), key = `${identity.provider}:${identity.provider_id}`;
  if (!pending.has(key)) pending.set(key, refreshNow(identity, db, cipher, config).finally(() => pending.delete(key)));
  return pending.get(key);
}

async function refreshNow(identity, db, cipher, config) {
  if (!identity.refresh_token) expire(db, identity);
  const { provider } = identity;
  const endpoint = provider === 'github' ? 'https://github.com/login/oauth/access_token' : `${gitlabURL(config)}/oauth/token`;
  const body = { grant_type: 'refresh_token', client_id: config[provider].clientId,
    client_secret: config[provider].clientSecret, refresh_token: cipher.decrypt(identity.refresh_token) };
  const res = await fetch(endpoint, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data = await res.json().catch(() => ({}));
  if (['invalid_grant', 'bad_refresh_token'].includes(data.error)) expire(db, identity);
  if (!res.ok || !data.access_token) throw new ProviderError(`${PROVIDER_NAME[provider]} could not renew access right now. Try again.`);
  db.prepare('UPDATE identities SET access_token=?,refresh_token=?,expires_at=? WHERE provider=? AND provider_id=?')
    .run(cipher.encrypt(data.access_token), cipher.encrypt(data.refresh_token || cipher.decrypt(identity.refresh_token)),
      data.expires_in ? Date.now() + data.expires_in * 1000 : null, provider, identity.provider_id);
}

// GitHub keeps the useful part under `errors` ("Validation Failed" is the message); GitLab may send a list, or lists by field.
function reasonIn(value) {
  const details = Array.isArray(value?.errors) ? value.errors.map(x => x?.message).filter(Boolean) : [];
  return details.join(' ') || [value?.message].flatMap(x => x && typeof x === 'object' ? Object.values(x).flat() : x).filter(x => typeof x === 'string').join(' ') || value?.error;
}

export async function api(...args) { return (await call(...args)).value; }

async function call(db, cipher, config, memberId, provider, path, options = {}) {
  const current = () => {
    const identity = db.prepare('SELECT * FROM identities WHERE member_id=? AND provider=?').get(memberId, provider);
    if (!identity) throw new ProviderError(`Connect ${PROVIDER_NAME[provider]} to use this repository.`, 401, provider);
    return identity;
  };
  const base = provider === 'github' ? 'https://api.github.com' : `${gitlabURL(config)}/api/v4`;
  const request = identity => fetch(base + path, { ...options, headers: { ...jsonHeaders,
    Authorization: `Bearer ${cipher.decrypt(identity.access_token)}`, ...(provider === 'github' ? githubHeaders : {}), ...options.headers } });

  let identity = current();
  if (identity.expires_at != null && identity.expires_at < Date.now() + 60_000) {
    await refresh(identity, db, cipher, config);
    identity = current();
  }
  let res = await request(identity);
  if (res.status === 401) {
    // Another call may have renewed the token while this one was on its way.
    if (current().access_token === identity.access_token) await refresh(identity, db, cipher, config);
    identity = current();
    res = await request(identity);
    if (res.status === 401) expire(db, identity);
  }
  if (res.status === 204) return { value: null, headers: res.headers };
  const value = await res.json().catch(() => null);
  if (!res.ok) throw new ProviderError(reasonIn(value) || `${provider} returned ${res.status}`, res.status);
  return { value, headers: res.headers };
}

// GraphQL answers 200 whatever happened, and only its errors say so.
export async function graphql(ctx, memberId, query, variables) {
  const { data, errors } = await api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', '/graphql', { method: 'POST', body: JSON.stringify({ query, variables }) });
  if (errors?.length) throw new ProviderError(errors[0].message, errors[0].type === 'FORBIDDEN' ? 403 : 502);
  return data;
}

/** What the person's own account may do with a repository: 'merge', 'read', or nothing. Remembered for five minutes. */
export async function accessTo(ctx, memberId, provider, repo) {
  const key = `${memberId}:${provider}:${repo}`, known = ctx.access.get(key);
  if (known && known.until > Date.now()) return known.level;
  let level = null;
  try {
    const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, provider === 'github' ? `/repos/${repo}` : `/projects/${enc(repo)}`);
    const granted = row.permissions || {};
    // 30 is GitLab's Developer role. Branch rules still have the last word on each merge.
    const merges = provider === 'github' ? granted.push : Math.max(granted.project_access?.access_level || 0, granted.group_access?.access_level || 0) >= 30;
    level = merges ? 'merge' : 'read';
  } catch (error) {
    if (![401, 403, 404].includes(error.status)) throw error;
  }
  ctx.access.set(key, { level, until: Date.now() + 5 * 60_000 });
  return level;
}

// Both providers cap a listing at 100 rows a page; GitHub stops a file listing at 3000.
export async function allPages(ctx, memberId, provider, path) {
  const rows = [];
  for (let page = 1; page <= 30; page++) {
    const { value, headers } = await call(ctx.db, ctx.cipher, ctx.config, memberId, provider, `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    rows.push(...value);
    const more = provider === 'github' ? /rel="next"/.test(headers.get('link') || '') : !!headers.get('x-next-page');
    if (!more) return rows;
  }
  throw new ProviderError('This request is too large to review here. Open it on the provider.', 413);
}

export async function providerUser(provider, accessToken, config = {}) {
  const base = provider === 'github' ? 'https://api.github.com/user' : `${gitlabURL(config)}/api/v4/user`;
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

/**
 * Open requests in many repositories of one provider, as { items, errors }. GitLab's free plan allows 100 calls a minute
 * per person, so GitLab is read once per group rather than once per repository.
 */
export async function openRequests(ctx, memberId, provider, repos) {
  const one = repo => listRequests(ctx, memberId, provider, repo).then(items => ({ items }), error => ({ error, repos: [repo] }));
  let parts;
  if (provider === 'github') parts = await Promise.all(repos.map(one));
  else {
    const groups = Map.groupBy(repos, repo => repo.slice(0, repo.lastIndexOf('/')));
    parts = (await Promise.all([...groups].map(async ([group, inGroup]) => {
      const wanted = new Set(inGroup), items = [];
      try {
        // shortcut: stops at 500 open requests in one group; read per repository past that.
        for (let page = 1; page <= 5; page++) {
          const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/groups/${enc(group)}/merge_requests?state=opened&per_page=100&page=${page}`);
          for (const row of rows) {
            const repo = row.references?.full?.split('!')[0];
            if (wanted.has(repo)) items.push(normalize(provider, repo, row));
          }
          if (rows.length < 100) break;
        }
        return [{ items }];
      } catch (error) {
        // A person's own namespace is not a group, and a group can hide its list from members of one project.
        if (error.status === 404 || error.status === 403) return Promise.all(inGroup.map(one));
        return [{ error, repos: inGroup }];
      }
    }))).flat();
  }
  return { items: parts.flatMap(x => x.items || []), errors: parts.flatMap(x => x.error ? x.repos.map(repo => ({ provider, repo, error: x.error })) : []) };
}

/** Branches this person pushed lately on GitLab, by repository, in two calls whatever the number of repositories. */
export async function gitlabPushes(ctx, memberId) {
  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const get = path => api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', path);
  const [events, projects] = await Promise.all([get(`/events?action=pushed&after=${since.slice(0, 10)}&per_page=100`),
    get(`/projects?membership=true&simple=true&last_activity_after=${since}&per_page=100`)]);
  const paths = new Map(projects.map(x => [x.id, x.path_with_namespace])), found = new Map();
  for (const event of events) {
    const path = paths.get(event.project_id);
    if (!path || event.push_data?.ref_type !== 'branch') continue;
    if (!found.has(path)) found.set(path, new Set());
    found.get(path).add(event.push_data.ref);
  }
  return found;
}

const RECENT_MS = 14 * 86_400_000;

/** Branches this person pushed lately that have no request: work that is ready to be opened. */
export async function pushedBranches(ctx, memberId, provider, repo, login, pushed) {
  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const get = (path, options) => api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path, options);
  const item = (branch, title, updatedAt) => ({ provider, repo, branch, title, updatedAt });
  if (provider === 'gitlab') {
    const base = `/projects/${enc(repo)}`;
    const [events, branches, requests] = await Promise.all([
      pushed ? [] : get(`${base}/events?action=pushed&after=${since.slice(0, 10)}&per_page=100`),
      get(`${base}/repository/branches?sort=updated_desc&per_page=50`),
      get(`${base}/merge_requests?state=all&order_by=updated_at&per_page=100`)]);
    const mine = pushed || new Set(events.filter(x => x.author_username === login && x.push_data?.ref_type === 'branch').map(x => x.push_data.ref));
    return branches.filter(x => mine.has(x.name) && !x.default && !x.protected && !x.merged
      && !requests.some(r => r.source_branch === x.name && (r.state === 'opened' || r.sha === x.commit.id)))
      .map(x => item(x.name, x.commit.title, x.commit.committed_date));
  }
  const [owner, name] = repo.split('/');
  // shortcut: GitHub cannot sort branches by date, so only the first 100 are looked at. Page through them if people miss branches.
  const { data } = await get('/graphql', { method: 'POST', body: JSON.stringify({
    query: 'query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{target{oid}} refs(refPrefix:"refs/heads/",first:100){nodes{name target{... on Commit{oid committedDate committedViaWeb messageHeadline author{user{login}}}} associatedPullRequests(last:1){nodes{state headRefOid}}}}}}',
    variables: { owner, name } }) });
  const tip = data?.repository?.defaultBranchRef?.target.oid;
  return (data?.repository?.refs.nodes || []).filter(({ target, associatedPullRequests: { nodes: [request] } }) =>
    // A commit made on GitHub itself is a merge, which is what shared branches end in.
    target.author?.user?.login === login && !target.committedViaWeb && target.committedDate > since && target.oid !== tip
      && !(request && (request.state === 'OPEN' || request.headRefOid === target.oid)))
    .map(x => item(x.name, x.target.messageHeadline, x.target.committedDate));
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

/** Repositories owned by a GitLab group or GitHub organization, not a person, with activity in the last `days`. */
export async function activeTeamRepositories(ctx, memberId, provider, days = 30) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const get = path => api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  if (provider === 'gitlab') {
    const rows = await get(`/projects?membership=true&simple=true&last_activity_after=${since}&per_page=100`);
    return rows.filter(x => x.namespace?.kind === 'group').map(x => x.path_with_namespace);
  }
  const found = [];
  // shortcut: stops after 300 repositories; enough unless someone belongs to very busy organizations.
  for (let page = 1; page <= 3; page++) {
    const rows = await get(`/user/repos?sort=pushed&per_page=100&page=${page}`);
    const recent = rows.filter(x => x.pushed_at >= since);
    found.push(...recent.filter(x => x.owner?.type === 'Organization').map(x => x.full_name));
    if (rows.length < 100 || recent.length < rows.length) break;
  }
  return found;
}

export function normalize(provider, repo, row) {
  if (provider === 'github') return { provider, repo, number: row.number, title: row.title,
    url: row.html_url, source: row.head.ref, target: row.base.ref, headSHA: row.head.sha,
    draft: row.draft, author: row.user?.login, avatarURL: row.user?.avatar_url, createdAt: row.created_at, updatedAt: row.updated_at, merged: !!row.merged_at,
    state: row.state };
  return { provider, repo, number: row.iid, title: row.title, url: row.web_url,
    source: row.source_branch, target: row.target_branch, headSHA: row.sha || row.diff_refs?.head_sha,
    draft: row.draft || row.work_in_progress, author: row.author?.username,
    avatarURL: row.author?.avatar_url, createdAt: row.created_at, updatedAt: row.updated_at,
    merged: row.state === 'merged', state: row.state };
}

// GitLab has not decided yet in these states; the answer arrives without anyone acting.
const gitlabSettling = new Set(['unchecked', 'checking', 'preparing', 'approvals_syncing', 'ci_still_running']);

export async function getRequest(ctx, memberId, provider, repo, number) {
  const path = provider === 'github' ? `/repos/${repo}/pulls/${number}` : `/projects/${enc(repo)}/merge_requests/${number}`;
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  const item = normalize(provider, repo, row);
  item.mergeable = provider === 'github' ? row.mergeable && row.mergeable_state !== 'blocked' && row.mergeable_state !== 'dirty'
    : gitlabSettling.has(row.detailed_merge_status) ? null : row.detailed_merge_status === 'mergeable';
  item.mergeStatus = provider === 'github' ? row.mergeable_state : row.detailed_merge_status;
  item.mergeCommitSHA = row.merge_commit_sha || (provider === 'gitlab' && row.squash_commit_sha) || null;
  item.description = row.body || row.description || '';
  item.baseSHA = provider === 'github' ? row.base?.sha : row.diff_refs?.base_sha;
  return item;
}

// The whole diff, with each provider's field names ironed out. Patches are passed through as sent.
export async function getReview(ctx, memberId, item) {
  const { provider, repo, number } = item;
  if (provider === 'github') {
    const base = `/repos/${repo}`;
    const [files, commits, comparison] = await Promise.all([
      allPages(ctx, memberId, provider, `${base}/pulls/${number}/files`),
      allPages(ctx, memberId, provider, `${base}/pulls/${number}/commits`),
      // The file listing is against the merge base, which the pull request itself does not name.
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `${base}/compare/${item.baseSHA}...${item.headSHA}?per_page=1`),
    ]);
    return { ...item, baseSHA: comparison.merge_base_commit.sha,
      files: files.map(x => ({ path: x.filename, previousPath: x.previous_filename, status: githubStatus[x.status] || 'modified', sha: x.sha,
        patch: x.patch ?? null, additions: x.additions, deletions: x.deletions, truncated: x.patch == null && x.changes > 0 })),
      commits: commits.map(x => ({ sha: x.sha, message: x.commit.message, author: x.author?.login || x.commit.author?.name, date: x.commit.author?.date })) };
  }
  const base = `/projects/${enc(repo)}/merge_requests/${number}`;
  const [files, commits] = await Promise.all([
    allPages(ctx, memberId, provider, `${base}/diffs`),
    allPages(ctx, memberId, provider, `${base}/commits`),
  ]);
  return { ...item,
    files: files.map(x => ({ path: x.new_path, previousPath: x.renamed_file ? x.old_path : undefined,
      status: x.new_file ? 'added' : x.deleted_file ? 'removed' : x.renamed_file ? 'renamed' : 'modified',
      patch: x.diff || null, truncated: !!(x.too_large || x.collapsed) })),
    commits: commits.reverse().map(x => ({ sha: x.id, message: x.message || x.title, author: x.author_name, date: x.created_at })) };
}

const githubStatus = { added: 'added', removed: 'removed', renamed: 'renamed', copied: 'copied' };

export async function getFile(ctx, memberId, provider, repo, path, ref) {
  const url = provider === 'github' ? `/repos/${repo}/contents/${path.split('/').map(enc).join('/')}?ref=${ref}`
    : `/projects/${enc(repo)}/repository/files/${enc(path)}?ref=${ref}`;
  let row;
  try { row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, url); }
  catch (error) { if (error.status === 404) return null; throw error; }
  if (row.encoding !== 'base64') throw new ProviderError('This file is too large to load here. Open it on the provider.', 413);
  return Buffer.from(row.content, 'base64').toString('utf8');
}

const pipelineState = status => ({ success: 'passed', failed: 'failed', canceled: 'failed', manual: 'manual', skipped: 'skipped' })[status] || 'pending';

export async function checks(ctx, memberId, provider, repo, sha) {
  if (provider === 'github') {
    const [status, runs] = await Promise.all([
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/commits/${sha}/status`),
      api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/commits/${sha}/check-runs?per_page=100`),
    ]);
    const entries = [ ...(status.statuses || []).length ? [{ name: 'Commit statuses', state: status.state === 'success' ? 'passed' : status.state === 'pending' ? 'pending' : 'failed' }] : [],
      ...(runs.check_runs || []).map(x => ({ name: x.name, running: x.status === 'in_progress', raw: x.conclusion, state: x.status !== 'completed' ? 'pending' : x.conclusion === 'success' || x.conclusion === 'neutral' || x.conclusion === 'skipped' ? 'passed' : 'failed' })) ];
    return checkSummary(entries);
  }
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/pipelines?sha=${sha}&per_page=20`);
  const pipeline = rows[0];
  if (!pipeline) return { state: 'missing', entries: [] };
  const state = pipelineState(pipeline.status);
  const whole = [{ name: `Pipeline #${pipeline.id}`, state, raw: pipeline.status }];
  if (state !== 'pending') return { state, entries: whole };
  // Only names what is still running; the pipeline itself decides, so failing to read its jobs changes nothing.
  const jobs = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/pipelines/${pipeline.id}/jobs?per_page=100`).catch(() => []);
  const entries = jobs.filter(x => x.status !== 'manual').map(x => ({ name: x.name, running: x.status === 'running',
    state: ['success', 'skipped'].includes(x.status) || (x.status === 'failed' && x.allow_failure) ? 'passed' : ['failed', 'canceled'].includes(x.status) ? 'failed' : 'pending' }));
  return { state, entries: entries.length ? entries : whole };
}

/** The latest GitLab pipelines of a repository, whatever they ran for. */
export async function listPipelines(ctx, memberId, repo) {
  const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', `/projects/${enc(repo)}/pipelines?per_page=15`);
  return rows.map(x => ({ id: x.id, branch: x.ref, request: Number(x.ref.match(/^refs\/merge-requests\/(\d+)\//)?.[1]) || undefined,
    state: pipelineState(x.status), status: x.status, url: x.web_url, createdAt: x.created_at }));
}

async function startPipeline(ctx, memberId, path, body) {
  try { return await api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', path, { method: 'POST', body: JSON.stringify(body) }); }
  catch (error) {
    if (error.status === 403) throw new ProviderError('Your GitLab account may not run pipelines in this repository.', 403);
    throw error;
  }
}

/** Starts a pipeline on the latest commit of a GitLab branch. */
export const runOnBranch = (ctx, memberId, repo, branch) => startPipeline(ctx, memberId, `/projects/${enc(repo)}/pipeline`, { ref: branch });

/** Starts a pipeline on a GitLab request's latest commit. */
export async function runOnRequest(ctx, memberId, repo, number) {
  const at = `/projects/${enc(repo)}`, get = path => api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', at + path);
  const row = await get(`/merge_requests/${number}`);
  if (row.state !== 'opened') throw new ProviderError('The request is no longer open', 409);
  const [last] = await get(`/pipelines?sha=${row.sha}&per_page=1`);
  const onRequest = () => startPipeline(ctx, memberId, `${at}/merge_requests/${number}/pipelines`, {}), onBranch = () => runOnBranch(ctx, memberId, repo, row.source_branch);
  // A project may run its jobs on requests, on branches or on both, so the last pipeline is repeated before the other kind is tried.
  let ways = last && last.source !== 'merge_request_event' ? [onBranch, onRequest] : [onRequest, onBranch];
  // A fork's branch is not in this repository, where another one may share its name.
  if (row.source_project_id !== row.target_project_id) ways = [onRequest];
  for (const run of ways) {
    try { return await run(); }
    catch (error) {
      // 400 is how GitLab says that its rules leave this kind of pipeline without jobs.
      if (error.status !== 400 || run === ways.at(-1)) throw error;
    }
  }
}

/** Whether checks normally run here: on a 'request' into the branch, or on a 'push' to it. Unsure means yes. */
export async function usesChecks(ctx, memberId, provider, repo, branch, on) {
  const get = path => api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  try {
    if (provider === 'gitlab') {
      if (on === 'push') return (await get(`/projects/${enc(repo)}/pipelines?ref=${enc(branch)}&per_page=1`)).length > 0;
      // Pipelines on some other branch prove nothing: ask whether the last requests merged into this one had any.
      const merged = await get(`/projects/${enc(repo)}/merge_requests?state=merged&target_branch=${enc(branch)}&order_by=updated_at&per_page=5`);
      if (!merged.length) return true;
      const found = await Promise.all(merged.map(x => get(`/projects/${enc(repo)}/pipelines?sha=${x.sha}&per_page=1`)));
      return found.some(rows => rows.length > 0);
    }
    const at = `/repos/${repo}/commits/${enc(branch)}`;
    const [runs, checkRuns, status] = await Promise.all([
      get(`/repos/${repo}/actions/runs?event=${on === 'push' ? `push&branch=${enc(branch)}` : 'pull_request'}&per_page=1`),
      get(`${at}/check-runs?per_page=100`), get(`${at}/status`)]);
    // Other services, such as Vercel, check requests and branches alike.
    return runs.total_count > 0 || checkRuns.check_runs.some(x => x.app?.slug !== 'github-actions') || status.statuses.length > 0;
  } catch (error) {
    if (error.status && error.status < 500 && error.status !== 401) return true;
    throw error;
  }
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

/** Branches whose name contains the search, the latest work first, as many as a menu can show. */
export async function searchBranches(ctx, memberId, provider, repo, search) {
  if (provider === 'gitlab') {
    const rows = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/repository/branches?search=${enc(search)}&sort=updated_desc&per_page=50`);
    return rows.map(x => x.name);
  }
  // GitHub's REST API can only match the start of a branch name.
  const [owner, name] = repo.split('/');
  const { data } = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, '/graphql', { method: 'POST', body: JSON.stringify({
    query: 'query($owner:String!,$name:String!,$search:String!){repository(owner:$owner,name:$name){refs(refPrefix:"refs/heads/",query:$search,first:100){nodes{name target{... on Commit{committedDate}}}}}}',
    variables: { owner, name, search } }) });
  if (!data?.repository) throw new ProviderError('GitHub could not list the branches of this repository.', 404);
  // shortcut: GitHub cannot sort branches by date, so only the first 100 matches are. Searching narrows a larger repository.
  return data.repository.refs.nodes.sort((a, b) => b.target.committedDate.localeCompare(a.target.committedDate)).map(x => x.name);
}

export async function defaultBranch(ctx, memberId, provider, repo) {
  return (await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, provider === 'github' ? `/repos/${repo}` : `/projects/${enc(repo)}`)).default_branch;
}

export async function compareBranches(ctx, memberId, provider, repo, base, head) {
  if (provider === 'github') {
    const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}/compare/${enc(base)}...${enc(head)}`);
    return { commits: (row.commits || []).map(x => ({ sha: x.sha, title: x.commit.message.split('\n')[0], message: x.commit.message })), aheadBy: row.ahead_by };
  }
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/projects/${enc(repo)}/repository/compare?from=${enc(base)}&to=${enc(head)}`);
  return { commits: (row.commits || []).map(x => ({ sha: x.id, title: x.title, message: x.message })), aheadBy: (row.commits || []).length };
}

export async function mergeRequest(ctx, memberId, item, sha) {
  const { provider, repo, number } = item;
  if (provider === 'github') {
    const allowed = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, `/repos/${repo}`);
    const method = allowed.allow_merge_commit !== false ? 'merge' : allowed.allow_squash_merge !== false ? 'squash' : 'rebase';
    return api(ctx.db, ctx.cipher, ctx.config, memberId, provider,
      `/repos/${repo}/pulls/${number}/merge`, { method: 'PUT', body: JSON.stringify({ sha, merge_method: method }) });
  }
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider,
    `/projects/${enc(repo)}/merge_requests/${number}/merge`, { method: 'PUT', body: JSON.stringify({ sha, should_remove_source_branch: false }) });
  // `row.sha` is the source head. It is only what landed on the target after a fast-forward.
  return { sha: row.merge_commit_sha || row.squash_commit_sha || row.sha };
}

export async function setRequestOpen(ctx, memberId, provider, repo, number, open) {
  const [path, body] = provider === 'github'
    ? [`/repos/${repo}/pulls/${number}`, { method: 'PATCH', body: JSON.stringify({ state: open ? 'open' : 'closed' }) }]
    : [`/projects/${enc(repo)}/merge_requests/${number}`, { method: 'PUT', body: JSON.stringify({ state_event: open ? 'reopen' : 'close' }) }];
  return normalize(provider, repo, await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path, body));
}

/** Takes a request out of draft. */
export async function markReady(ctx, memberId, provider, repo, number) {
  const path = provider === 'github' ? `/repos/${repo}/pulls/${number}` : `/projects/${enc(repo)}/merge_requests/${number}`;
  const row = await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path);
  // GitHub's REST API cannot do this.
  if (provider === 'github') return graphql(ctx, memberId, 'mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}', { id: row.node_id });
  // On GitLab the title makes it a draft, in any of these ways and more than once.
  const title = row.title.replace(/^(?:(?:draft:|\[draft\]|\(draft\))\s*)+/i, '');
  return api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path, { method: 'PUT', body: JSON.stringify({ title }) });
}

export async function findPromotion(ctx, memberId, run) {
  const rows = await listRequests(ctx, memberId, run.provider, run.repo);
  return rows.find(x => x.source === run.target && x.target === run.promote_to && x.title.includes(`[better-pr ${run.id}]`)) || null;
}

export async function createPromotion(ctx, memberId, run) {
  return createRequest(ctx, memberId, run.provider, run.repo, { from: run.target, to: run.promote_to,
    title: `Merge ${run.target} into ${run.promote_to} [better-pr ${run.id}]`, description: 'Started from better-pr.' });
}

export async function createRequest(ctx, memberId, provider, repo, { from, to, title, description, draft = false }) {
  // GitLab has no draft field: the title says it.
  const body = provider === 'github' ? { title, head: from, base: to, body: description, draft }
    : { title: draft ? `Draft: ${title}` : title, source_branch: from, target_branch: to, description };
  const path = provider === 'github' ? `/repos/${repo}/pulls` : `/projects/${enc(repo)}/merge_requests`;
  return normalize(provider, repo, await api(ctx.db, ctx.cipher, ctx.config, memberId, provider, path, { method: 'POST', body: JSON.stringify(body) }));
}
