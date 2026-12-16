import type { Provider, Run } from './api'
import { shallowRef } from 'vue'
import { api, messageOf, reportLost } from './api'
import { poll } from './poll'

export const runs = shallowRef<Run[]>([])
export const runsError = shallowRef<string>()

const ENDED = new Set(['done', 'failed', 'stopped', 'needs_confirmation'])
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
