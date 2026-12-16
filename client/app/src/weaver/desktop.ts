import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { openUrl } from '@tauri-apps/plugin-opener'

export const isDesktop = isTauri()

/** The session token lives in the Keychain and never reaches this page: Rust adds it to the request. */
export function desktopRequest(path: string, method: string, body?: unknown): Promise<{ status: number, body: unknown }> {
  return invoke('api', { path, method, body: body ?? null })
}

export function desktopSignIn(provider: string): Promise<void> {
  return invoke('sign_in', { provider })
}

export function desktopSignOut(): Promise<void> {
  return invoke('sign_out')
}

/** The Weaver server this app talks to, for the things only the website does. */
export function desktopServer(): Promise<string> {
  return invoke('server')
}

/** Fires when the browser hands the sign-in back to the app; `error` is set when it could not be completed. */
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
