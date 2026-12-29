import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'

export const isDesktop = isTauri()

/** The release page rather than the .dmg: it says how to get past macOS blocking the first open. */
export const MAC_APP_URL = 'https://github.com/codellyson/better-pr/releases/latest'

/** The session token lives in the Keychain and never reaches this page: Rust adds it to the request. */
export function desktopRequest(path: string, method: string, body?: unknown): Promise<{ status: number, body: unknown }> {
  return invoke('api', { path, method, body: body ?? null })
}

export function desktopSignIn(provider: string): Promise<void> {
  return invoke('sign_in', { provider })
}

/** Forgets the sign-in waiting in the browser: finishing it there no longer does anything here. */
export function desktopCancelSignIn(): Promise<void> {
  return invoke('cancel_sign_in')
}

/** Asks the person the first time. Afterwards it only says what they chose. */
export function desktopMayNotify(): Promise<boolean> {
  return invoke('may_notify')
}

export function desktopNotify(notice: { id: string, title: string, body: string, path: string }): Promise<void> {
  return invoke('notify', { id: notice.id, title: notice.title, body: notice.body, path: notice.path })
}

/** Fires with the page of a notification someone clicked. */
export function onDesktopOpen(handler: (path: string) => void): Promise<() => void> {
  return listen<string>('open', event => handler(event.payload))
}

export function desktopOpensAtLogin(): Promise<boolean> {
  return invoke('opens_at_login')
}

export function desktopSetOpensAtLogin(on: boolean): Promise<void> {
  return invoke('set_opens_at_login', { on })
}

/** The version waiting to be installed, if there is one. */
export function desktopNewerVersion(): Promise<string | null> {
  return invoke('newer_version')
}

/** Restarts the app when it is done, so it only ever returns with an error. */
export function desktopUpdate(): Promise<void> {
  return invoke('update')
}

export function desktopSignOut(): Promise<void> {
  return invoke('sign_out')
}

/** Fires when the browser hands the sign-in back to the app; `error` is a reason code or a message. */
export function onDesktopSignIn(handler: (error: string | null) => void): Promise<() => void> {
  return listen<string | null>('sign-in', event => handler(event.payload))
}

/** The app window has no tabs or back button, so links to other sites open in the browser. */
export function openLinksOutside(): void {
  if (!isDesktop)
    return
  document.addEventListener('click', (event) => {
    const link = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement)
    if (!link || !/^https?:$/.test(link.protocol) || link.origin === location.origin)
      return
    event.preventDefault()
    void openUrl(link.href)
  })
}
