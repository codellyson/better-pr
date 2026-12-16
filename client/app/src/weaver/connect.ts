import type { Provider } from './api'
import { shallowRef } from 'vue'
import { api, messageOf } from './api'
import { desktopCancelSignIn, desktopSignIn, isDesktop, onDesktopSignIn } from './desktop'

/** The account being approved on GitHub or GitLab right now. */
export const connecting = shallowRef<Provider>()
export const connectError = shallowRef('')

const REASONS: Record<string, string> = {
  cancelled: 'Cancelled. Nothing was connected.',
  expired: 'That took too long. Try again.',
  failed: 'Sign-in did not finish. Try again.',
  busy: 'Finish or stop your active runs before switching accounts.',
}

/** Signs in, or connects the account to whoever is signed in. Ends on the page it started from. */
export async function connect(provider: Provider): Promise<void> {
  connecting.value = provider
  connectError.value = ''
  try {
    if (isDesktop)
      await desktopSignIn(provider)
    else
      location.assign((await api<{ url: string }>('/auth/start', 'POST', { provider, returnTo: location.hash })).url)
  }
  catch (error) {
    ended(messageOf(error))
  }
}

export function cancelConnect(): void {
  connecting.value = undefined
  void desktopCancelSignIn()
}

function ended(reason: string): void {
  connecting.value = undefined
  connectError.value = REASONS[reason] ?? reason
}

/** Picks up how a sign-in ended, once at startup. */
export function listenForSignIn(): void {
  if (isDesktop) {
    void onDesktopSignIn(reason => reason ? ended(reason) : location.reload())
    return
  }
  const reason = new URLSearchParams(location.search).get('auth')
  if (reason) {
    ended(REASONS[reason] ?? REASONS.failed!)
    history.replaceState(history.state, '', `${location.pathname}${location.hash}`)
  }
  // Going back from GitHub or GitLab can revive this page as it was left, still waiting.
  window.addEventListener('pageshow', event => event.persisted && (connecting.value = undefined))
}
