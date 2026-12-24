import type { Provider, Run } from './api'
import { createSharedComposable, useIntervalFn, useNow } from '@vueuse/core'
import { shallowRef } from 'vue'
import { api, messageOf, reportLost } from './api'
import { poll } from './poll'

export const runs = shallowRef<Run[]>([])
export const runsError = shallowRef<string>()

export const ENDED = new Set(['done', 'failed', 'stopped', 'needs_confirmation'])
export const isActive = (run: Run) => !ENDED.has(run.state)

export async function loadRuns(): Promise<void> {
  try {
    const result = await api<{ runs: Run[], reconnect: Provider[] }>('/api/runs')
    runs.value = result.runs
    reportLost(result.reconnect)
    runsError.value = undefined
  }
  catch (error) {
    runsError.value = messageOf(error)
  }
}

/** Starts merging exactly `headSHA`; the server refuses if newer commits arrived. */
export async function startRun(request: { provider: Provider, repo: string, number: number, headSHA: string, destination: Run['destination'], confirmProduction?: true, promoteTo?: string, devSHA?: string, prodSHA?: string }): Promise<void> {
  const started = await api<Run>('/api/runs', 'POST', request)
  runs.value = [started, ...runs.value]
  void loadRuns()
}

/** Keeps `runs` fresh: closely while something is moving, loosely otherwise. Returns a stop function. */
export function watchRuns(): () => void {
  return poll(loadRuns, () => runs.value.some(isActive) ? 4_000 : 15_000).stop
}

export interface Station { label: string, state: 'passed' | 'current' | 'stopped' | 'ahead' }

const STEP: Record<string, number> = {
  waiting_source: 0,
  merging_target: 1,
  waiting_target: 2,
  creating_promotion: 3,
  waiting_promotion: 3,
  merging_prod: 3,
  waiting_prod: 4,
}

/** A run as stations on a line: where it has been, where it is, and where it stopped. */
export function stationsOf(run: Run): Station[] {
  const labels = ['Checks', run.target, `${run.target} checks`, ...(run.destination === 'prod' ? [run.promote_to!, `${run.promote_to} checks`] : [])]
  // An ended run's own state says nothing about position; the last step it logged does.
  const last = run.events.map(event => STEP[event.state]).filter(step => step !== undefined).at(-1) ?? 0
  return labels.map((label, i) => ({
    label,
    state: run.state === 'done' || i < last ? 'passed' : i > last ? 'ahead' : isActive(run) ? 'current' : 'stopped',
  }))
}

const WAITING = new Set(['waiting_source', 'waiting_target', 'waiting_promotion', 'waiting_prod'])

/** Where each state starts on the drawn line, in percent, and how far its checks can carry it. */
const REACH: Record<Run['destination'], Record<string, [from: number, to: number]>> = {
  dev: { waiting_source: [8, 36], merging_target: [52, 52], waiting_target: [70, 95] },
  prod: {
    waiting_source: [6, 21], merging_target: [31, 31], waiting_target: [41, 51],
    creating_promotion: [52, 52], waiting_promotion: [53, 61], merging_prod: [71, 71], waiting_prod: [81, 96],
  },
}

/**
 * How far along the line a run is, in percent. Neither provider says how far one check is,
 * so it creeps towards the end of its stretch, and jumps ahead when checks pass.
 */
export function headOf(run: Run, now: number): number {
  if (run.state === 'done')
    return 100
  const last = run.events.findLast(event => event.state in REACH[run.destination])
  const [from, to] = REACH[run.destination][last?.state ?? 'waiting_source']!
  if (!isActive(run))
    return from
  const passed = run.checks.length ? run.checks.filter(check => check.state === 'passed').length / run.checks.length : 0
  const creep = 1 - Math.exp(-Math.max(0, now - last!.at) / 90_000)
  return from + (to - from) * (passed + (1 - passed) * creep * 0.8)
}

/** What a run is doing, and the check that holds it up. */
export function nowDoing(run: Run): { text: string, waitingFor?: string } {
  const into = run.state.endsWith('prod') || run.outcome === 'live_prod' ? run.promote_to : run.target
  if (run.state === 'done')
    return { text: `Merged into ${into}` }
  if (run.state.startsWith('merging'))
    return { text: `Merging into ${into}` }
  if (!WAITING.has(run.state) || !run.checks.length)
    return { text: run.events.at(-1)?.message ?? '' }
  const count = `${run.checks.filter(check => check.state === 'passed').length} of ${run.checks.length} checks passed`
  const waiting = run.checks.filter(check => check.state === 'pending')
  return {
    text: ['waiting_target', 'waiting_prod'].includes(run.state) ? `In ${into}. ${count}` : count,
    waitingFor: (waiting.find(check => check.running) ?? waiting[0])?.name,
  }
}

/** `0:48`, or `1:02:05` past an hour. */
export function tookOf(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}:${two(seconds % 60)}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(seconds % 60)}`
}

/** One clock for every run on screen. */
export const useClock = createSharedComposable(() => useNow({ scheduler: tick => useIntervalFn(tick, 1000) }))
