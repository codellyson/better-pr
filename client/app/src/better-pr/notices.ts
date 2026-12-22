import type { ReviewData } from '@pulls.review/core/types'
import type { RequestItem, RequestStatus, Run } from './api'
import type { Loaded } from './requests'
import { useLocalStorage } from '@vueuse/core'
import { computed, watch } from 'vue'
import { routeForRequest } from '../source-routes'
import { api, requestMark, requestQuery } from './api'
import { desktopNotify, isDesktop } from './desktop'
import { repoKey } from './inbox'
import { poll } from './poll'
import { loadRequests } from './requests'
import { ENDED, loadRuns, runs } from './runs'
import { isMine, session } from './session'

export interface Notice { id: string, at: number, title: string, body: string, to: string, read?: boolean }

/** What was known at the last look. Anything beyond it is news. */
export interface Known {
  at: number
  drafts: string[]
  mine: Record<string, Pick<RequestItem, 'provider' | 'repo' | 'number' | 'title' | 'updatedAt'>>
  runs: string[]
}

const PREFIX = 'better-pr:notices'
export const notices = useLocalStorage<Notice[]>(PREFIX, [])
const known = useLocalStorage<Known | null>(`${PREFIX}-known`, null, { serializer: { read: text => JSON.parse(text), write: value => JSON.stringify(value) } })
/** The Mac app asks macOS itself. A browser only allows asking after a click, so there it starts off. */
export const popups = useLocalStorage(`${PREFIX}-popups`, isDesktop)
export const unread = computed(() => notices.value.filter(notice => !notice.read).length)

const keyOf = (item: Pick<RequestItem, 'provider' | 'repo' | 'number'>) => `${repoKey(item)}:${item.number}`
const runKey = (run: Run) => `${run.id}:${run.state}`
const nameOf = (item: Pick<RequestItem, 'provider' | 'repo' | 'number'>) => `${item.repo.split('/').pop()} ${requestMark(item.provider, item.number)}`
const noticeFor = (item: Pick<RequestItem, 'provider' | 'repo' | 'number' | 'title'>, id: string, at: number, title: string, body = item.title): Notice =>
  ({ id: `${keyOf(item)}:${id}`, at, title: `${title} · ${nameOf(item)}`, body, to: routeForRequest(item.provider, item.repo, item.number) })

/** Teammates' requests that opened, or left draft, since the last look. */
export function newlyReady(items: RequestItem[], before: Known, mine: (item: RequestItem) => boolean): Notice[] {
  return items.filter(item => !item.draft && !mine(item) && (Date.parse(item.createdAt) > before.at || before.drafts.includes(keyOf(item))))
    .map(item => noticeFor(item, 'ready', Date.parse(item.updatedAt), `${item.author ?? 'Someone'} has a request to review`))
}

/** This person's own merges that ended since the last look. */
export function endedRuns(all: Run[], before: Known, me?: string): Notice[] {
  return all.filter(run => run.started_by === me && ENDED.has(run.state) && !before.runs.includes(runKey(run)))
    .map((run) => {
      const into = run.outcome === 'live_prod' ? run.promote_to : run.target
      const title = run.state === 'done' ? `Merged into ${into}` : run.merged_sha ? `Merged into ${run.target}, needs a look` : 'Did not merge'
      return noticeFor(run, runKey(run), run.updated_at, title, run.state === 'done' ? run.title : run.error ?? run.events.at(-1)?.message ?? run.title)
    })
}

/** What other people said on one of this person's requests since the last look. */
export function saidOn(item: Known['mine'][string], { threads, summaries }: Pick<ReviewData, 'threads' | 'summaries'>, since: number, mine: (login?: string) => boolean): Notice[] {
  const news = (at?: string, login?: string) => !!at && Date.parse(at) > since && !mine(login)
  return [
    ...threads.flatMap(thread => thread.comments).filter(comment => !comment.pending && news(comment.createdAt, comment.author?.login))
      .map(comment => noticeFor(item, `comment:${comment.id}`, Date.parse(comment.createdAt), `${comment.author?.login ?? 'Someone'} commented`, comment.body)),
    ...summaries.filter(review => news(review.submittedAt, review.author?.login) && (review.state !== 'commented' || review.body))
      .map(review => noticeFor(item, `review:${review.id}:${review.submittedAt}`, Date.parse(review.submittedAt!), `${review.author?.login ?? 'Someone'} ${{ approved: 'approved', changes_requested: 'asked for changes' }[review.state as string] ?? 'reviewed'}`, review.body || item.title)),
  ]
}

