// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

export type StatusKind = 'draft' | 'approved' | 'waiting' | 'changes' | 'open' | 'merged' | 'closed'
export type PrState = 'open' | 'merged' | 'closed'

export interface PrStatus {
  kind: StatusKind
  /** "Draft", "Approved · alice, bob", "Waiting on carol", "Changes requested", "Review required", "No reviewers", "Merged" or "Closed". */
  label: string
}

export interface ThreadCounts {
  total: number
  resolved: number
  /** Resolved threads plus open ones whose last comment is the PR author's. */
  answered: number
  /** Open threads whose last comment is someone else's. */
  unanswered: number
}

export interface Pr {
  number: number
  title: string
  url: string
  /** Repository name, e.g. "tikr-admin-ui". */
  repo: string
  /** "owner/name". */
  repoFull: string
  base: string
  head: string
  additions: number
  deletions: number
  /** Epoch ms. */
  createdAt: number
  isDraft: boolean
  state: PrState
  status: PrStatus
  threads: ThreadCounts
  /** Linear keys found in the title, e.g. ["DEV-2182"]. */
  keys: string[]
  /** The PR author's login ("" when GitHub has none, e.g. a deleted account). */
  author: string
}

export interface PrStack {
  /** Stable id: "<owner/repo>#<bottom PR number>". */
  id: string
  name: string
  repo: string
  repoFull: string
  /** Bottom-up: prs[0] targets a branch no open PR of yours owns (or is the fork point). */
  prs: Pr[]
  /** The PR (in another stack) whose head this stack's bottom PR is based on. */
  onTopOf: { number: number; url: string; stackId: string } | null
  /** The branch the bottom PR targets: the trunk (develop, main) or another stack's head. */
  trunk: string
  keys: string[]
  /** Oldest createdAt in the stack. */
  createdAt: number
  /** Newest createdAt in the stack: groups are ordered by it, newest first. */
  latestAt: number
  /** PRs whose status is "waiting". */
  waiting: number
}

export interface Initiative {
  /** The Linear key, or "no-ticket". */
  id: string
  /** The Linear key, or "No ticket". */
  name: string
  /** What the initiative is about: the title of its oldest PR, without keys. Empty for "No ticket". */
  title: string
  /** Every Linear key in its PRs' titles, its own first. */
  keys: string[]
  /** Stacks and standalone PRs (one-PR stacks), newest first. */
  stacks: PrStack[]
  createdAt: number
  latestAt: number
}

export type RangePreset = '7d' | '30d' | '90d' | 'custom'

export interface Filters {
  /** "all" (every repo), "user:<login>" (your personal repos) or "org:<name>". */
  account: string
  range: RangePreset
  /** YYYY-MM-DD, used when range is "custom"; either may be empty. */
  from: string
  to: string
  state: 'open' | 'all'
}

/** The panel's two lists: PRs you authored, and open PRs waiting on your review. */
export type PrKind = 'mine' | 'review'
export const PR_KINDS: PrKind[] = ['mine', 'review']

/** The filters a kind is fetched with: review requests are always open PRs. */
export const scopedFilters = (kind: PrKind, filters: Filters): Filters =>
  kind === 'review' ? { ...filters, state: 'open' } : filters

export const DEFAULT_FILTERS: Filters = { account: 'all', range: '30d', from: '', to: '', state: 'open' }

export interface Accounts {
  login: string
  orgs: string[]
}

export interface Snapshot {
  login: string
  /** Epoch ms of the fetch. */
  fetchedAt: number
  total: number
  initiatives: Initiative[]
  /** The filters this snapshot was fetched with, and the GitHub search they made. */
  filters: Filters
  search: string
}

export type ListErrorCode = 'gh_missing' | 'gh_signed_out' | 'gh_failed' | 'bad_filters'

export interface ListError {
  code: ListErrorCode
  message: string
}

/** Keys in the plugin's storage, shared by the worker and the panel. */
export const STORAGE_KEYS = {
  snapshot: 'snapshot',
  /** The Review requests tab's snapshot. */
  reviewSnapshot: 'reviewSnapshot',
  /** The selected tab: "mine" or "review". */
  tab: 'tab',
  accounts: 'accounts',
  bots: 'bots',
  filters: 'filters',
  addressAgent: 'addressAgent',
  reviewTarget: 'reviewTarget',
  agentModels: 'agentModels'
} as const

/** Where each kind's last snapshot is kept. */
export const SNAPSHOT_KEY: Record<PrKind, string> = { mine: STORAGE_KEYS.snapshot, review: STORAGE_KEYS.reviewSnapshot }

export type StackAction = 'review' | 'address'
export type AgentKind = 'claude' | 'codex'
/** The model each agent kind starts with; '' keeps the agent's own default. */
export type AgentModels = Record<AgentKind, string>
export const DEFAULT_MODELS: AgentModels = { claude: '', codex: '' }
/** What `--model` accepts from the panel: a model id or alias, nothing a shell would read. */
export const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:\[\]-]{0,79}$/
/** The longest instructions the panel sends with a launch. */
export const MAX_INSTRUCTIONS = 2000

/** Where Start Review goes: an agent in the stack's workspace, or an Orca bot ("bot:<name>"). */
export type ReviewTarget = 'agent' | `bot:${string}`

export interface Bot {
  name: string
  specialty: string
  paused: boolean
}

declare module 'orca' {
  interface PluginRequests {
    /**
     * Fetches your PRs ("mine", the default) or the open PRs where your review is requested
     * ("review") with gh for these filters, stores the snapshot and answers it (or the error and
     * the last snapshot of that kind).
     */
    'prs.list': {
      input: { filters: Filters; kind?: PrKind }
      output: { snapshot: Snapshot | null; error: ListError | null }
    }
    /** Your login and organizations, for the account picker (cached in storage under "accounts"). */
    'prs.accounts': { output: { accounts: Accounts | null; error: ListError | null } }
    /** Orca bots from `orca bot list` (cached in storage under "bots"). */
    'prs.bots': { output: { bots: Bot[]; error: string | null } }
    /**
     * Address review comments: starts `agent` in the stack's workspace. Start Review: starts
     * Claude there (target "agent") or hands the stack to an Orca bot (target "bot:<name>").
     */
    'prs.launch': {
      input: {
        stackId: string
        action: StackAction
        agent?: AgentKind
        target?: ReviewTarget
        models?: AgentModels
        /** Optional words for the agent or bot, added to its prompt or message. */
        instructions?: string
      }
      output: { message: string }
    }
  }
}
