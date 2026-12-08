// Pure logic shared by the worker and its tests: filters -> GitHub search, GraphQL nodes -> PRs ->
// stacks -> initiatives (one per Linear key, plus "No ticket").
import type { Filters, Initiative, Pr, PrStack, PrState, PrStatus, Snapshot, ThreadCounts } from './protocol'

/** One `search` node as the query in src/worker.ts asks for it. */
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
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The GitHub search for these filters; throws on a malformed custom date or account. */
export function searchQuery(filters: Filters, now = Date.now()): string {
  const parts = ['author:@me', 'is:pr', 'archived:false']
  if (filters.state === 'open') parts.push('is:open')
  if (filters.account !== 'all') {
    if (!/^(user|org):[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(filters.account)) {
      throw new Error(`Unknown account "${filters.account}".`)
    }
    parts.push(filters.account)
  }
  if (filters.range === 'custom') {
    const from = filters.from.trim()
    const to = filters.to.trim()
    for (const d of [from, to]) {
      if (d && !DATE_RE.test(d)) throw new Error(`"${d}" is not a date: use YYYY-MM-DD.`)
    }
    if (from && to) parts.push(`created:${from}..${to}`)
    else if (from) parts.push(`created:>=${from}`)
    else if (to) parts.push(`created:<=${to}`)
  } else {
    parts.push(`created:>=${isoDay(now - RANGE_DAYS[filters.range] * DAY_MS)}`)
  }
  parts.push('sort:created-desc')
  return parts.join(' ')
}

export function linearKeys(text: string): string[] {
  const keys = new Set<string>()
  for (const match of text.toUpperCase().matchAll(KEY_RE)) keys.add(match[1])
  return [...keys]
}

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
  const approvers = reviews
    .filter((r) => r.state === 'APPROVED' && r.author)
    .map((r) => r.author!.login)
  const requested = (raw.reviewRequests?.nodes ?? [])
    .map((n) => n.requestedReviewer?.login ?? n.requestedReviewer?.slug)
    .filter((name): name is string => Boolean(name))
  if (
    raw.reviewDecision === 'CHANGES_REQUESTED' ||
    reviews.some((r) => r.state === 'CHANGES_REQUESTED')
  ) {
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
    keys: linearKeys(raw.title)
  }
}

const oldestFirst = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt
const newestFirst = (a: { latestAt: number }, b: { latestAt: number }) => b.latestAt - a.latestAt

