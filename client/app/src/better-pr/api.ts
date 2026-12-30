import { shallowRef } from 'vue'
import { desktopRequest, isDesktop } from './desktop'

export type Provider = 'github' | 'gitlab'

export interface RequestItem {
  provider: Provider
  repo: string
  number: number
  title: string
  url: string
  source: string
  target: string
  headSHA: string
  draft: boolean
  author?: string
  avatarURL?: string
  createdAt: string
  updatedAt: string
  merged: boolean
  state: string
}

export type CheckState = 'passed' | 'failed' | 'pending' | 'manual' | 'skipped' | 'missing'

export interface RequestStatus extends RequestItem {
  /** `null` while the provider is still working it out. */
  mergeable: boolean | null
  mergeStatus?: string
  /** The provider only refuses because required checks have not finished. */
  heldByChecks?: boolean
  /** `expected` comes with `missing` when the provider holds the request: whether checks normally run here. */
  checks: { state: CheckState, expected?: boolean, entries: { name: string, state: string }[] }
}

export interface Run {
  id: string
  provider: Provider
  repo: string
  number: number
  title: string
  target: string
  request_url: string
  /** `dev` ends at `target`, whatever its name; `prod` carries on into `promote_to`. */
  destination: 'dev' | 'prod'
  promote_to: string | null
  state: string
  outcome: string | null
  error: string | null
  merged_sha: string | null
  promotion_sha: string | null
  stop_requested: number
  source: string
  /** What the current state is waiting on, as last read from the provider. */
  checks: { name: string, state: string, running?: boolean }[]
  started_by: string
  /** This person started it, or can merge to its repository. */
  canManage: boolean
  startedByName: string
  created_at: number
  updated_at: number
  events: { at: number, state: string, message: string }[]
}

/** A GitLab pipeline. `status` is GitLab's own word, and `request` the number of the request it ran for, if any. */
export interface Pipeline { id: number, branch: string, request?: number, state: Exclude<CheckState, 'missing'>, status: string, url: string, createdAt: string }

/** A branch this person pushed that has no request yet. */
export interface PushedBranch { provider: Provider, repo: string, branch: string, title: string, updatedAt: string }

/** The heads of the first and second branch, and what the first has that the second does not. */
export interface BranchPreview {
  devSHA: string
  prodSHA: string
  ridingCommits: { sha: string, title: string }[]
}

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

let csrf = ''
export function setCsrf(token: string | null | undefined): void {
  csrf = token ?? ''
}

/** Accounts that stopped working, or were never connected, until the person connects them. */
export const lostAccounts = shallowRef<Provider[]>([])
export function reportLost(providers: Provider[] = []): void {
  const all = [...new Set([...lostAccounts.value, ...providers])]
  if (all.length > lostAccounts.value.length)
    lostAccounts.value = all
}

let onSignedOut = () => {}
export function whenSignedOut(handler: () => void): void {
  onSignedOut = handler
}

async function webRequest(path: string, method: string, body?: unknown): Promise<{ status: number, body: unknown }> {
  const response = await fetch(path, {
    method,
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

/** One call to the better-pr server, from the browser or through the desktop app. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await (isDesktop ? desktopRequest : webRequest)(path, method, body)
  if (response.status >= 200 && response.status < 300)
    return response.body as T
  const failure = response.body as { error?: string, signedOut?: boolean, reconnect?: Provider } | null
  if (failure?.signedOut)
    onSignedOut()
  if (failure?.reconnect)
    reportLost([failure.reconnect])
  throw new ApiError(failure?.error ?? `better-pr answered ${response.status}`, response.status)
}

export function requestQuery({ provider, repo, number }: { provider: string, repo: string, number: number | string }): string {
  return new URLSearchParams({ provider, repo, number: String(number) }).toString()
}

export const repoQuery = ({ provider, repo }: { provider: string, repo: string }): string => new URLSearchParams({ provider, repo }).toString()

/** Tauri rejects with a plain string, everything else with an Error. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export const PROVIDER_NAME: Record<Provider, string> = { github: 'GitHub', gitlab: 'GitLab' }

/** `!12` on GitLab, `#12` on GitHub, as each writes it. */
export function requestMark(provider: Provider, number: number | string): string {
  return `${provider === 'gitlab' ? '!' : '#'}${number}`
}
