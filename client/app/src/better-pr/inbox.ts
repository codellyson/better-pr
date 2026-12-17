import type { Provider, RequestItem } from './api'

export type InboxView = 'ready' | 'drafts' | 'all'

/** `provider:path`, the key the inbox remembers a picked repository by. */
export const repoKey = (item: { provider: Provider, repo?: string, path?: string }) => `${item.provider}:${item.repo ?? item.path}`

export const inView = (item: RequestItem, view: InboxView) => view === 'all' || (view === 'drafts') === !!item.draft

/** The last part of each path, unless two repositories share it. */
export function shortNames(paths: string[]) {
  const last = (path: string) => path.split('/').pop()!
  return new Map(paths.map(path => [path, paths.filter(other => last(other) === last(path)).length > 1 ? path : last(path)]))
}
