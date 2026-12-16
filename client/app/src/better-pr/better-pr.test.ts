import type { RequestStatus, Run } from './api'
import type { ReviewResponse } from './source'
import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { refFromRoute, REQUEST_PATH, routeForRequest } from '../source-routes'
import { draftFrom } from './new-request'
import { stationsOf } from './runs'
import { session } from './session'
import { createRequestSource, toPayload } from './source'
import { verdictOf } from './verdict'

const ref = { kind: 'request', provider: 'gitlab', repo: 'team/app', number: '12' } as const
const patch = '@@ -1,2 +1,2 @@\n const a = 1;\n-const b = 2;\n+const b = 3;\n'

function review(files: Partial<ReviewResponse['files'][number]>[], headSHA = 'head1'): ReviewResponse {
  return {
    provider: 'gitlab', repo: 'team/app', number: 12, title: 'Fix cart', description: '', url: 'https://gitlab.com/team/app/-/merge_requests/12',
    source: 'fix/cart', target: 'dev', headSHA, baseSHA: 'base', draft: false, author: 'ada', createdAt: '', updatedAt: '', merged: false, state: 'opened', commits: [],
    files: files.map(file => ({ path: 'a.js', status: 'modified', patch, truncated: false, ...file })),
  }
}
const shas = async (...args: Parameters<typeof review>) => (await toPayload(ref, review(...args))).files.map(file => file.sha)

describe('gitlab diffs', () => {
  it('counts lines GitLab does not count', async () => {
    const [file] = (await toPayload(ref, review([{}]))).files
    expect(file).toMatchObject({ additions: 1, deletions: 1, isBinary: false })
    expect(file!.hunks).toHaveLength(1)
  })

  it('keeps a reviewed tick across commits only while the file is unchanged', async () => {
    const before = await shas([{}], 'head1')
    expect(await shas([{}], 'head2')).toEqual(before)
    expect(await shas([{ patch: patch.replace('3', '4') }], 'head2')).not.toEqual(before)
  })

  it('does not share one tick between two files with the same change', async () => {
    const [a, b] = await shas([{ path: 'a.js' }, { path: 'b.js' }])
    expect(a).not.toBe(b)
  })

  it('drops the tick on a file too large to compare when new commits arrive', async () => {
    const large = [{ patch: null, truncated: true }]
    expect(await shas(large, 'head1')).not.toEqual(await shas(large, 'head2'))
  })
})

it('never shares a cached diff between two people on one browser', async () => {
  const keyFor = (id: string) => {
    session.value = { signedIn: true, providers: [], member: { id, name: id } }
    return createRequestSource(ref).key()
  }
  expect(await keyFor('ada')).not.toBe(await keyFor('zoe'))
})

it('routes to a repo inside GitLab subgroups and back', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: REQUEST_PATH, component: {} }] })
  await router.push(routeForRequest('gitlab', 'team/web/shop.app', 7))
  expect(refFromRoute(router.currentRoute.value)).toEqual({ kind: 'request', provider: 'gitlab', repo: 'team/web/shop.app', number: '7' })
})

describe('verdict', () => {
  const status = (extra: Partial<RequestStatus>): RequestStatus => ({ ...review([]), mergeable: true, checks: { state: 'passed', entries: [] }, ...extra })
  it.each<[string, Partial<RequestStatus>, boolean]>([
    ['ready', {}, true],
    ['still running', { mergeable: null, checks: { state: 'pending', entries: [] } }, true],
    ['draft', { draft: true }, false],
    ['aimed at main', { target: 'main' }, true],
    ['conflict', { mergeable: false, mergeStatus: 'conflict' }, false],
    ['failed checks', { checks: { state: 'failed', entries: [] } }, false],
    ['merged', { merged: true }, false],
    ['a repository without checks', { checks: { state: 'missing', expected: false, entries: [] } }, true],
    ['blocked while required checks run', { mergeable: false, mergeStatus: 'blocked', heldByChecks: true, checks: { state: 'pending', entries: [] } }, true],
    ['blocked by a review, without checks', { mergeable: false, mergeStatus: 'blocked', heldByChecks: true, checks: { state: 'missing', expected: false, entries: [] } }, false],
  ])('%s', (_, extra, canShip) => expect(verdictOf(status(extra)).canShip).toBe(canShip))
})

it('shows a failed run stopped where it was, not back at the start', () => {
  const run = { state: 'failed', destination: 'dev', target: 'dev', events: ['waiting_source', 'merging_target', 'waiting_target', 'failed'].map(state => ({ at: 0, state, message: '' })) } as Run
  expect(stationsOf(run).map(station => station.state)).toEqual(['passed', 'passed', 'stopped'])
  expect(stationsOf({ ...run, destination: 'prod', target: 'main', promote_to: 'release' }).map(station => station.label)).toEqual(['Checks', 'main', 'main checks', 'release', 'release checks'])
})

it('names a request after its one commit, or else its branch', () => {
  const commit = (title: string, body = '') => ({ sha: title, title, message: `${title}\n\n${body}` })
  expect(draftFrom('fix/cart', [commit('Fix totals', 'They ignored the discount.')])).toEqual({ title: 'Fix totals', description: 'They ignored the discount.' })
  expect(draftFrom('feat/cart-page_v2', [commit('One'), commit('Two')])).toEqual({ title: 'Cart page v2', description: '- One\n- Two' })
})
