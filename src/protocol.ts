// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

export type StatusKind = 'draft' | 'approved' | 'waiting' | 'changes' | 'open'

export interface PrStatus {
  kind: StatusKind
  /** "Draft", "Approved · alice, bob", "Waiting on carol", "Changes requested", "Review required" or "No reviewers". */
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
  status: PrStatus
  threads: ThreadCounts
  /** Linear keys found in the title, e.g. ["DEV-2182"]. */
  keys: string[]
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
  onTopOf: number | null
  keys: string[]
  /** Oldest createdAt in the stack. */
  createdAt: number
  /** PRs whose status is "waiting". */
  waiting: number
}

export interface Initiative {
  id: string
  name: string
  keys: string[]
  stacks: PrStack[]
  createdAt: number
}

export interface Snapshot {
  login: string
  /** Epoch ms of the fetch. */
  fetchedAt: number
  total: number
  initiatives: Initiative[]
}

export type ListErrorCode = 'gh_missing' | 'gh_signed_out' | 'gh_failed'

export interface ListError {
  code: ListErrorCode
  message: string
}

export type StackAction = 'review' | 'address'

declare module 'orca' {
  interface PluginRequests {
    /** Fetches your open PRs with gh, stores the snapshot and answers it (or the error and the last snapshot). */
    'prs.list': { output: { snapshot: Snapshot | null; error: ListError | null } }
    /** Starts an agent in the stack's repository with a prompt naming its PRs. */
    'prs.launch': {
      input: { stackId: string; action: StackAction }
      output: { terminalId: string; workspace: string }
    }
  }
}
