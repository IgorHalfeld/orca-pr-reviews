// Finding the Orca workspace to start an agent in for a stack.
import type { OrcaWorkerApi } from 'orca/worker'
import type { PrStack } from '../protocol'

export interface WorkspaceRow {
  id: string
  name: string
  project?: string | null
  projectId?: string | null
  path: string
  branch: string | null
  kind: 'worktree' | 'folder'
}

const baseName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)?.toLowerCase() ?? ''

/** A workspace on a branch of the stack (top first), else the repository's own checkout. */
export async function pickWorkspace(orca: OrcaWorkerApi, stack: PrStack): Promise<WorkspaceRow> {
  const [{ workspaces }, { projects }] = await Promise.all([
    orca.host.call('workspace.list', {}),
    orca.host.call('project.list', {})
  ])
  const repo = stack.repo.toLowerCase()
  const projectIds = new Set(
    projects.filter((p) => p.kind === 'git' && (p.name.toLowerCase() === repo || baseName(p.path) === repo)).map((p) => p.id)
  )
  const projectPaths = new Set(projects.filter((p) => projectIds.has(p.id)).map((p) => p.path))
  const inRepo = (workspaces as WorkspaceRow[]).filter(
    (w) => (w.projectId && projectIds.has(w.projectId)) || (w.project ?? '').toLowerCase() === repo
  )
  if (inRepo.length === 0) {
    throw Object.assign(new Error(`No Orca project for ${stack.repoFull}. Add the repository to Orca first.`), {
      code: 'no_workspace'
    })
  }
  for (const pr of [...stack.prs].reverse()) {
    const hit = inRepo.find((w) => w.branch === pr.head)
    if (hit) return hit
  }
  return inRepo.find((w) => projectPaths.has(w.path)) ?? inRepo[0]
}
