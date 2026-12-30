import type { RequestStatus } from './api'
import { PROVIDER_NAME } from './api'

export interface Verdict {
  tone: 'good' | 'busy' | 'bad' | 'muted'
  text: string
  canShip: boolean
}

const MERGE_STATUS: Record<string, string> = {
  conflict: 'There is a merge conflict.',
  dirty: 'There is a merge conflict.',
  need_rebase: 'It needs a rebase.',
  not_approved: 'It needs approval.',
  requested_changes: 'Changes were requested.',
  discussions_not_resolved: 'Some threads are still open.',
  ci_must_pass: 'Its pipeline has to pass first.',
  blocked: 'A review or a required check is missing.',
}

/** What stands between this request and its target branch, in one line. The server checks all of it again before merging. */
export function verdictOf(status: RequestStatus): Verdict {
  const provider = PROVIDER_NAME[status.provider]
  const no = (text: string, tone: Verdict['tone'] = 'bad') => ({ tone, text, canShip: false })
  if (status.merged)
    return no(`Merged into ${status.target}`, 'good')
  if (status.state === 'closed')
    return no('Closed without merging', 'muted')
  if (status.draft)
    return no(`Draft. Mark it ready on ${provider} first.`, 'muted')
  if (status.checks.state === 'failed')
    return no(status.provider === 'gitlab' ? 'Checks failed. Push a fix, or run the pipeline again.' : 'Checks failed. Push a fix to ship this.')
  if (status.checks.state === 'manual' && !status.mergeable)
    return no(`A manual pipeline step is waiting on ${provider}.`)
  if (status.checks.state === 'skipped' && !status.mergeable)
    return no('The pipeline was skipped. Run it to ship this.')
  if (status.mergeable === false && !status.heldByChecks)
    return no(MERGE_STATUS[status.mergeStatus ?? ''] ?? `${provider} can't merge this yet.`)
  if (status.mergeable === null || status.checks.state === 'pending')
    return { tone: 'busy', text: 'Checks are running. better-pr merges once they pass.', canShip: true }
  if (status.checks.state === 'missing') {
    if (!status.heldByChecks)
      return { tone: 'good', text: 'Ready to merge. No checks on it.', canShip: true }
    // Held, yet nothing will ever run here: something else is missing, such as a review.
    return status.checks.expected ? { tone: 'busy', text: 'Its required checks have not started. better-pr waits 5 minutes for them.', canShip: true } : no(MERGE_STATUS[status.mergeStatus ?? '']!)
  }
  if (status.checks.state !== 'passed')
    return { tone: 'good', text: 'Ready to merge', canShip: true }
  return { tone: 'good', text: 'Checks passed', canShip: true }
}
