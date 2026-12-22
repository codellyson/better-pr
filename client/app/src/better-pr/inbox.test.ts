import type { RequestItem } from './api'
import { describe, expect, it } from 'vitest'
import { inView, linkedRequest, repoKey, shortNames } from './inbox'

const item = (draft: boolean) => ({ provider: 'gitlab', repo: 'team/app', draft }) as RequestItem

describe('inbox', () => {
  it('splits ready from drafts', () => {
    expect([inView(item(false), 'ready'), inView(item(true), 'ready')]).toEqual([true, false])
    expect([inView(item(false), 'drafts'), inView(item(true), 'drafts')]).toEqual([false, true])
    expect([inView(item(false), 'all'), inView(item(true), 'all')]).toEqual([true, true])
  })
  it('keys requests and followed repositories alike', () => {
    expect(repoKey(item(false))).toBe(repoKey({ provider: 'gitlab', path: 'team/app' }))
  })
  it('shortens names unless they clash', () => {
    expect([...shortNames(['a/web', 'b/web', 'c/api']).values()]).toEqual(['a/web', 'b/web', 'api'])
  })
  it('reads a pasted link, whatever page of the request it is', () => {
    expect(linkedRequest(' https://gitlab.com/team/sub/app/-/merge_requests/8212/diffs#note_1 ')).toEqual({ provider: 'gitlab', repo: 'team/sub/app', number: 8212 })
    expect(linkedRequest('github.com/team/app/pull/12/files')).toEqual({ provider: 'github', repo: 'team/app', number: 12 })
    expect(linkedRequest('fix cart')).toBeUndefined()
  })
})
