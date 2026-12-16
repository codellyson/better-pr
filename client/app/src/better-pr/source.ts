import type { DiffSource, DiffsPayload, FileChange, PullRequestState } from '@pulls.review/core/types'
import type { RequestRef } from '../source-routes'
import type { RequestItem, RequestStatus } from './api'
import { parseHunks } from '@pulls.review/core/patch-parser'
import { serializeRef } from '@pulls.review/core/types'
import { api, requestMark, requestQuery } from './api'
import { session } from './session'

export interface ReviewResponse extends RequestItem {
  description: string
  baseSHA: string
  files: {
    path: string
    previousPath?: string
    status: FileChange['status']
    patch: string | null
    truncated: boolean
    /** GitHub only: GitLab lists no blob shas or line counts. */
    sha?: string
    additions?: number
    deletions?: number
  }[]
  commits: { sha: string, message: string, author?: string, date?: string }[]
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function toFile(file: ReviewResponse['files'][number], headSHA: string): Promise<FileChange> {
  const lines = file.patch?.split('\n') ?? []
  const hunks = parseHunks(lines)
  const count = (sign: string) => hunks.reduce((sum, hunk) => sum + hunk.patch.split('\n').filter(line => line.startsWith(sign)).length, 0)
  return {
    path: file.path,
    previousPath: file.previousPath,
    status: file.status,
    additions: file.additions ?? count('+'),
    deletions: file.deletions ?? count('-'),
    isBinary: !hunks.length && lines.some(line => line.startsWith('Binary files ')),
    // "Reviewed" ticks hang off this, so it has to change whenever the file does. With no patch to
    // hash (too large), any new commit counts as a change: a lost tick is safer than a wrong one.
    sha: file.sha ?? await sha256([file.status, file.previousPath, file.path, file.patch ?? headSHA].join('\0')),
    hunks,
    ...(file.truncated ? { truncated: true as const } : {}),
  }
}

function stateOf(item: RequestItem): PullRequestState {
  if (item.merged)
    return 'merged'
  if (item.state === 'closed')
    return 'closed'
  return item.draft ? 'draft' : 'open'
}

export async function toPayload(ref: RequestRef, review: ReviewResponse): Promise<DiffsPayload> {
  return {
    ref,
    title: review.title,
    label: requestMark(ref.provider, ref.number),
    author: review.author ? { name: review.author, avatarUrl: review.avatarURL || undefined, url: `${new URL(review.url).origin}/${review.author}` } : undefined,
    description: review.description,
    url: review.url,
    base: { sha: review.baseSHA, ref: review.target },
    head: { sha: review.headSHA, ref: review.source },
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    pullRequest: { state: stateOf(review) },
    commits: review.commits.map(commit => ({ sha: commit.sha, message: commit.message, author: commit.author ? { name: commit.author } : undefined, date: commit.date })),
    files: await Promise.all(review.files.map(file => toFile(file, review.headSHA))),
  }
}

/** A GitHub or GitLab request, read through the better-pr server with the signed-in person's account. */
export function createRequestSource(ref: RequestRef): DiffSource {
  const query = requestQuery(ref)
  return {
    // Cached diffs are private code: whoever signs in next in this browser must not be shown them.
    key: async () => `${session.value?.member?.id}:${serializeRef(ref)}`,
    fetch: async () => toPayload(ref, await api<ReviewResponse>(`/api/review?${query}`)),
    fingerprint: async () => (await api<RequestStatus>(`/api/status?${query}`)).headSHA,
    loadFile: async (path, sha) => {
      const params = new URLSearchParams({ provider: ref.provider, repo: ref.repo, path, ref: sha })
      return (await api<{ content: string | null }>(`/api/file?${params}`)).content ?? undefined
    },
  }
}
