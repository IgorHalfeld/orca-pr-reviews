// The plugin's worker: fetches your open PRs with the GitHub CLI, groups them into stacks and
// initiatives (src/model.ts), keeps the last snapshot in orca.storage so the panel draws at once,
// and starts agents on a stack. A save restarts it, so nothing lives only in memory.
import { execFile } from 'node:child_process'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildSnapshot, type RawPr } from './model'
import type { ListError, PrStack, Snapshot, StackAction } from './protocol'

export const SNAPSHOT_KEY = 'snapshot'

export const QUERY = `query($q: String!, $cursor: String) {
  viewer { login }
  search(query: $q, type: ISSUE, first: 50, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title url createdAt isDraft reviewDecision additions deletions
        baseRefName headRefName
        author { login }
        repository { name nameWithOwner }
        reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
        latestReviews(first: 20) { nodes { state author { login } } }
        reviewThreads(first: 100) { totalCount nodes { isResolved comments(last: 1) { nodes { author { login } } } } }
      }
    }
  }
}`

export const SEARCH = 'author:@me is:open is:pr archived:false sort:created-asc'

/** Orca may start the worker without the login shell's PATH, so try the usual install places too. */
const GH_CANDIDATES = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']

type Run = (file: string, args: string[]) => Promise<string>

export class GhError extends Error {
  constructor(
    readonly code: ListError['code'],
    message: string
  ) {
    super(message)
  }
}

const execRun: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { maxBuffer: 32 * 1024 * 1024, timeout: 60_000 }, (error, stdout, stderr) => {
      if (error) {
        Object.assign(error, { stderr: String(stderr) })
        reject(error)
      } else resolve(String(stdout))
    })
  })

/** Runs `gh api graphql` page by page; throws GhError with a message the panel can show. */
export async function fetchSnapshot(run: Run = execRun): Promise<Snapshot> {
  let login = ''
  const nodes: RawPr[] = []
  let cursor: string | null = null
  for (let page = 0; page < 10; page++) {
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `q=${SEARCH}`]
    if (cursor) args.push('-F', `cursor=${cursor}`)
    const out = await runGh(run, args)
    let parsed: {
      data?: {
        viewer: { login: string }
        search: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawPr[] }
      }
      errors?: { message: string }[]
    }
    try {
      parsed = JSON.parse(out)
    } catch {
      throw new GhError('gh_failed', 'gh returned something that is not JSON.')
    }
    if (!parsed.data) {
      throw new GhError('gh_failed', parsed.errors?.map((e) => e.message).join('; ') || 'GitHub returned no data.')
    }
    login = parsed.data.viewer.login
    nodes.push(...parsed.data.search.nodes)
    if (!parsed.data.search.pageInfo.hasNextPage) break
    cursor = parsed.data.search.pageInfo.endCursor
  }
  return buildSnapshot(login, nodes)
}

async function runGh(run: Run, args: string[]): Promise<string> {
  let missing = true
  for (const file of GH_CANDIDATES) {
    try {
      return await run(file, args)
    } catch (error) {
      const e = error as Error & { code?: string | number; stderr?: string }
      if (e.code === 'ENOENT') continue
      missing = false
      const stderr = (e.stderr ?? e.message ?? '').trim()
      if (/auth login|not logged|authenticat|HTTP 401|bad credentials/i.test(stderr)) {
        throw new GhError('gh_signed_out', 'The GitHub CLI is signed out. Run `gh auth login`, then Refresh.')
      }
      throw new GhError('gh_failed', `gh failed: ${stderr.split('\n')[0] || 'unknown error'}`)
    }
  }
  if (missing) {
    throw new GhError('gh_missing', 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then Refresh.')
  }
  throw new GhError('gh_failed', 'gh failed.')
}

export async function storedSnapshot(orca: OrcaWorkerApi): Promise<Snapshot | null> {
  const value = await orca.storage.get(SNAPSHOT_KEY)
  return value && typeof value === 'object' ? (value as unknown as Snapshot) : null
}

function findStack(snapshot: Snapshot | null, stackId: string): PrStack | undefined {
  return snapshot?.initiatives.flatMap((i) => i.stacks).find((s) => s.id === stackId)
}

export function stackPrompt(stack: PrStack, action: StackAction): string {
  const list = stack.prs
    .map((p, i) => `${i + 1}/${stack.prs.length}. #${p.number} ${p.title} (${p.base} <- ${p.head}) ${p.url}`)
    .join('\n')
  const intro = `Stack "${stack.name}" in ${stack.repoFull}, ${stack.prs.length} PR${stack.prs.length === 1 ? '' : 's'}, bottom to top:\n${list}`
  if (action === 'review') {
    return `${intro}\n\nReview this stack PR by PR, bottom to top. Read each PR's own diff with \`gh pr diff <number> --repo ${stack.repoFull}\` (each PR's diff is against the PR below it) and its description. For each PR, list correctness bugs, risky changes and missing tests, with file:line references, then give an overall verdict for the stack. Do not post anything on GitHub.`
  }
  return `${intro}\n\nAddress the review comments on this stack. For each PR, bottom to top, read the unresolved review threads (\`gh api graphql\` on reviewThreads, or \`gh pr view <number> --repo ${stack.repoFull} --comments\`), check out its branch (${stack.prs.map((p) => p.head).join(', ')}), make the fixes the comments ask for, and commit on that branch; when a lower branch changes, rebase the branches above it. Draft a short reply for each thread. Do not push, reply on GitHub or resolve threads until I confirm.`
}

interface WorkspaceRow {
  id: string
  name: string
  project?: string | null
  projectId?: string | null
  path: string
  branch: string | null
  kind: 'worktree' | 'folder'
}

/** The workspace to start in: one on a branch of the stack (top first), else the repo's checkout. */
export async function pickWorkspace(orca: OrcaWorkerApi, stack: PrStack): Promise<WorkspaceRow> {
  const [{ workspaces }, { projects }] = await Promise.all([
    orca.host.call('workspace.list', {}),
    orca.host.call('project.list', {})
  ])
  const repo = stack.repo.toLowerCase()
  const baseName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1)?.toLowerCase() ?? ''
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

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('prs.list', async () => {
    try {
      const snapshot = await fetchSnapshot()
      await orca.storage.set(SNAPSHOT_KEY, snapshot as never)
      return { snapshot, error: null }
    } catch (error) {
      const e = error instanceof GhError ? error : new GhError('gh_failed', String((error as Error)?.message ?? error))
      orca.log(`prs.list failed: ${e.code}: ${e.message}`)
      return { snapshot: await storedSnapshot(orca), error: { code: e.code, message: e.message } }
    }
  })

  orca.panels.handle('prs.launch', async ({ stackId, action }) => {
    const stack = findStack(await storedSnapshot(orca), stackId)
    if (!stack) throw Object.assign(new Error('That stack is gone. Refresh and try again.'), { code: 'not_found' })
    const workspace = await pickWorkspace(orca, stack)
    const { terminalId } = await orca.host.call('agent.launch', {
      workspaceId: workspace.id,
      agent: 'claude',
      prompt: stackPrompt(stack, action)
    })
    return { terminalId, workspace: workspace.name }
  })
}
