import { createServer } from 'node:http';

const sha = n => String(n).repeat(40).slice(0, 40);

// A GitLab that keeps just enough state to sign in, review one request, merge it and run pipelines.
// `request` overrides the default request: { title, description, target, files, commits }.
// `access` is each person's GitLab role on team/app: 30 may merge, 20 may read, 0 is a stranger.
export const PEOPLE = [{ id: 7, username: 'ada', name: 'Ada', access: 30 }, { id: 8, username: 'sam', name: 'Sam', access: 30 },
  { id: 9, username: 'zoe', name: 'Zoe', access: 0 }];

// With `consent`, signing in shows a page to pick a person or cancel, instead of approving at once.
export async function startFakeGitLab({ port = 0, pipelineMs = 0, request = {}, consent = false } = {}) {
  const user = PEOPLE[0];
  const state = {
    person: user, people: structuredClone(PEOPLE), sessions: new Map(), refreshes: 0,
    merged: false, branches: { dev: sha('d'), prd: sha('e'), main: sha('d'), 'release/1.0': sha('e'), 'feat/coupons': sha('5') }, pipelines: { [sha('a')]: -Infinity, [sha('d')]: -Infinity },
    head: sha('a'), title: request.title || 'Fix cart totals', tokens: 0, mergeStatus: request.mergeStatus || 'mergeable', pipelineStatus: request.pipelineStatus, started: [], byHand: [],
    discussions: request.discussions || [], drafts: [], approvals: [], notes: 100,
    files: request.files || [
      { old_path: 'src/cart.js', new_path: 'src/cart.js', diff: '@@ -1,2 +1,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n' },
      { old_path: 'test/cart.test.js', new_path: 'test/cart.test.js', new_file: true, diff: '@@ -0,0 +1 @@\n+test();\n' },
      { old_path: 'docs/old.md', new_path: 'docs/cart.md', renamed_file: true, diff: '' },
      { old_path: 'package-lock.json', new_path: 'package-lock.json', diff: '', too_large: true },
    ],
  };
  const target = request.target || 'dev', codes = new Map();
  // Like GitLab: each refresh token works once, and using it again is refused.
  const grant = person => {
    const n = ++state.tokens;
    state.sessions.set(`token-${n}`, person); state.sessions.set(`refresh-${n}`, person);
    return { access_token: `token-${n}`, refresh_token: `refresh-${n}`, expires_in: 7200 };
  };
  const row = () => ({ iid: 12, title: state.title, description: request.description ?? 'Totals ignored the discount.',
    web_url: `${url}/team/app/-/merge_requests/12`, source_branch: 'fix/cart', target_branch: target, source_project_id: state.fork ? 5 : 1, target_project_id: 1, sha: state.head,
    diff_refs: { base_sha: sha('b'), head_sha: state.head, start_sha: sha('d') }, draft: /^(draft:|\[draft\]|\(draft\))/i.test(state.title),
    author: { username: user.username, avatar_url: null }, created_at: '2026-12-15T09:00:00Z', updated_at: state.touched || '2026-12-16T09:00:00Z',
    state: state.merged ? 'merged' : state.closed ? 'closed' : 'opened', detailed_merge_status: state.merged ? 'not_open' : state.mergeStatus,
    merge_commit_sha: state.merged ? sha('c') : null, squash_commit_sha: null });

  // The request better-pr opens from the target into a second branch.
  const promotionRow = () => ({ ...row(), iid: 13, title: state.promotion.title, description: state.promotion.description, draft: state.promotion.title.startsWith('Draft: '), web_url: `${url}/team/app/-/merge_requests/13`, source_branch: state.promotion.from, target_branch: state.promotion.to,
    sha: state.branches[state.promotion.from], state: state.promotion.merged ? 'merged' : 'opened', detailed_merge_status: state.promotion.merged ? 'not_open' : 'mergeable',
    merge_commit_sha: state.promotion.merged ? sha('9') : null });

  const server = createServer(async (req, res) => {
    const at = new URL(req.url, 'http://localhost'), path = at.pathname;
    let body = ''; for await (const part of req) body += part;
    const send = (value, status = 200, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(value)); };
    const paged = rows => {
      const size = Number(at.searchParams.get('per_page')), page = Number(at.searchParams.get('page'));
      send(rows.slice((page - 1) * size, page * size), 200, { 'x-next-page': page * size < rows.length ? String(page + 1) : '' });
    };
    if (path === '/oauth/authorize') {
      const back = new URL(at.searchParams.get('redirect_uri')), as = at.searchParams.get('as');
      back.searchParams.set('state', at.searchParams.get('state'));
      if (consent && !as) {
        const link = who => { const to = new URL(at); to.searchParams.set('as', who); return `${to.pathname}${to.search}`.replaceAll('&', '&amp;'); };
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><title>Pretend GitLab</title><style>body{font:16px/1.8 system-ui;max-width:24rem;margin:15vh auto}</style>
          <h1>Pretend GitLab</h1><p>better-pr wants to use your account.</p>${state.people.map(p => `<p><a href="${link(p.username)}">Authorize as ${p.name}</a>${p.access ? '' : ' (no access to team/app)'}</p>`).join('')}
          <p><a href="${link('nobody')}">Cancel</a></p>`);
      }
      if (as === 'nobody' || state.deny) back.searchParams.set('error', 'access_denied');
      else {
        const code = `code-${codes.size}`; codes.set(code, as || state.person.username);
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { Location: back.href }); return res.end();
    }
    // While the person is away: a teammate opens a request, and comments on and approves theirs.
    if (path === '/nudge') {
      const now = state.touched = new Date().toISOString(), by = { username: 'sam', avatar_url: null };
      state.others = [...(state.others || []), { ...row(), state: 'opened', iid: 20 + (state.others?.length || 0), title: ['Show the coupon on receipts', 'Stop charging delivery twice when a shopper edits the address after paying with a saved card', 'Round totals'][(state.others?.length || 0) % 3], draft: state.others?.length === 2, source_branch: 'feat/receipt-coupon', author: by, created_at: now }];
      state.discussions.push({ id: `d${++state.notes}`, individual_note: true, notes: [{ id: ++state.notes, type: null, body: 'Does this cover gift cards?', author: by, created_at: now, system: false, resolvable: false }] });
      if (!state.approvals.some(x => x.id === 8)) state.approvals.push({ id: 8, username: 'sam', at: now });
      return send({ nudged: now });
    }
    if (path === '/expire') { state.sessions.clear(); return send({ expired: true }); }
    if (path === '/oauth/token') {
      if (state.down) return send({ error: 'server_error' }, 503);
      const form = new URLSearchParams(body), refresh = form.get('refresh_token');
      if (refresh) state.refreshes++;
      const username = refresh ? state.sessions.get(refresh) : codes.get(form.get('code'));
      state.sessions.delete(refresh); codes.delete(form.get('code'));
      return username ? send(grant(username)) : send({ error: 'invalid_grant' }, 400);
    }
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    const me = token.startsWith('token-') && state.people.find(p => p.username === state.sessions.get(token));
    if (!me) return send({ message: '401 Unauthorized' }, 401);

    if (state.refuse?.length) return send({ message: 'Try later' }, state.refuse.shift());
    const api = path.replace('/api/v4', ''), mr = '/projects/team%2Fapp/merge_requests';
    if (api === '/user') return send(me);
    if (path.includes('team%2Fapp') && !me.access) return send({ message: '404 Project Not Found' }, 404);
    // Active projects: two in groups, one in a person's own namespace, which is not a team's. Groups only count once asked for.
    const kind = state.teamRepos ? 'group' : 'unknown';
    if (api === '/projects' && at.searchParams.has('last_activity_after')) return send(!me.access ? [] : [
      { id: 1, path_with_namespace: 'team/app', namespace: { kind } }, { id: 2, path_with_namespace: 'team/site', namespace: { kind } },
      { id: 3, path_with_namespace: `${me.username}/notes`, namespace: { kind: 'user' } }]);
    // The signed-in person's own pushes, everywhere.
    if (api === '/events') return send([['feat/coupons', 1], ['dev', 1], ['fix/gone', 1], ['notes-draft', 3]].filter(() => me.username === 'ada')
      .map(([ref, project_id]) => ({ project_id, author_username: 'ada', push_data: { ref, ref_type: 'branch' } })));
    if (api === '/groups/team/merge_requests' && state.busy) return send({ message: '429 Too Many Requests' }, 429);
    if (api === '/groups/team/merge_requests') { state.groupReads = (state.groupReads || 0) + 1;
      return send(!me.access ? [] : [row(), ...(state.others || []), ...(state.promotion ? [promotionRow()] : [])].filter(r => r.state === 'opened').map(r => ({ ...r, references: { full: `team/app!${r.iid}` } }))); }
    if (api === '/projects') return send(!me.access ? [] : [{ path_with_namespace: 'team/app', visibility: 'private', last_activity_at: '2026-12-16T09:00:00Z' },
      { path_with_namespace: 'team/site', visibility: 'private', last_activity_at: '2026-12-01T09:00:00Z' }]);
    // A second repository with nothing open, so there is more than one to pick between.
    if (api === '/projects/team%2Fsite') return send({ id: 2, default_branch: 'main', permissions: { project_access: null, group_access: { access_level: me.access } } });
    if (path.includes('team%2Fsite')) return send([]);
    if (api === '/projects/team%2Fapp') return send({ id: 1, default_branch: target, permissions: { project_access: null, group_access: { access_level: me.access } } });
    if (api === mr && req.method === 'POST') { const input = JSON.parse(body); if (state.promotion && !state.promotion.merged) return send({ message: ['Another open merge request already exists for this source branch: !13'] }, 409); state.promotion = { title: input.title, from: input.source_branch, to: input.target_branch, description: input.description, merged: false }; if (!state.noChecks) state.pipelines[state.branches[input.source_branch]] ??= Date.now(); return send(promotionRow(), 201); }
    // An earlier request into the target, whose commit had a pipeline unless only branches run them.
    if (api === mr && at.searchParams.get('state') === 'merged') return send([{ iid: 11, sha: sha('7'), target_branch: target }]);
    if (api === mr && at.searchParams.get('state') === 'all') return send([row(), ...(state.promotion ? [promotionRow()] : [])]);
    if (api === mr) return send([row(), ...(state.promotion ? [promotionRow()] : [])].filter(r => r.state === 'opened'));
    if (api === `${mr}/13` && state.promotion) return send(promotionRow());
    if (api === `${mr}/13/merge` && req.method === 'PUT' && state.promotion) {
      if (JSON.parse(body).sha !== state.branches[state.promotion.from]) return send({ message: 'SHA does not match HEAD of source branch' }, 409);
      state.promotion.merged = true; state.branches[state.promotion.to] = sha('9'); state.pipelines[sha('9')] = Date.now();
      return send(promotionRow());
    }
    if (api === `${mr}/12` && req.method === 'PUT') { const change = JSON.parse(body); if (change.title) state.title = change.title; if (change.state_event) state.closed = change.state_event === 'close'; return send(row()); }
    if (api === `${mr}/12`) return send(row());
    if (api === `${mr}/13/diffs`) return paged(state.files);
    if (api === `${mr}/13/commits`) return paged([{ id: state.branches[state.promotion.from], title: state.promotion.title, message: state.promotion.title, author_name: 'Ada', created_at: '2026-12-15T09:00:00Z' }]);
    const said = (note, at, extra = {}) => ({ id: ++state.notes, type: at ? 'DiffNote' : null, body: note, author: { username: me.username, avatar_url: null }, created_at: new Date().toISOString(),
      system: false, resolvable: false, ...(at ? { resolvable: true, resolved: false, position: at } : {}), ...extra });
    if (api === `${mr}/12/discussions` && req.method === 'POST') { const x = JSON.parse(body); state.discussions.push({ id: `d${++state.notes}`, notes: [said(x.body, x.position)] }); return send({}, 201); }
    if (api === `${mr}/12/discussions`) return paged(state.discussions);
    const thread = api.startsWith(`${mr}/12/discussions/`) && state.discussions.find(x => x.id === api.split('/')[6]);
    if (thread && req.method === 'POST') { thread.notes.push(said(JSON.parse(body).body)); return send({}, 201); }
    if (thread && req.method === 'PUT') { for (const x of thread.notes) if (x.resolvable) x.resolved = JSON.parse(body).resolved; return send(thread); }
    if (api === `${mr}/12/notes`) { state.discussions.push({ id: `d${++state.notes}`, individual_note: true, notes: [said(JSON.parse(body).body)] }); return send({}, 201); }
    const note = api.startsWith(`${mr}/12/notes/`) && Number(api.split('/').at(-1));
    if (note && req.method === 'DELETE') { for (const x of state.discussions) x.notes = x.notes.filter(n => n.id !== note); state.discussions = state.discussions.filter(x => x.notes.length); return send(null); }
    if (note) { state.discussions.flatMap(x => x.notes).find(n => n.id === note).body = JSON.parse(body).body; return send({}); }
    if (api === `${mr}/12/draft_notes` && req.method === 'POST') { const x = JSON.parse(body); state.drafts.push({ id: ++state.notes, by: me.username, ...x }); return send({}, 201); }
    if (api === `${mr}/12/draft_notes`) return paged(state.drafts.filter(x => x.by === me.username));
    if (api === `${mr}/12/draft_notes/bulk_publish`) { for (const x of state.drafts) state.discussions.push({ id: `d${++state.notes}`, notes: [said(x.note, x.position)] }); state.drafts = []; return send(null); }
    const draft = api.startsWith(`${mr}/12/draft_notes/`) && Number(api.split('/').at(-1));
    if (draft && req.method === 'DELETE') { state.drafts = state.drafts.filter(x => x.id !== draft); return send(null); }
    if (draft) { state.drafts.find(x => x.id === draft).note = JSON.parse(body).note; return send({}); }
    // Like GitLab: approving when it is not allowed, or twice, is a 401.
    if (api === `${mr}/12/approvals`) return send({ approved_by: state.approvals.map(x => ({ user: { id: x.id, username: x.username, avatar_url: null }, approved_at: x.at })),
      user_has_approved: state.approvals.some(x => x.id === me.id), user_can_approve: me.access >= 30 && !state.approvals.some(x => x.id === me.id) });
    if (api === `${mr}/12/approve`) {
      if (me.access < 30 || state.approvals.some(x => x.id === me.id)) return send({ message: '401 Unauthorized' }, 401);
      if (JSON.parse(body).sha !== state.head) return send({ message: 'SHA does not match HEAD of source branch' }, 409);
      state.approvals.push({ id: me.id, username: me.username, at: new Date().toISOString() }); return send({}, 201);
    }
    if (api === `${mr}/12/diffs`) return paged(state.files);
    if (api === `${mr}/12/commits`) return paged(request.commits || [{ id: state.head, title: 'Fix totals', message: 'Fix totals\n', author_name: 'Ada', created_at: '2026-12-15T09:00:00Z' }]);
    if (api === `${mr}/12/merge` && state.refuseMerge?.length) return send({ message: 'Method Not Allowed' }, state.refuseMerge.shift());
    if (api === `${mr}/12/merge` && req.method === 'PUT') {
      if (JSON.parse(body).sha !== state.head) return send({ message: 'SHA does not match HEAD of source branch' }, 409);
      state.merged = true; state.branches[target] = sha('c'); state.pipelines[sha('c')] = Date.now();
      return send(row());
    }
    if (api === '/projects/team%2Fapp/repository/branches') return send(Object.keys(state.branches).filter(name => name.includes(at.searchParams.get('search') || '')).map(name => ({ name, default: name === target, protected: ['dev', 'prd', 'main'].includes(name), merged: false, commit: { id: state.branches[name], title: 'Add coupon codes', committed_date: new Date().toISOString() } })));
    if (api === '/projects/team%2Fapp/events') return send([['ada', 'feat/coupons'], ['ada', 'dev'], ['ada', 'fix/gone'], ['sam', 'release/1.0']].map(([author_username, ref]) => ({ author_username, push_data: { ref, ref_type: 'branch' } })));
    const branch = api.match(/^\/projects\/team%2Fapp\/repository\/branches\/([^/]+)$/);
    if (branch && state.branches[decodeURIComponent(branch[1])]) return send({ commit: { id: state.branches[decodeURIComponent(branch[1])] } });
    const jobs = api.match(/pipelines\/(\d+)\/jobs$/);
    if (jobs) {
      const part = (Date.now() - Math.max(...Object.values(state.pipelines))) / pipelineMs;
      return send([['lint', 0.2], ['build', 0.45], ['unit tests', 0.7], ['e2e', 1]].map(([name, end], i, all) => ({ name, status: part >= end ? 'success' : i && part < all[i - 1][1] ? 'created' : 'running' })));
    }
    // Like GitLab: a pipeline that the rules leave without jobs is refused, with the reason under `base`.
    const starts = api === `${mr}/12/pipelines` ? 'merge_request_event' : api === '/projects/team%2Fapp/pipeline' ? 'api' : null;
    if (starts && req.method === 'POST') {
      if (me.access < 30) return send({ message: '403 Forbidden' }, 403);
      if (state.noChecks || (starts === 'api' ? state.requestChecksOnly : state.pushChecksOnly)) return send({ message: { base: ['The rules configuration prevented any jobs from being added to the pipeline.'] } }, 400);
      const ref = starts === 'api' ? JSON.parse(body).ref : 'request';
      if (starts === 'api' && ref !== 'fix/cart' && !state.branches[ref]) return send({ message: { base: ['Reference not found'] } }, 400);
      state.started.push(ref); state.byHand.unshift({ id: 901 + state.byHand.length, ref: starts === 'api' ? ref : 'refs/merge-requests/12/head', at: Date.now() });
      if (state.branches[ref]) return send({ id: 901, status: 'created', source: starts }, 201);
      state.pipelineStatus = undefined; state.mergeStatus = 'mergeable';
      state.pipelineSource = starts; state.pipelines[state.head] = Date.now();
      return send({ id: 901, status: 'created', source: starts }, 201);
    }
    if (api === '/projects/team%2Fapp/pipelines') {
      if (!at.searchParams.has('sha')) {
        const rows = state.noChecks ? [] : [{ id: 1, ref: 'tmp/experiment' }, ...(state.pushChecksOnly ? [] : [{ id: 3, ref: 'fix/cart' }]), ...(state.requestChecksOnly ? [] : [{ id: 2, ref: target }])];
        const shown = [...state.byHand.map(x => ({ id: x.id, ref: x.ref, created_at: new Date(x.at).toISOString(), status: Date.now() - x.at >= pipelineMs ? 'success' : 'running' })), ...rows]
          .map(x => ({ status: 'success', created_at: '2026-12-16T09:00:00Z', web_url: `${url}/team/app/-/pipelines/${x.id}`, ...x }));
        return send(shown.filter(x => !at.searchParams.has('ref') || x.ref === at.searchParams.get('ref')));
      }
      if (at.searchParams.get('sha') === sha('7')) return send(state.noChecks || state.pushChecksOnly ? [] : [{ id: 800, status: 'success' }]);
      const started = state.noChecks || (state.requestChecksOnly && at.searchParams.get('sha') === sha('c')) ? undefined : state.pipelines[at.searchParams.get('sha')];
      return send(started === undefined ? [] : [{ id: 900, source: state.pipelineSource || 'push', status: state.pipelineStatus || (Date.now() - started >= pipelineMs ? 'success' : 'running') }]);
    }
    if (api === '/projects/team%2Fapp/repository/compare' && at.searchParams.get('to') === 'feat/coupons') return send({ commits: [{ id: state.branches['feat/coupons'], title: 'Add coupon codes', message: 'Add coupon codes\n\nOne per order.' }] });
    if (api === '/projects/team%2Fapp/repository/compare') return send({ commits: [{ id: sha('f'), title: `Earlier change on ${target}`, message: `Earlier change on ${target}\n\nWhy it changed.` }] });
    if (api.startsWith('/projects/team%2Fapp/repository/files/')) return send({ encoding: 'base64', content: Buffer.from('{}\n').toString('base64') });
    send({ message: '404 Not found' }, 404);
  });
  await new Promise(done => server.listen(port, '127.0.0.1', done));
  const url = `http://localhost:${server.address().port}`;
  return { url, state, close: () => server.close() };
}

// node test/fake-gitlab.js 4444 [request.json]
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { readFileSync } = await import('node:fs');
  const request = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : {};
  console.log('Fake GitLab at', (await startFakeGitLab({ port: Number(process.argv[2] || 4444), pipelineMs: 20_000, request })).url);
}
