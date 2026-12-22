import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, createRun } from '../src/db.js';
import { tokenCipher } from '../src/security.js';
import { makeEngine } from '../src/engine.js';

test('production run merges the way the repository allows, and records it as the new expected dev head', async () => {
  const db = openDatabase(':memory:');
  const cipher = tokenCipher('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  db.prepare('INSERT INTO members VALUES(?,?,?)').run('person','Ada',Date.now());
  db.prepare('INSERT INTO identities(provider,provider_id,member_id,login,access_token,refresh_token,expires_at) VALUES(?,?,?,?,?,?,?)').run('github','123','person','ada',cipher.encrypt('test-token'),null,null);
  const run = createRun(db, { provider:'github',repo:'team/app',number:12,destination:'prod',
    target:'dev',source:'feature',title:'Fix cart',requestURL:'https://github.com/team/app/pull/12',
    memberId:'person',headSHA:'head1',devSHA:'dev0',prodSHA:'prod0',promoteTo:'prd' });
  let dev = 'dev0';
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input), path = url.pathname;
    let data;
    if (path === '/repos/team/app/pulls/12' && options.method !== 'PUT') data = { number:12,title:'Fix cart',html_url:'https://github.com/team/app/pull/12',head:{ref:'feature',sha:'head1'},base:{ref:'dev'},state:'open',draft:false,mergeable:true,mergeable_state:'clean',user:{login:'ada'} };
    else if (/\/commits\/(head1|merge1)\/status$/.test(path)) data = { state:'success',statuses:[{context:'ci',state:'success'}] };
    else if (/\/commits\/(head1|merge1)\/check-runs$/.test(path)) data = { check_runs:[] };
    else if (path.endsWith('/branches/dev')) data = { commit:{sha:dev} };
    else if (path.endsWith('/branches/prd')) data = { commit:{sha:'prod0'} };
    else if (path === '/repos/team/app') data = { allow_merge_commit:false,allow_squash_merge:true };
    else if (path === '/repos/team/app/pulls/12/merge' && options.method === 'PUT') { assert.equal(JSON.parse(options.body).merge_method,'squash'); dev='merge1'; data={merged:true,sha:'merge1'}; }
    else if (path === '/repos/team/app/pulls' && options.method !== 'POST') data=[];
    else if (path === '/repos/team/app/pulls' && options.method === 'POST') {
      const input = JSON.parse(options.body);
      data={number:99,title:input.title,html_url:'https://github.com/team/app/pull/99',head:{ref:'dev',sha:dev},base:{ref:'prd'},state:'open',draft:false,user:{login:'ada'}};
    }
    else throw new Error(`Unexpected provider call: ${options.method || 'GET'} ${path}`);
    return { ok:true,status:200,json:async()=>data };
  };
  try {
    const engine = makeEngine({db,cipher,config:{github:{},gitlab:{}}});
    await engine.process(run);
    const after = db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    assert.equal(after.state,'waiting_target');
    assert.equal(after.merged_sha,'merge1');
    assert.equal(after.expected_dev_sha,'merge1');
    assert.equal(after.expected_prod_sha,'prod0');
    await engine.process(after);
    const promoted = db.prepare('SELECT * FROM runs WHERE id=?').get(run.id);
    assert.equal(promoted.state,'waiting_promotion');
    assert.equal(promoted.promotion_number,99);
  } finally { globalThis.fetch = original; }
});

test('a request GitHub calls ready merges, even where a build on the branch suggests requests are checked too', async () => {
  const db = openDatabase(':memory:'), cipher = tokenCipher('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
  db.prepare('INSERT INTO members VALUES(?,?,?)').run('person','Ada',Date.now());
  db.prepare('INSERT INTO identities(provider,provider_id,member_id,login,access_token) VALUES(?,?,?,?,?)').run('github','123','person','ada',cipher.encrypt('test-token'));
  const run = createRun(db, { provider:'github',repo:'team/app',number:12,destination:'dev',target:'dev',source:'feature',title:'Fix cart',
    requestURL:'https://github.com/team/app/pull/12',memberId:'person',headSHA:'head1' });
  const original = globalThis.fetch;
  let merged = false;
  globalThis.fetch = async (input, options = {}) => {
    const path = new URL(input).pathname.replace('/repos/team/app', '');
    const build = { check_runs: [{ name: 'Workers Builds', status: 'completed', conclusion: 'success', app: { slug: 'cloudflare-workers-and-pages' } }] };
    if (options.method === 'PUT') { merged = true; return new Response(JSON.stringify({ sha: 'merge1' })); }
    return new Response(JSON.stringify({ '': {}, '/actions/runs': { total_count: 2 }, '/commits/dev/check-runs': build, '/commits/merge1/check-runs': build, '/commits/head1/check-runs': { check_runs: [] },
      '/pulls/12': { number: 12, head: { ref: 'feature', sha: 'head1' }, base: { ref: 'dev' }, state: 'open', mergeable: true, mergeable_state: 'clean' } }[path] ?? { statuses: [] }));
  };
  try {
    const engine = makeEngine({ db, cipher, config: { github: {}, gitlab: {} } }), step = async () => { await engine.process(db.prepare('SELECT * FROM runs').get()); return db.prepare('SELECT state FROM runs').get().state; };
    assert.equal(await step(), 'waiting_source', 'checks can be seconds late');
    assert.equal(await step(), 'waiting_target'); assert.ok(merged);
    assert.equal(await step(), 'done');
  } finally { globalThis.fetch = original; }
});
