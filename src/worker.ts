// The plugin's worker: fetches your PRs with the GitHub CLI for the panel's filters, groups them
// into stacks and initiatives (src/model.ts), keeps the last snapshot in orca.storage so the panel
// draws at once, and starts agents on a stack or hands it to an Orca bot. A save restarts it, so
// nothing lives only in memory.
import { execFile } from 'node:child_process'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildSnapshot, searchQuery, type RawPr } from './model'
import type {
  Accounts,
  AgentKind,
  Bot,
  Filters,
  ListError,
  PrStack,
  ReviewTarget,
  Snapshot,
  StackAction
} from './protocol'

export const SNAPSHOT_KEY = 'snapshot'
export const ACCOUNTS_KEY = 'accounts'
export const BOTS_KEY = 'bots'

export const QUERY = `query($q: String!, $cursor: String) {
  viewer { login }
  search(query: $q, type: ISSUE, first: 50, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title url createdAt state isDraft reviewDecision additions deletions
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

/** Orca may start the worker without the login shell's PATH, so try the usual install places too. */
const GH_CANDIDATES = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']
const ORCA_CANDIDATES = () =>
  [process.env.ORCA_CLI_COMMAND, 'orca', '/Applications/Orca.app/Contents/Resources/bin/orca'].filter(
    (c): c is string => Boolean(c)
  )

export type Run = (file: string, args: string[]) => Promise<string>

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

let run: Run = execRun
/** Tests swap the process runner; Orca never calls this. */
export function setRunner(next: Run | null): void {
  run = next ?? execRun
}

type ExecError = Error & { code?: string | number; stderr?: string }

/** Runs the first candidate that exists; ENOENT moves on, any other failure is returned. */
async function runFirst(candidates: string[], args: string[]): Promise<string> {
  let lastError: ExecError | null = null
  for (const file of candidates) {
    try {
      return await run(file, args)
    } catch (error) {
      const e = error as ExecError
      if (e.code === 'ENOENT') continue
      lastError = e
      break
    }
  }
  throw lastError ?? Object.assign(new Error('not found'), { code: 'ENOENT' })
}

async function runGh(args: string[]): Promise<string> {
  try {
    return await runFirst(GH_CANDIDATES, args)
  } catch (error) {
    const e = error as ExecError
    if (e.code === 'ENOENT') {
      throw new GhError('gh_missing', 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then Refresh.')
    }
    const stderr = (e.stderr || e.message || '').trim()
    if (/auth login|not logged|authenticat|HTTP 401|bad credentials/i.test(stderr)) {
      throw new GhError('gh_signed_out', 'The GitHub CLI is signed out. Run `gh auth login`, then Refresh.')
    }
    throw new GhError('gh_failed', `gh failed: ${stderr.split('\n')[0] || 'unknown error'}`)
  }
}

/** Runs `gh api graphql` page by page for the filters; throws GhError with a message the panel can show. */
export async function fetchSnapshot(filters: Filters, now = Date.now()): Promise<Snapshot> {
  let search: string
  try {
    search = searchQuery(filters, now)
  } catch (error) {
    throw new GhError('bad_filters', (error as Error).message)
  }
  let login = ''
  const nodes: RawPr[] = []
  let cursor: string | null = null
  for (let page = 0; page < 10; page++) {
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `q=${search}`]
    if (cursor) args.push('-F', `cursor=${cursor}`)
    const out = await runGh(args)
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
  return buildSnapshot(login, nodes, filters, search, now)
}

export async function fetchAccounts(): Promise<Accounts> {
  const [login, orgs] = await Promise.all([
    runGh(['api', 'user', '--jq', '.login']),
    runGh(['api', 'user/orgs', '--paginate', '--jq', '.[].login'])
  ])
  const names = orgs.split('\n').map((s) => s.trim()).filter(Boolean)
  return { login: login.trim(), orgs: [...new Set(names)].sort((a, b) => a.localeCompare(b)) }
}

/** `orca bot list --json`, through ORCA_CLI_COMMAND or `orca` on PATH. */
export async function fetchBots(): Promise<Bot[]> {
  const out = await runFirst(ORCA_CANDIDATES(), ['bot', 'list', '--json'])
  const parsed = JSON.parse(out) as {
    ok?: boolean
    result?: { bots?: { name: string; specialty?: string; paused?: boolean }[] }
    error?: { message?: string }
  }
  if (!parsed.ok) throw new Error(parsed.error?.message || 'orca bot list failed.')
  return (parsed.result?.bots ?? []).map((b) => ({ name: b.name, specialty: b.specialty ?? '', paused: Boolean(b.paused) }))
}

export async function storedSnapshot(orca: OrcaWorkerApi): Promise<Snapshot | null> {
  const value = await orca.storage.get(SNAPSHOT_KEY)
  return value && typeof value === 'object' ? (value as unknown as Snapshot) : null
}

function findStack(snapshot: Snapshot | null, stackId: string): PrStack | undefined {
  return snapshot?.initiatives.flatMap((i) => i.stacks).find((s) => s.id === stackId)
}

function stackList(stack: PrStack): string {
  const count = stack.prs.length
  const lines = stack.prs.map(
    (p, i) => `${i + 1}/${count}. #${p.number} ${p.title} (${p.base} <- ${p.head}) ${p.url}`
  )
  const kind = count === 1 ? 'PR' : `Stack "${stack.name}"`
  return `${kind} in ${stack.repoFull}, ${count} PR${count === 1 ? '' : 's'}, bottom to top:\n${lines.join('\n')}`
}