/** "[Insights] DEV-2182: Add the Thing" -> "Add the Thing". */
export function cleanTitle(title: string): string {
  return title
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(KEY_RE, ' ')
    .replace(/^[\s:–—\-|·]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function branchTokens(ref: string): string[] {
  const last = ref.split('/').at(-1) ?? ref
  return last
    .toLowerCase()
    .split(/[-_.]+/)
    .filter((t) => t.length > 0 && !/^\d+[a-z]?$/.test(t) && !/^(dev|fe|be)$/.test(t))
}

function commonPrefix(lists: string[][]): string[] {
  if (lists.length === 0) return []
  const out: string[] = []
  for (let i = 0; ; i++) {
    const token = lists[0][i]
    if (token === undefined || lists.some((l) => l[i] !== token)) return out
    out.push(token)
  }
}

function titleCase(tokens: string[]): string {
  return tokens
    .map((t) => (t.length <= 2 ? t.toUpperCase() : t[0].toUpperCase() + t.slice(1)))
    .join(' ')
}

/** A name for a stack: the shared words of its branch names, else its bottom PR's title. */
export function stackName(prs: Pr[]): string {
  if (prs.length > 1) {
    const tokens = commonPrefix(prs.map((p) => branchTokens(p.head)))
    if (tokens.length > 0) return titleCase(tokens)
  }
  return cleanTitle(prs[0].title) || prs[0].head
}

/** Open PRs win a branch name over merged or closed ones that used it before. */
const headPriority = (a: Pr, b: Pr) =>
  (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || a.createdAt - b.createdAt

/**
 * Chains each repository's PRs by base -> head, as Graphite and GitHub stacks do. Where a branch
 * has more than one PR on top of it, the oldest continues the stack and each other starts its own
 * stack "on top of" that PR. Stacks keep their PRs bottom-up.
 */
export function buildStacks(prs: Pr[]): PrStack[] {
  const stacks: PrStack[] = []
  const byRepo = new Map<string, Pr[]>()
  for (const pr of prs) byRepo.set(pr.repoFull, [...(byRepo.get(pr.repoFull) ?? []), pr])

  for (const repoPrs of byRepo.values()) {
    const byHead = new Map<string, Pr>()
    for (const pr of [...repoPrs].sort(headPriority)) if (!byHead.has(pr.head)) byHead.set(pr.head, pr)
    const children = new Map<number, Pr[]>()
    const parentOf = new Map<number, Pr>()
    for (const pr of repoPrs) {
      const parent = pr.base !== pr.head ? byHead.get(pr.base) : undefined
      if (!parent || parent === pr) continue
      parentOf.set(pr.number, parent)
      children.set(parent.number, [...(children.get(parent.number) ?? []), pr])
    }
    for (const list of children.values()) list.sort(oldestFirst)

    const continues = (pr: Pr): boolean => {
      const parent = parentOf.get(pr.number)
      return Boolean(parent && children.get(parent.number)?.[0] === pr)
    }

    const starts = repoPrs.filter((pr) => !continues(pr))
    const stackOf = new Map<number, string>()
    const built: { chain: Pr[]; id: string }[] = []
    for (const start of starts) {
      const chain = [start]
      const seen = new Set([start.number])
      for (;;) {
        const next = children.get(chain.at(-1)!.number)?.[0]
        if (!next || seen.has(next.number)) break
        seen.add(next.number)
        chain.push(next)
      }
      const id = `${start.repoFull}#${start.number}`
      for (const pr of chain) stackOf.set(pr.number, id)
      built.push({ chain, id })
    }
    for (const { chain, id } of built) {
      const parent = parentOf.get(chain[0].number)
      stacks.push({
        id,
        name: stackName(chain),
        repo: chain[0].repo,
        repoFull: chain[0].repoFull,
        prs: chain,
        onTopOf: parent ? { number: parent.number, url: parent.url, stackId: stackOf.get(parent.number) ?? '' } : null,
        trunk: chain[0].base,
        keys: [...new Set(chain.flatMap((p) => p.keys))].sort(),
        createdAt: Math.min(...chain.map((p) => p.createdAt)),
        latestAt: Math.max(...chain.map((p) => p.createdAt)),
        waiting: chain.filter((p) => p.status.kind === 'waiting').length
      })
    }
  }
  return stacks.sort(newestFirst)
}

/** The key most of the stack's PRs carry; a tie goes to the key its bottom-most PR names first. */
export function majorityKey(stack: PrStack): string | null {
  const counts = new Map<string, number>()
  for (const pr of stack.prs) for (const key of pr.keys) counts.set(key, (counts.get(key) ?? 0) + 1)
  let best: string | null = null
  let bestCount = 0
  for (const pr of stack.prs) {
    for (const key of pr.keys) {
      const n = counts.get(key)!
      if (n > bestCount) {
        best = key
        bestCount = n
      }
    }
  }
  return best
}

export const NO_TICKET = 'no-ticket'

/** One initiative per Linear key (a whole stack joins its majority key's), "No ticket" last. */
export function buildInitiatives(stacks: PrStack[]): Initiative[] {
  const groups = new Map<string, PrStack[]>()
  for (const stack of stacks) {
    const key = majorityKey(stack) ?? NO_TICKET
    groups.set(key, [...(groups.get(key) ?? []), stack])
  }
  const initiatives = [...groups.entries()].map(([key, group]): Initiative => {
    const sorted = [...group].sort(newestFirst)
    const prs = sorted.flatMap((s) => s.prs)
    const oldest = [...prs].sort(oldestFirst)[0]
    const others = [...new Set(prs.flatMap((p) => p.keys))].filter((k) => k !== key).sort()
    return {
      id: key,
      name: key === NO_TICKET ? 'No ticket' : key,
      title: key === NO_TICKET ? '' : cleanTitle(oldest.title),
      keys: key === NO_TICKET ? [] : [key, ...others],
      stacks: sorted,
      createdAt: Math.min(...sorted.map((s) => s.createdAt)),
      latestAt: Math.max(...sorted.map((s) => s.latestAt))
    }
  })
  return initiatives.sort((a, b) =>
    a.id === NO_TICKET ? 1 : b.id === NO_TICKET ? -1 : newestFirst(a, b)
  )
}

export function buildSnapshot(
  login: string,
  raw: RawPr[],
  filters: Filters,
  search: string,
  now = Date.now()
): Snapshot {
  const prs = raw.filter((r) => r && typeof r.number === 'number').map(toPr)
  return {
    login,
    fetchedAt: now,
    total: prs.length,
    initiatives: buildInitiatives(buildStacks(prs)),
    filters,
    search
  }
}
