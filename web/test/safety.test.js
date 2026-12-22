import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { openDatabase, createRun, transition } from '../src/db.js';
import { gate } from '../src/engine.js';
import { verifyWebhook } from '../src/webhooks.js';

test('only one active run can ship a request, including after process restart', () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO members VALUES(?,?,?)').run('person','Ada',Date.now());
  const data = { provider: 'github', repo: 'team/app', number: 12, destination: 'dev',
    target: 'dev', source: 'feature', title: 'A change', requestURL: 'https://github.com/team/app/pull/12',
    memberId: 'person', headSHA: 'abc' };
  const first = createRun(db, data);
  assert.throws(() => createRun(db, data), /UNIQUE/);
  transition(db, first.id, 'done', 'done', { outcome: 'merged_dev' });
  assert.ok(createRun(db, data).id !== first.id);
});

test('shipping gate distinguishes draft, conflict, failed, pending and missing checks', () => {
  const item = { draft: false, mergeable: true };
  assert.match(gate({ ...item, draft: true }, { state: 'passed' }), /draft/);
  assert.match(gate({ ...item, mergeable: false }, { state: 'passed' }), /cannot merge/);
  assert.match(gate(item, { state: 'failed' }), /failed/);
  assert.equal(gate(item, { state: 'pending' }), 'waiting');
  assert.equal(gate(item, { state: 'missing' }), 'missing');
  for (const state of ['manual', 'skipped']) {
    assert.equal(gate(item, { state }), null, 'the provider allows it');
    assert.match(gate({ ...item, mergeable: false, mergeStatus: 'ci_must_pass' }, { state }), new RegExp(state));
  }
  assert.equal(gate(item, { state: 'passed' }), null);
  // GitHub says "blocked" and GitLab "ci_must_pass" both while required checks run and once they are refused.
  for (const mergeStatus of ['blocked', 'ci_must_pass']) {
    const held = { ...item, mergeable: false, mergeStatus };
    assert.equal(gate(held, { state: 'pending' }), 'waiting');
    assert.equal(gate(held, { state: 'missing' }), 'missing');
    assert.match(gate(held, { state: 'passed' }), /cannot merge/);
  }
  assert.match(gate({ ...item, mergeable: false, mergeStatus: 'conflict' }, { state: 'pending' }), /cannot merge/);
});

test('GitHub webhook requires valid HMAC and delivery identifier', () => {
  const body = Buffer.from('{"action":"opened"}');
  const signature = `sha256=${createHmac('sha256', 'secret').update(body).digest('hex')}`;
  assert.equal(verifyWebhook('github', { 'x-github-delivery': 'id', 'x-hub-signature-256': signature }, body, 'secret'), true);
  assert.equal(verifyWebhook('github', { 'x-github-delivery': 'id', 'x-hub-signature-256': signature }, Buffer.from('{}'), 'secret'), false);
  assert.equal(verifyWebhook('github', { 'x-hub-signature-256': signature }, body, 'secret'), false);
});

test('GitLab signed webhook rejects stale timestamps and changed bodies', () => {
  const now = 1_800_000_000_000, timestamp = String(now / 1000), body = Buffer.from('{"x":1}');
  const secret = `whsec_${Buffer.from('test signing key').toString('base64')}`;
  const signature = createHmac('sha256', Buffer.from('test signing key')).update(`id.${timestamp}.`).update(body).digest('base64');
  const headers = { 'webhook-id': 'id', 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` };
  assert.equal(verifyWebhook('gitlab', headers, body, secret, now), true);
  assert.equal(verifyWebhook('gitlab', headers, Buffer.from('{}'), secret, now), false);
  assert.equal(verifyWebhook('gitlab', headers, body, secret, now + 301_000), false);
});
