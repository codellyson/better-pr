import assert from 'node:assert/strict';
import test from 'node:test';
import { changeDiscussion, getDiscussion } from '../src/discussion.js';

const ctx = { db: { prepare: () => ({ get: () => ({ access_token: 'encrypted', expires_at: null }) }) }, cipher: { decrypt: () => 'token' }, config: { github: {}, gitlab: {} } };
const sam = { login: 'sam', avatar_url: 'https://avatars.githubusercontent.com/u/1' };

// Answers by path, and records what was written.
async function withGitHub(answers, task) {
  const original = globalThis.fetch, sent = [];
  globalThis.fetch = async (url, { method = 'GET', body } = {}) => {
    const path = new URL(url).pathname.replace('/repos/team/app', '');
    if (method !== 'GET' && path !== '/graphql') sent.push([method, path, body && JSON.parse(body)]);
    return new Response(JSON.stringify(answers[path] ?? []));
  };
  try { return { value: await task(), sent }; } finally { globalThis.fetch = original; }
}

test('on GitHub, reads line threads, the conversation, verdicts and an unsent review', async () => {
  const line = { path: 'a.js', side: 'RIGHT', line: 4, user: sam, created_at: '2026-12-16T09:00:00Z' };
  const { value } = await withGitHub({
    '/pulls/3/comments': [{ ...line, id: 10, body: 'Why?' }, { ...line, id: 11, in_reply_to_id: 10, body: 'Fixed' }, { ...line, id: 12, line: null, body: 'Old' }],
    '/pulls/3/reviews': [{ id: 1, state: 'APPROVED', user: sam, body: '' }, { id: 2, state: 'COMMENTED', user: sam, body: '' }, { id: 3, node_id: 'R3', state: 'PENDING', user: sam }],
    '/pulls/3/reviews/3/comments': [{ ...line, id: 13, side: 'LEFT', body: 'Draft' }],
    '/issues/3/comments': [{ id: 10, user: sam, body: 'Nice work', created_at: '2026-12-16T09:00:00Z' }],
    '/graphql': { data: { repository: { pullRequest: { reviewThreads: { nodes: [{ id: 'T1', isResolved: true, comments: { nodes: [{ fullDatabaseId: '10' }] } }] } } } } },
  }, () => getDiscussion(ctx, 'person', 'github', 'team/app', 3));
  assert.deepEqual(value.threads.map(x => [x.rootId, x.side, x.line, x.outdated, x.pending, x.resolved, x.comments.map(c => c.body).join()]), [
    [10, 'additions', 4, false, false, true, 'Why?,Fixed'], [12, 'additions', undefined, true, false, undefined, 'Old'],
    [13, 'deletions', 4, false, true, undefined, 'Draft'], [-10, 'additions', undefined, false, false, undefined, 'Nice work']]);
  assert.deepEqual(value.summaries.map(x => x.state), ['approved']);
  assert.equal(value.pendingReview.id, 3);
});

test('on GitHub, writes to the endpoint each kind of comment has', async () => {
  const headSHA = 'a'.repeat(40), change = input => changeDiscussion(ctx, 'person', 'github', 'team/app', 3, input);
  const { sent } = await withGitHub({}, async () => {
    await change({ action: 'comment', target: { path: 'a.js', side: 'deletions', line: 4, startLine: 2 }, headSHA, body: 'Hm' });
    await change({ action: 'reply', id: 10, body: 'Yes' }); await change({ action: 'reply', id: -10, body: 'Thanks' });
    await change({ action: 'edit', id: -10, body: 'Edited' }); await change({ action: 'delete', id: 10 });
    await change({ action: 'submit', verdict: 'APPROVE', headSHA, body: '' }); await change({ action: 'submit', verdict: 'APPROVE', headSHA, body: 'Good', pendingId: 3 });
  });
  assert.deepEqual(sent, [
    ['POST', '/pulls/3/comments', { commit_id: headSHA, path: 'a.js', body: 'Hm', line: 4, side: 'LEFT', start_line: 2, start_side: 'LEFT' }],
    ['POST', '/pulls/3/comments/10/replies', { body: 'Yes' }], ['POST', '/issues/3/comments', { body: 'Thanks' }],
    ['PATCH', '/issues/comments/10', { body: 'Edited' }], ['DELETE', '/pulls/comments/10', undefined],
    ['POST', '/pulls/3/reviews', { event: 'APPROVE', body: '', commit_id: headSHA }], ['POST', '/pulls/3/reviews/3/events', { event: 'APPROVE', body: 'Good' }]]);
});
