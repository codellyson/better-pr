import { allPages, api, getRequest, ProviderError } from './providers.js';

// Comments and approvals on one request, in the shape the review page draws (`ReviewData` in client/core).
// Comment ids are the provider's own. A negative one is the other kind of comment, which has its own numbering
// and endpoints: an unpublished draft on GitLab, a comment on the conversation rather than a line on GitHub.

const enc = encodeURIComponent;
const send = (method, body) => ({ method, ...(body ? { body: JSON.stringify(body) } : {}) });

export function getDiscussion(ctx, memberId, provider, repo, number) {
  return (provider === 'github' ? readGitHub : readGitLab)(ctx, memberId, repo, number);
}

/** One change by this person: comment, reply, edit, delete, resolve, submit or discard. */
export function changeDiscussion(ctx, memberId, provider, repo, number, change) {
  return (provider === 'github' ? writeGitHub : writeGitLab)(ctx, memberId, repo, number, change);
}

const gitlabPerson = user => user ? { login: user.username, avatarUrl: user.avatar_url || undefined } : undefined;

async function readGitLab(ctx, memberId, repo, number) {
  const get = path => allPages(ctx, memberId, 'gitlab', base + path), base = `/projects/${enc(repo)}/merge_requests/${number}`;
  const [item, discussions, drafts, approvals] = await Promise.all([getRequest(ctx, memberId, 'gitlab', repo, number),
    get('/discussions'), get('/draft_notes'), api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', `${base}/approvals`)]);
  const me = ctx.db.prepare("SELECT login FROM identities WHERE member_id=? AND provider='gitlab'").get(memberId).login;
  // GitLab moves a comment along with its line, and leaves its position behind on an old commit once the line is gone.
  const place = at => ({ path: at?.new_path || at?.old_path || '', side: at && at.new_line == null ? 'deletions' : 'additions',
    line: at?.new_line ?? at?.old_line ?? undefined, outdated: !!at && at.head_sha !== item.headSHA });
  const threads = discussions.flatMap(({ id, notes }) => {
    const said = notes.filter(x => !x.system);
    if (!said.length) return [];
    const open = said.filter(x => x.resolvable);
    return [{ rootId: said[0].id, ...place(said[0].position), pending: false,
      ...(open.length ? { resolved: open.every(x => x.resolved), threadId: id } : {}),
      comments: said.map(x => ({ id: x.id, author: gitlabPerson(x.author), body: x.body, createdAt: x.created_at, pending: false })) }];
  });
  for (const draft of drafts) threads.push({ rootId: -draft.id, ...place(draft.position), pending: true,
    comments: [{ id: -draft.id, author: { login: me }, body: draft.note, createdAt: draft.created_at || new Date().toISOString(), pending: true }] });
  return { threads, summaries: approvals.approved_by.map(({ user, approved_at }) => ({ id: user.id, author: gitlabPerson(user), state: 'approved', body: '', submittedAt: approved_at })),
    ...(drafts.length ? { pendingReview: { id: 1, nodeId: 'drafts', body: '' } } : {}) };
}

/** The line numbers GitLab wants for a line: an unchanged one has to be named on both sides. */
export function gitlabLine(patch, side, line) {
  let before = 1, after = 1;
  const wanted = (b, a) => (side === 'additions' ? a : b) === line;
  const unchanged = () => side === 'additions' ? { old_line: line - after + before, new_line: line } : { old_line: line, new_line: line - before + after };
  for (const text of (patch || '').split('\n')) {
    const hunk = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (hunk) {
      if (line < Number(hunk[side === 'additions' ? 2 : 1])) return unchanged();
      before = Number(hunk[1]); after = Number(hunk[2]);
    } else if (text[0] === '+') {
      if (side === 'additions' && after === line) return { new_line: line };
      after++;
    } else if (text[0] === '-') {
      if (side === 'deletions' && before === line) return { old_line: line };
      before++;
    } else if (text[0] === ' ') {
      if (wanted(before, after)) return unchanged();
      before++; after++;
    }
  }
  return unchanged();
}

async function writeGitLab(ctx, memberId, repo, number, change) {
  const base = `/projects/${enc(repo)}/merge_requests/${number}`;
  const call = (path, options) => api(ctx.db, ctx.cipher, ctx.config, memberId, 'gitlab', base + path, options);
  const { action, body } = change;
  if (action === 'comment') {
    const { path, side, line } = change.target;
    const [{ diff_refs: refs }, files] = await Promise.all([call(''), allPages(ctx, memberId, 'gitlab', `${base}/diffs`)]);
    if (refs.head_sha !== change.headSHA) throw new ProviderError('New commits arrived. Refresh, then comment again.', 409);
    const file = files.find(x => x.new_path === path);
    if (!file) throw new ProviderError('This file is not part of the request any more. Refresh and try again.', 409);
    // shortcut: a comment on several lines sits on the last one; GitLab needs line codes to hold a range.
    const position = { position_type: 'text', base_sha: refs.base_sha, start_sha: refs.start_sha, head_sha: refs.head_sha,
      old_path: file.old_path, new_path: file.new_path, ...gitlabLine(file.diff, side, line) };
    return change.draft ? call('/draft_notes', send('POST', { note: body, position })) : call('/discussions', send('POST', { body, position }));
  }
  if (action === 'reply') {
    const thread = (await allPages(ctx, memberId, 'gitlab', `${base}/discussions`)).find(x => x.notes.some(note => note.id === change.id));
    if (!thread) throw new ProviderError('This comment was deleted.', 404);
    return call(`/discussions/${thread.id}/notes`, send('POST', { body }));
  }
  if (action === 'edit') return change.id < 0 ? call(`/draft_notes/${-change.id}`, send('PUT', { note: body })) : call(`/notes/${change.id}`, send('PUT', { body }));
  if (action === 'delete') return change.id < 0 ? call(`/draft_notes/${-change.id}`, send('DELETE')) : call(`/notes/${change.id}`, send('DELETE'));
  if (action === 'resolve') return call(`/discussions/${enc(change.threadId)}`, send('PUT', { resolved: true }));
  if (action === 'discard') {
    for (const draft of await allPages(ctx, memberId, 'gitlab', `${base}/draft_notes`)) await call(`/draft_notes/${draft.id}`, send('DELETE'));
    return;
  }
  if (change.verdict === 'REQUEST_CHANGES') throw new ProviderError('GitLab requests changes on its own page only. Leave a comment instead.', 400);
  // Approving comes first: it is the part GitLab can refuse, and then nothing has been posted yet.
  if (change.verdict === 'APPROVE') {
    // GitLab refuses with a 401, which would look like a dead sign-in, so ask before trying.
    const approvals = await call('/approvals');
    if (!approvals.user_has_approved) {
      if (!approvals.user_can_approve) throw new ProviderError('GitLab does not let you approve this request.', 403);
      await call('/approve', send('POST', { sha: change.headSHA }));
    }
  }
  if (change.pendingId) await call('/draft_notes/bulk_publish', send('POST'));
  if (body) await call('/notes', send('POST', { body }));
}

const githubPerson = user => user ? { login: user.login, avatarUrl: user.avatar_url } : undefined;
const githubSide = side => side === 'LEFT' ? 'deletions' : 'additions';
const toGithubSide = side => side === 'deletions' ? 'LEFT' : 'RIGHT';
const VERDICTS = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes_requested', COMMENTED: 'commented', DISMISSED: 'dismissed' };

// GraphQL answers 200 whatever happened, and only its errors say so.
async function graphql(ctx, memberId, query, variables) {
  const { data, errors } = await api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', '/graphql', send('POST', { query, variables }));
  if (errors?.length) throw new ProviderError(errors[0].message, errors[0].type === 'FORBIDDEN' ? 403 : 502);
  return data;
}

async function readGitHub(ctx, memberId, repo, number) {
  const get = path => allPages(ctx, memberId, 'github', `/repos/${repo}${path}`);
  const [owner, name] = repo.split('/');
  const [comments, reviews, conversation, resolutions] = await Promise.all([get(`/pulls/${number}/comments`), get(`/pulls/${number}/reviews`), get(`/issues/${number}/comments`),
    // shortcut: whether a thread is resolved is only known for the first 100 threads.
    graphql(ctx, memberId, 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){reviewThreads(first:100){nodes{id isResolved comments(first:1){nodes{fullDatabaseId}}}}}}}',
      { owner, name, number }).catch(() => null)]);
  const pending = reviews.find(x => x.state === 'PENDING');
  const drafts = pending ? await get(`/pulls/${number}/reviews/${pending.id}/comments`) : [];
  const resolved = new Map((resolutions?.repository?.pullRequest?.reviewThreads.nodes || []).map(x => [Number(x.comments.nodes[0]?.fullDatabaseId), x]));
  const threads = new Map();
  const add = (x, isDraft) => {
    const rootId = x.in_reply_to_id ?? x.id, known = resolved.get(rootId);
    if (!threads.has(rootId)) threads.set(rootId, { rootId, path: x.path, side: githubSide(x.side), line: x.line ?? undefined,
      ...(x.start_line ? { startLine: x.start_line, startSide: githubSide(x.start_side) } : {}),
      // A draft on GitHub carries no line until it is sent, so it is listed apart like an outdated one.
      outdated: x.line == null, pending: isDraft, ...(known ? { resolved: known.isResolved, threadId: known.id } : {}), comments: [] });
    threads.get(rootId).comments.push({ id: x.id, author: githubPerson(x.user), body: x.body, createdAt: x.created_at, url: x.html_url, pending: isDraft });
  };
  for (const x of comments) add(x, false);
  for (const x of drafts) add(x, true);
  return { threads: [...threads.values(), ...conversation.map(x => ({ rootId: -x.id, path: '', side: 'additions', outdated: false, pending: false,
      comments: [{ id: -x.id, author: githubPerson(x.user), body: x.body, createdAt: x.created_at, url: x.html_url, pending: false }] }))],
    // An empty COMMENTED review is only the wrapper GitHub puts around line comments.
    summaries: reviews.filter(x => VERDICTS[x.state] && !(x.state === 'COMMENTED' && !x.body)).map(x => ({ id: x.id, author: githubPerson(x.user), state: VERDICTS[x.state], body: x.body || '', submittedAt: x.submitted_at, url: x.html_url })),
    ...(pending ? { pendingReview: { id: pending.id, nodeId: pending.node_id, body: pending.body || '' } } : {}) };
}

