import type { Provider, RequestItem } from './api'
import { shallowRef } from 'vue'
import { api, messageOf, reportLost, setCsrf, whenSignedOut } from './api'
import { desktopSignOut, isDesktop } from './desktop'
import { stopPush } from './notices'

export interface Watch { provider: Provider, path: string, pinned: number }

export interface Session {
  signedIn: boolean
  providers: Provider[]
  csrf?: string | null
  member?: { id: string, name: string }
  identities?: { provider: Provider, login: string }[]
  watches?: Watch[]
  reconnect?: Provider[]
}

export const session = shallowRef<Session>()
export const sessionError = shallowRef<string>()

export const isMine = (item: Pick<RequestItem, 'provider' | 'author'>): boolean =>
  !!session.value?.identities?.some(identity => identity.provider === item.provider && identity.login === item.author)

export async function loadSession(): Promise<void> {
  sessionError.value = undefined
  try {
    const loaded = await api<Session>('/api/bootstrap')
    setCsrf(loaded.csrf)
    session.value = loaded
    reportLost(loaded.reconnect)
  }
  catch (error) {
    sessionError.value = messageOf(error)
  }
}

/** Moves it at once, and back if the server did not take it. */
export async function setPinned(watch: Watch, pinned: number): Promise<void> {
  const show = (value: number) => {
    session.value = { ...session.value!, watches: session.value!.watches?.map(other => other.provider === watch.provider && other.path === watch.path ? { ...other, pinned: value } : other) }
  }
  show(pinned)
  try {
    await api('/api/watches/pin', 'POST', { provider: watch.provider, repo: watch.path, pinned })
  }
  catch (error) {
    show(watch.pinned)
    throw error
  }
}

whenSignedOut(() => void loadSession())

export async function signOut(): Promise<void> {
  await stopPush().catch(() => {})
  await api('/api/signout', 'POST')
  if (isDesktop)
    await desktopSignOut()
  // Cached diffs are private code; they must not outlive the session on a shared machine.
  indexedDB.deleteDatabase('diffs-cache')
  for (const key of Object.keys(localStorage).filter(key => key.startsWith('better-pr:notices')))
    localStorage.removeItem(key)
  location.hash = ''
  location.reload()
}
