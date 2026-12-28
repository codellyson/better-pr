export interface Commit { sha: string, title: string, message: string }

/** What to call a request nobody has named yet, the way GitHub does: its one commit, or else its branch. */
export function draftFrom(branch: string, commits: Commit[]): { title: string, description: string } {
  if (commits.length === 1)
    return { title: commits[0]!.title, description: commits[0]!.message.split('\n').slice(1).join('\n').trim() }
  const words = branch.split('/').at(-1)!.replace(/[-_]+/g, ' ').trim()
  return { title: words.charAt(0).toUpperCase() + words.slice(1), description: commits.map(commit => `- ${commit.title}`).join('\n') }
}

/** The branches that share a preference: everything under the same prefix, such as `feat/`, or else this one branch. */
export function branchesLike(branch: string): string {
  return branch.includes('/') ? branch.slice(0, branch.indexOf('/') + 1) : branch
}

/** Where a branch goes unless the person says otherwise: where they keep sending ones like it, or else the default branch. */
export function targetFor(from: string | undefined, targets: Record<string, string>, defaultBranch?: string): string | undefined {
  return [from && targets[branchesLike(from)], defaultBranch].find(target => target && target !== from) || undefined
}
