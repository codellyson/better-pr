import type { SourceRef } from '@pulls.review/core/types'
import type { RouteLocation } from 'vue-router'

/** The one place that maps diff refs to app routes and back. */

export type RequestRef = Extract<SourceRef, { kind: 'request' }>

/** The repo comes last because a GitLab path can hold any number of subgroups. */
export const REQUEST_PATH = '/review/:provider(github|gitlab)/:number(\\d+)/:repo(.+)'

export function routeForRequest(provider: string, repo: string, number: number | string): string {
  return `/review/${provider}/${number}/${repo}`
}

export function refFromRoute(route: Pick<RouteLocation, 'params'>): RequestRef {
  const { provider, repo, number } = route.params as Record<string, string>
  return { kind: 'request', provider: provider as RequestRef['provider'], repo: repo!, number: number! }
}

/** Where a diff sits: its repo in the inbox. */
export function parentForRef(ref: SourceRef): { route: string, label: string } | undefined {
  return ref.kind === 'request' ? { route: `/?repo=${encodeURIComponent(ref.repo)}`, label: ref.repo } : undefined
}