async function newsOnMine(loaded: Loaded, before: Known): Promise<Notice[]> {
  const open = new Map(loaded.items.map(item => [keyOf(item), item]))
  const found = await Promise.all(Object.entries(before.mine).map(async ([key, item]) => {
    const now = open.get(key)
    if (now?.updatedAt === item.updatedAt)
      return []
    const discussion = await api<ReviewData>(`/api/discussion?${requestQuery(item)}`).then(data => saidOn(item, data, before.at,
      login => !!session.value?.identities?.some(identity => identity.provider === item.provider && identity.login === login)), () => [])
    // Gone from the list: merged or closed, unless better-pr did it, which its run already tells.
    if (now || runs.value.some(run => keyOf(run) === key && run.merged_sha))
      return discussion
    const status = await api<RequestStatus>(`/api/status?${requestQuery(item)}`).catch(() => undefined)
    const ending = status?.merged ? 'Merged' : status?.state === 'closed' ? 'Closed' : undefined
    return ending ? [...discussion, noticeFor(item, ending, loaded.verifiedAt, ending)] : discussion
  }))
  return found.flat()
}

function popUp({ id, title, body, to }: Notice) {
  if (isDesktop)
    return void desktopNotify(title, body).catch(() => {})
  if (!('Notification' in window) || Notification.permission !== 'granted')
    return
  // The tag keeps two open tabs from announcing the same thing twice.
  const popup = new Notification(title, { body, tag: id, icon: '/favicon.svg' })
  popup.onclick = () => {
    window.focus()
    location.hash = to
    popup.close()
  }
}

function announce(found: Notice[]) {
  const fresh = found.filter(notice => !notices.value.some(old => old.id === notice.id)).sort((a, b) => b.at - a.at)
  if (!fresh.length)
    return
  notices.value = [...fresh, ...notices.value].slice(0, 30)
  if (!popups.value)
    return
  if (fresh.length > 3)
    popUp({ id: fresh[0]!.id, at: fresh[0]!.at, title: `${fresh.length} updates in better-pr`, body: fresh.map(notice => notice.title).join('\n'), to: '/' })
  else
    fresh.forEach(popUp)
}

const endedKeys = () => runs.value.filter(run => ENDED.has(run.state)).map(runKey)

/** Merges are followed closely while they run, so their ending does not wait for the next look. */
function lookAtRuns() {
  if (!known.value || !runs.value.length)
    return
  announce(endedRuns(runs.value, known.value, session.value?.member?.id))
  known.value = { ...known.value, runs: endedKeys() }
}

async function look() {
  const [loaded] = await Promise.all([loadRequests(), loadRuns()])
  if (!loaded)
    return
  const before = known.value
  if (before)
    announce([...newlyReady(loaded.items, before, isMine), ...await newsOnMine(loaded, before)])
  // A repository that could not be read this time keeps what was known about it.
  const unread = (key: string) => loaded.reconnect.some(provider => key.startsWith(`${provider}:`))
    || loaded.errors.some(error => key.includes(`:${error.split(': ')[0]}:`))
  known.value = {
    at: loaded.verifiedAt,
    drafts: [...loaded.items.filter(item => item.draft).map(keyOf), ...(before?.drafts ?? []).filter(unread)],
    mine: {
      ...Object.fromEntries(Object.entries(before?.mine ?? {}).filter(([key]) => unread(key))),
      ...Object.fromEntries(loaded.items.filter(isMine).map(({ provider, repo, number, title, updatedAt }) => [keyOf({ provider, repo, number }), { provider, repo, number, title, updatedAt }])),
    },
    runs: known.value?.runs ?? endedKeys(),
  }
}

/** Looks once a minute, also while the window is hidden: that is when a notification matters. */
export function watchForNews(): () => void {
  const looking = poll(look, () => 60_000, { whenHidden: true }), runsWatch = watch(runs, lookAtRuns)
  return () => {
    looking.stop()
    runsWatch()
  }
}

export async function setPopups(on: boolean): Promise<void> {
  popups.value = on && (isDesktop || ('Notification' in window && await Notification.requestPermission() === 'granted'))
}
/** The browser remembers a refusal, and asking again does nothing. */
export const popupsBlocked = () => !isDesktop && (!('Notification' in window) || Notification.permission === 'denied')
