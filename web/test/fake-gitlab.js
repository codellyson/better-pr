import { createServer } from 'node:http';

const sha = n => String(n).repeat(40).slice(0, 40);

// A GitLab that keeps just enough state to sign in, review one request, merge it and run pipelines.
// `request` overrides the default request: { title, description, files, commits }.
export async function startFakeGitLab({ port = 0, user = { id: 7, username: 'ada', name: 'Ada' }, pipelineMs = 0, request = {} } = {}) {
  const state = {
    merged: false, branches: { dev: sha('d'), prd: sha('e') }, pipelines: { [sha('a')]: -Infinity, [sha('d')]: -Infinity },
    head: sha('a'), tokens: 0, mergeStatus: 'mergeable',
    files: request.files || [
      { old_path: 'src/cart.js', new_path: 'src/cart.js', diff: '@@ -1,2 +1,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n' },
      { old_path: 'test/cart.test.js', new_path: 'test/cart.test.js', new_file: true, diff: '@@ -0,0 +1 @@\n+test();\n' },
      { old_path: 'docs/old.md', new_path: 'docs/cart.md', renamed_file: true, diff: '' },
      { old_path: 'package-lock.json', new_path: 'package-lock.json', diff: '', too_large: true },
    ],
  };
  const codes = new Map();
  const row = () => ({ iid: 12, title: request.title || 'Fix cart totals', description: request.description ?? 'Totals ignored the discount.',
    web_url: `${url}/team/app/-/merge_requests/12`, source_branch: 'fix/cart', target_branch: 'dev', sha: state.head,
    diff_refs: { base_sha: sha('b'), head_sha: state.head, start_sha: sha('d') }, draft: false,
    author: { username: user.username, avatar_url: null }, created_at: '2026-12-15T09:00:00Z', updated_at: '2026-12-16T09:00:00Z',
    state: state.merged ? 'merged' : 'opened', detailed_merge_status: state.merged ? 'not_open' : state.mergeStatus,
    merge_commit_sha: state.merged ? sha('c') : null, squash_commit_sha: null });

  // The dev -> prd request Weaver opens for a production run.
  const promotionRow = () => ({ ...row(), iid: 13, title: state.promotion.title, web_url: `${url}/team/app/-/merge_requests/13`, source_branch: 'dev', target_branch: 'prd',
    sha: state.branches.dev, state: state.promotion.merged ? 'merged' : 'opened', detailed_merge_status: state.promotion.merged ? 'not_open' : 'mergeable',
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
      const code = `code-${codes.size}`; codes.set(code, true);
      const back = new URL(at.searchParams.get('redirect_uri'));
      back.searchParams.set('code', code); back.searchParams.set('state', at.searchParams.get('state'));
      res.writeHead(302, { Location: back.href }); return res.end();
    }
    if (path === '/oauth/token') return codes.delete(new URLSearchParams(body).get('code'))
      ? send({ access_token: `token-${++state.tokens}`, refresh_token: 'refresh', expires_in: 7200 }) : send({ error: 'invalid_grant' }, 400);
    if (!/^Bearer token-/.test(req.headers.authorization || '')) return send({ message: '401 Unauthorized' }, 401);

    const api = path.replace('/api/v4', ''), mr = '/projects/team%2Fapp/merge_requests';
    if (api === '/user') return send(user);
    if (api === '/projects') return send([{ path_with_namespace: 'team/app', visibility: 'private', last_activity_at: '2026-12-16T09:00:00Z' }]);
    if (api === '/projects/team%2Fapp') return send({ id: 1 });
    if (api === mr && req.method === 'POST') { state.promotion = { title: JSON.parse(body).title, merged: false }; return send(promotionRow(), 201); }
    if (api === mr) return send([row(), ...(state.promotion ? [promotionRow()] : [])].filter(r => r.state === 'opened'));
    if (api === `${mr}/13` && state.promotion) return send(promotionRow());
    if (api === `${mr}/13/merge` && req.method === 'PUT' && state.promotion) {
      if (JSON.parse(body).sha !== state.branches.dev) return send({ message: 'SHA does not match HEAD of source branch' }, 409);
      state.promotion.merged = true; state.branches.prd = sha('9'); state.pipelines[sha('9')] = Date.now();
      return send(promotionRow());
    }
    if (api === `${mr}/12`) return send(row());
    if (api === `${mr}/12/diffs`) return paged(state.files);
    if (api === `${mr}/12/commits`) return paged(request.commits || [{ id: state.head, title: 'Fix totals', message: 'Fix totals\n', author_name: 'Ada', created_at: '2026-12-15T09:00:00Z' }]);
    if (api === `${mr}/12/merge` && req.method === 'PUT') {
      if (JSON.parse(body).sha !== state.head) return send({ message: 'SHA does not match HEAD of source branch' }, 409);
      state.merged = true; state.branches.dev = sha('c'); state.pipelines[sha('c')] = Date.now();
      return send(row());
    }
    const branch = api.match(/^\/projects\/team%2Fapp\/repository\/branches\/(\w+)$/);
    if (branch && state.branches[branch[1]]) return send({ commit: { id: state.branches[branch[1]] } });
    if (api === '/projects/team%2Fapp/pipelines') {
      const started = state.pipelines[at.searchParams.get('sha')];
      return send(started === undefined ? [] : [{ id: 900, status: Date.now() - started >= pipelineMs ? 'success' : 'running' }]);
    }
    if (api === '/projects/team%2Fapp/repository/compare') return send({ commits: [{ id: sha('f'), title: 'Earlier change on dev' }] });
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