export function stackPrompt(stack: PrStack, action: StackAction): string {
  const intro = stackList(stack)
  if (action === 'review') {
    return `${intro}\n\nReview this stack PR by PR, bottom to top. Read each PR's own diff with \`gh pr diff <number> --repo ${stack.repoFull}\` (each PR's diff is against the PR below it) and its description. For each PR, list correctness bugs, risky changes and missing tests, with file:line references, then give an overall verdict for the stack. Do not post anything on GitHub.`
  }
  return `${intro}\n\nAddress the review comments on this stack. For each PR, bottom to top, read the unresolved review threads (\`gh api graphql\` on reviewThreads, or \`gh pr view <number> --repo ${stack.repoFull} --comments\`), check out its branch (${stack.prs.map((p) => p.head).join(', ')}), make the fixes the comments ask for, and commit on that branch; when a lower branch changes, rebase the branches above it. Draft a short reply for each thread. Do not push, reply on GitHub or resolve threads until I confirm.`
}

function prRange(stack: PrStack): string {
  const nums = stack.prs.map((p) => p.number)
  return nums.length === 1 ? `#${nums[0]}` : `#${Math.min(...nums)}–#${Math.max(...nums)}`
}

/** The handoff a bot gets for Start Review: what to review and every PR URL. */
export function botHandoff(stack: PrStack): { subject: string; body: string } {
  return {
    subject: `Review ${stack.prs.length === 1 ? 'PR' : 'stack'}: ${stack.name} (${stack.repoFull} ${prRange(stack)})`,
    body: `Please review ${stack.prs.length === 1 ? 'this PR' : 'this stack of PRs, bottom to top; each PR\'s diff is against the PR below it'}.\n\n${stackList(stack)}`
  }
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

const AGENTS: AgentKind[] = ['claude', 'codex']
const AGENT_NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex' }

async function launchAgent(orca: OrcaWorkerApi, stack: PrStack, action: StackAction, agent: AgentKind) {
  const workspace = await pickWorkspace(orca, stack)
  await orca.host.call('agent.launch', { workspaceId: workspace.id, agent, prompt: stackPrompt(stack, action) })
  return { message: `${AGENT_NAME[agent]} started in ${workspace.name}.` }
}

async function sendToBot(stack: PrStack, bot: string) {
  const { subject, body } = botHandoff(stack)
  try {
    await runFirst(ORCA_CANDIDATES(), [
      'orchestration', 'send', '--to', `bot:${bot}`, '--type', 'handoff', '--subject', subject, '--body', body, '--json'
    ])
  } catch (error) {
    const e = error as ExecError
    const why = e.code === 'ENOENT' ? 'the orca CLI was not found' : (e.stderr || e.message || '').trim().split('\n')[0]
    throw Object.assign(new Error(`Could not send to ${bot}: ${why}`), { code: 'bot_send_failed' })
  }
  return { message: `Sent to ${bot}.` }
}

const toListError = (error: unknown): ListError =>
  error instanceof GhError
    ? { code: error.code, message: error.message }
    : { code: 'gh_failed', message: String((error as Error)?.message ?? error) }

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('prs.list', async ({ filters }) => {
    try {
      const snapshot = await fetchSnapshot(filters)
      await orca.storage.set(SNAPSHOT_KEY, snapshot as never)
      return { snapshot, error: null }
    } catch (error) {
      const e = toListError(error)
      orca.log(`prs.list failed: ${e.code}: ${e.message}`)
      return { snapshot: await storedSnapshot(orca), error: e }
    }
  })

  orca.panels.handle('prs.accounts', async () => {
    try {
      const accounts = await fetchAccounts()
      await orca.storage.set(ACCOUNTS_KEY, accounts as never)
      return { accounts, error: null }
    } catch (error) {
      const cached = await orca.storage.get(ACCOUNTS_KEY)
      return { accounts: (cached as unknown as Accounts) ?? null, error: toListError(error) }
    }
  })

  orca.panels.handle('prs.bots', async () => {
    try {
      const bots = await fetchBots()
      await orca.storage.set(BOTS_KEY, bots as never)
      return { bots, error: null }
    } catch (error) {
      orca.log(`prs.bots failed: ${(error as Error).message}`)
      const cached = await orca.storage.get(BOTS_KEY)
      return { bots: Array.isArray(cached) ? (cached as unknown as Bot[]) : [], error: (error as Error).message }
    }
  })

  orca.panels.handle('prs.launch', async ({ stackId, action, agent, target }) => {
    const stack = findStack(await storedSnapshot(orca), stackId)
    if (!stack) throw Object.assign(new Error('That stack is gone. Refresh and try again.'), { code: 'not_found' })
    if (action === 'review') {
      const to: ReviewTarget = target ?? 'agent'
      if (to.startsWith('bot:')) return sendToBot(stack, to.slice(4))
      return launchAgent(orca, stack, 'review', 'claude')
    }
    return launchAgent(orca, stack, 'address', agent && AGENTS.includes(agent) ? agent : 'claude')
  })
}
