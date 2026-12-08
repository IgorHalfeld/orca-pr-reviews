// GitHub search nodes -> PRs: state, review status, thread counts and Linear keys. Pure.
import type { Pr, PrState, PrStatus, ThreadCounts } from '../protocol'

/** One `search` node as the query in src/worker/github.ts asks for it. */
export interface RawPr {
  number: number
  title: string
  url: string
  createdAt: string
  state?: 'OPEN' | 'MERGED' | 'CLOSED'
  isDraft: boolean
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null
  additions: number
  deletions: number
  baseRefName: string
  headRefName: string
  author: { login: string } | null
  repository: { name: string; nameWithOwner: string }
  reviewRequests: { nodes: { requestedReviewer: { login?: string; slug?: string } | null }[] } | null
  latestReviews: { nodes: { state: string; author: { login: string } | null }[] } | null
  reviewThreads: {
    totalCount: number
    nodes: {
      isResolved: boolean
      comments: { nodes: { author: { login: string } | null }[] }
    }[]
  } | null
}

const KEY_RE = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b/g

/** Linear keys in a title, e.g. "[Insights] DEV-2182: x" -> ["DEV-2182"]. */
export function linearKeys(text: string): string[] {
  const keys = new Set<string>()
  for (const match of text.toUpperCase().matchAll(KEY_RE)) keys.add(match[1])
  return [...keys]
}

/** "[Insights] DEV-2182: Add the Thing" -> "Add the Thing". */
export function cleanTitle(title: string): string {
  return title
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(KEY_RE, ' ')
    .replace(/^[\s:–—\-|·]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Resolved threads, and open ones whose last comment is the author's, count as answered. */
function threadCounts(raw: RawPr, author: string): ThreadCounts {
  const nodes = raw.reviewThreads?.nodes ?? []
  let resolved = 0
  let answered = 0
  for (const thread of nodes) {
    if (thread.isResolved) {
      resolved++
      answered++
      continue
    }
    const last = thread.comments.nodes.at(-1)?.author?.login
    if (last && last === author) answered++
  }
  const total = Math.max(raw.reviewThreads?.totalCount ?? 0, nodes.length)
  return { total, resolved, answered, unanswered: nodes.length - answered }
}

function prState(raw: RawPr): PrState {
  return raw.state === 'MERGED' ? 'merged' : raw.state === 'CLOSED' ? 'closed' : 'open'
}

export function prStatus(raw: RawPr): PrStatus {
  const state = prState(raw)
  if (state === 'merged') return { kind: 'merged', label: 'Merged' }
  if (state === 'closed') return { kind: 'closed', label: 'Closed' }
  if (raw.isDraft) return { kind: 'draft', label: 'Draft' }
  const reviews = raw.latestReviews?.nodes ?? []
  const approvers = reviews.filter((r) => r.state === 'APPROVED' && r.author).map((r) => r.author!.login)
  const requested = (raw.reviewRequests?.nodes ?? [])
    .map((n) => n.requestedReviewer?.login ?? n.requestedReviewer?.slug)
    .filter((name): name is string => Boolean(name))
  if (raw.reviewDecision === 'CHANGES_REQUESTED' || reviews.some((r) => r.state === 'CHANGES_REQUESTED')) {
    return { kind: 'changes', label: 'Changes requested' }
  }
  if (raw.reviewDecision === 'APPROVED' || (approvers.length > 0 && requested.length === 0)) {
    return { kind: 'approved', label: approvers.length ? `Approved · ${approvers.join(', ')}` : 'Approved' }
  }
  if (requested.length > 0) return { kind: 'waiting', label: `Waiting on ${requested.join(', ')}` }
  return { kind: 'open', label: raw.reviewDecision === 'REVIEW_REQUIRED' ? 'Review required' : 'No reviewers' }
}

export function toPr(raw: RawPr): Pr {
  const author = raw.author?.login ?? ''
  return {
    number: raw.number,
    title: raw.title.trim(),
    url: raw.url,
    repo: raw.repository.name,
    repoFull: raw.repository.nameWithOwner,
    base: raw.baseRefName,
    head: raw.headRefName,
    additions: raw.additions,
    deletions: raw.deletions,
    createdAt: Date.parse(raw.createdAt),
    isDraft: raw.isDraft,
    state: prState(raw),
    status: prStatus(raw),
    threads: threadCounts(raw, author),
    keys: linearKeys(raw.title),
    author
  }
}
