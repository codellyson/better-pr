import type { RequestItem, Run } from './api'
import type { Known } from './notices'
import { describe, expect, it } from 'vitest'
import { endedRuns, newlyReady, saidOn } from './notices'

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString()
const before: Known = { at: Date.parse(at(10)), drafts: ['gitlab:team/app:3'], mine: {}, runs: ['old:done'] }
const item = (number: number, created: number, extra = {}) => ({ provider: 'gitlab', repo: 'team/app', number, title: `Request ${number}`, author: 'grace', createdAt: at(created), updatedAt: at(created), draft: false, ...extra }) as RequestItem

describe('notices', () => {
  it('announces teammates\' new requests and drafts made ready, not old ones a newly followed repository brings', () => {
    const items = [item(1, 5), item(2, 11), item(3, 5), item(4, 11, { draft: true }), item(5, 11, { author: 'ada' })]
    expect(newlyReady(items, before, x => x.author === 'ada').map(x => x.to)).toEqual(['/review/gitlab/2/team/app', '/review/gitlab/3/team/app'])
  })
  it('announces my merges once each, and says whether it merged', () => {
    const run = (id: string, state: string, extra = {}) => ({ id, state, provider: 'gitlab', repo: 'team/app', number: 2, title: 'Fix', target: 'dev', started_by: 'me', events: [], error: null, merged_sha: null, ...extra }) as unknown as Run
    const all = [run('old', 'done'), run('a', 'done'), run('b', 'failed', { error: 'Checks failed.' }), run('c', 'waiting_source'), run('d', 'done', { started_by: 'grace' })]
    expect(endedRuns(all, before, 'me').map(x => [x.title, x.body])).toEqual([['Merged into dev · app !2', 'Fix'], ['Did not merge · app !2', 'Checks failed.']])
  })
  it('announces what others said since, not what I said', () => {
    const comment = (id: number, login: string, minute: number) => ({ id, author: { login }, body: 'Hm', createdAt: at(minute), pending: false })
    const threads = [{ rootId: 1, path: '', side: 'additions', outdated: false, pending: false, comments: [comment(1, 'grace', 5), comment(2, 'grace', 12), comment(3, 'ada', 12)] }] as any
    const summaries = [{ id: 9, author: { login: 'grace' }, state: 'approved', body: '', submittedAt: at(13) }] as any
    expect(saidOn(item(2, 1), { threads, summaries }, before.at, login => login === 'ada').map(x => x.title)).toEqual(['grace commented · app !2', 'grace approved · app !2'])
  })
})
