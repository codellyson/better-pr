import { useLocalStorage } from '@vueuse/core'
import { computed, ref, shallowRef } from 'vue'
import { api } from './api'
import { desktopMayNotify, desktopNotify, isDesktop, onDesktopOpen } from './desktop'
import { poll } from './poll'

/** Written by the server, which watches the repositories whether or not better-pr is open. */
export interface Notice { id: string, at: number, foundAt: number, title: string, body: string, path: string, read: number }

export const notices = shallowRef<Notice[]>([])
export const unread = computed(() => notices.value.filter(notice => !notice.read).length)

/** The Mac app shows its own, starting on. A browser is pushed to by the server, once someone allows it. */
const onThisMac = useLocalStorage('better-pr:notices-popups', true)
const pushed = ref(false)
export const popups = computed(() => isDesktop ? onThisMac.value : pushed.value)

/** The newest notice this Mac has shown, so opening the app does not repeat old ones. */
const shown = useLocalStorage<number | null>('better-pr:notices-shown', null, { serializer: { read: Number, write: String } })

/** What this Mac has yet to show: one each, or a single summary when there are many. */
export function toShow(all: Notice[], since: number): Pick<Notice, 'id' | 'title' | 'body' | 'path'>[] {
  const fresh = all.filter(notice => !notice.read && notice.foundAt > since)
  return fresh.length > 3 ? [{ id: fresh[0]!.id, path: '/', title: `${fresh.length} updates in better-pr`, body: fresh.map(notice => notice.title).join('\n') }] : fresh.toReversed()
}

async function load() {
  const result = await api<{ items: Notice[] }>('/api/notices').catch(() => undefined)
  if (!result)
    return
  notices.value = result.items
  if (!isDesktop)
    return
  if (popups.value && shown.value !== null)
    toShow(result.items, shown.value).forEach(notice => void desktopNotify(notice).catch(console.error))
  shown.value = Math.max(shown.value ?? 0, ...result.items.map(notice => notice.foundAt))
}

export function markRead(id?: string): void {
  notices.value = notices.value.map(notice => !id || notice.id === id ? { ...notice, read: 1 } : notice)
  void api('/api/notices/read', 'POST', { id }).catch(() => {})
}

/** Keeps the bell current. The Mac app looks while hidden too: that is when a pop-up matters. */
export function watchForNews(): () => void {
  const looking = poll(load, () => 20_000, { whenHidden: isDesktop })
  const opening = isDesktop ? onDesktopOpen(path => location.hash = path) : undefined
  void allowedOnMac()
  const onMessage = ({ data }: MessageEvent) => {
    if (data.type === 'open')
      location.hash = data.path
    void looking.now()
  }
  navigator.serviceWorker?.addEventListener('message', onMessage)
  if (canPush())
    void navigator.serviceWorker.getRegistration().then(async (registration) => {
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription && Notification.permission === 'granted')
        await share(subscription)
    }).catch(() => {})
  return () => {
    looking.stop()
    void opening?.then(end => end())
    navigator.serviceWorker?.removeEventListener('message', onMessage)
  }
}

const refusedOnMac = ref(false)
/** Asked again whenever the bell opens: the answer can change in System Settings. */
export async function allowedOnMac() {
  if (!isDesktop || !onThisMac.value)
    return
  refusedOnMac.value = !await desktopMayNotify().catch(() => false)
}

const canPush = () => !isDesktop && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function share(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON()
  await api('/api/push', 'POST', { endpoint, ...keys })
  pushed.value = true
}

/** Throws when the browser would not subscribe. */
export async function setPopups(on: boolean): Promise<void> {
  if (isDesktop) {
    onThisMac.value = on
    return allowedOnMac()
  }
  // Asked first: Safari only allows it directly after the click.
  if (on && await Notification.requestPermission() !== 'granted')
    return
  if (!on)
    return stopPush()
  const [{ key }, registration] = await Promise.all([api<{ key: string }>('/api/push'), navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready)])
  // One made for another server key can never be used again.
  await (await registration.pushManager.getSubscription())?.unsubscribe()
  await share(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
}

/** Also on signing out: the next person here must not hear this person's news. */
export async function stopPush(): Promise<void> {
  if (!canPush())
    return
  const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()
  if (subscription) {
    await api('/api/push', 'DELETE', { endpoint: subscription.endpoint })
    await subscription.unsubscribe()
  }
  pushed.value = false
}

/** Why notifications cannot be turned on here, if they cannot. A browser remembers a refusal, and asking again does nothing. */
export function popupsBlocked(): string | undefined {
  if (isDesktop)
    return onThisMac.value && refusedOnMac.value ? 'macOS blocks these. Allow better-pr in System Settings, Notifications.' : undefined
  // iPhones and iPads only allow it from the Home Screen, and hide it everywhere else.
  if (!canPush() && /iPhone|iPad/.test(navigator.userAgent))
    return 'Add better-pr to your Home Screen from the Share menu, then turn this on there.'
  if (!canPush())
    return 'This browser cannot receive notifications.'
  if (Notification.permission === 'denied')
    return 'Your browser blocks these. Allow notifications for this site in its settings.'
}