async function writeGitHub(ctx, memberId, repo, number, change) {
  const call = (path, options) => api(ctx.db, ctx.cipher, ctx.config, memberId, 'github', `/repos/${repo}${path}`, options);
  const pull = `/pulls/${number}`, { action, body } = change;
  if (action === 'comment') {
    const { path, line, startLine } = change.target, side = toGithubSide(change.target.side), startSide = toGithubSide(change.target.startSide ?? change.target.side);
    if (change.draft && change.pendingNodeId) return graphql(ctx, memberId, 'mutation($review:ID!,$path:String!,$body:String!,$line:Int!,$side:DiffSide!,$startLine:Int,$startSide:DiffSide){addPullRequestReviewThread(input:{pullRequestReviewId:$review,path:$path,body:$body,line:$line,side:$side,startLine:$startLine,startSide:$startSide}){thread{id}}}',
      { review: change.pendingNodeId, path, body, line, side, ...(startLine ? { startLine, startSide } : {}) });
    const comment = { path, body, line, side, ...(startLine ? { start_line: startLine, start_side: startSide } : {}) };
    return change.draft ? call(`${pull}/reviews`, send('POST', { commit_id: change.headSHA, comments: [comment] }))
      : call(`${pull}/comments`, send('POST', { commit_id: change.headSHA, ...comment }));
  }
  if (action === 'reply') return change.id < 0 ? call(`/issues/${number}/comments`, send('POST', { body })) : call(`${pull}/comments/${change.id}/replies`, send('POST', { body }));
  const comment = `/${change.id < 0 ? 'issues' : 'pulls'}/comments/${Math.abs(change.id)}`;
  if (action === 'edit') return call(comment, send('PATCH', { body }));
  if (action === 'delete') return call(comment, send('DELETE'));
  if (action === 'resolve') return graphql(ctx, memberId, 'mutation($thread:ID!){resolveReviewThread(input:{threadId:$thread}){thread{id}}}', { thread: change.threadId });
  if (action === 'discard') return call(`${pull}/reviews/${change.pendingId}`, send('DELETE'));
  return change.pendingId ? call(`${pull}/reviews/${change.pendingId}/events`, send('POST', { event: change.verdict, body }))
    : call(`${pull}/reviews`, send('POST', { event: change.verdict, body, commit_id: change.headSHA }));
}
