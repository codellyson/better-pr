import type { Notice } from './notices'
import { describe, expect, it } from 'vitest'
import { toShow } from './notices'

const notice = (n: number, read = 0): Notice => ({ id: `${n}`, at: n, foundAt: n, title: `Notice ${n}`, body: '', path: '/', read })

describe('notices', () => {
  it('shows this Mac what is new and unread, oldest first', () => {
    expect(toShow([notice(4), notice(3, 1), notice(2), notice(1)], 1).map(x => x.title)).toEqual(['Notice 2', 'Notice 4'])
  })
  it('sums up more than three', () => {
    expect(toShow([4, 3, 2, 1].map(n => notice(n)), 0).map(x => x.title)).toEqual(['4 updates in better-pr'])
  })
})
