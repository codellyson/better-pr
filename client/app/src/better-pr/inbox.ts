import type { Provider, RequestItem } from './api'

export type InboxView = 'ready' | 'drafts' | 'all'

/** `provider:path`, the key the inbox remembers a picked repository by. */
export const repoKey = (item: { provider: Provider, repo?: string, path?: string }) => `${item.provider}:${item.repo ?? item.path}`

/** Kept apart from repository keys by its first letter. */
export const personKey = (item: Pick<RequestItem, 'provider' | 'author'>) => `@${item.provider}:${item.author}`

export const inView = (item: RequestItem, view: InboxView) => view === 'all' || (view === 'drafts') === !!item.draft

/** The request a pasted address points at, whatever page of it was copied. */
export function linkedRequest(text: string): Pick<RequestItem, 'provider' | 'repo' | 'number'> | undefined {
  const found = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?(github|gitlab)\.com\/(.+?)\/(?:pull|-\/merge_requests)\/(\d+)/)
  return found ? { provider: found[1] as Provider, repo: found[2]!, number: Number(found[3]) } : undefined
}

/** The last part of each path, unless two repositories share it. */
export function shortNames(paths: string[]) {
  const last = (path: string) => path.split('/').pop()!
  return new Map(paths.map(path => [path, paths.filter(other => last(other) === last(path)).length > 1 ? path : last(path)]))
}
