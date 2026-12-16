import type { Provider } from './api'
import { shallowRef } from 'vue'
import { api, messageOf, setCsrf, whenSignedOut } from './api'
import { desktopSignOut, isDesktop } from './desktop'

export interface Session {
  signedIn: boolean
  providers: Provider[]
  /** Nobody has joined yet: the first person in needs the bootstrap code. */
  firstMember?: boolean
  csrf?: string | null
  member?: { id: string, name: string, role: 'admin' | 'member' }
  identities?: { provider: Provider, login: string }[]
  watches?: { provider: Provider, path: string }[]
}

export const session = shallowRef<Session>()
export const sessionError = shallowRef<string>()

export async function loadSession(): Promise<void> {
  sessionError.value = undefined
  try {
    const loaded = await api<Session>('/api/bootstrap')
    setCsrf(loaded.csrf)
    session.value = loaded
  }
  catch (error) {
    sessionError.value = messageOf(error)
  }
}

whenSignedOut(() => void loadSession())

export async function signOut(): Promise<void> {
  await api('/api/signout', 'POST')
  if (isDesktop)
    await desktopSignOut()
  // Cached diffs are private code; they must not outlive the session on a shared machine.
  indexedDB.deleteDatabase('diffs-cache')
  location.hash = ''
  location.reload()
}
