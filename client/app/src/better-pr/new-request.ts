export interface Commit { sha: string, title: string, message: string }

/** What to call a request nobody has named yet, the way GitHub does: its one commit, or else its branch. */
export function draftFrom(branch: string, commits: Commit[]): { title: string, description: string } {
  if (commits.length === 1)
    return { title: commits[0]!.title, description: commits[0]!.message.split('\n').slice(1).join('\n').trim() }
  const words = branch.split('/').at(-1)!.replace(/[-_]+/g, ' ').trim()
  return { title: words.charAt(0).toUpperCase() + words.slice(1), description: commits.map(commit => `- ${commit.title}`).join('\n') }
}
