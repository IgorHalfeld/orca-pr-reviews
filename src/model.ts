// Pure logic shared by the worker and its tests: GitHub GraphQL nodes -> PRs -> stacks -> initiatives.
import type { Initiative, Pr, PrStack, PrStatus, Snapshot, ThreadCounts } from './protocol'

/** One `search` node as the query in src/worker.ts asks for it. */
export interface RawPr {
  number: number
  title: string
  url: string
  createdAt: string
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

export function prStatus(raw: RawPr): PrStatus {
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
    status: prStatus(raw),
    threads: threadCounts(raw, author),
    keys: linearKeys(raw.title)
  }
}

const byAge = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt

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
    .filter((t) => t.length > 0)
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
    const tokens = commonPrefix(
      prs.map((p) =>
        branchTokens(p.head).filter((t) => !/^\d+[a-z]?$/.test(t) && !/^(dev|fe|be)$/.test(t))
      )
    )
    if (tokens.length > 0) return titleCase(tokens)
  }
  return cleanTitle(prs[0].title) || prs[0].head
}

const shareKey = (a: string[], b: string[]) => a.some((k) => b.includes(k))

/**
 * Chains each repository's PRs by base -> head. A chain splits into a new stack where a branch
 * has more than one PR on top of it, and where a PR's Linear keys share nothing with its
 * parent's (a new ticket starts a new stack). Split stacks remember the PR they sit on.
 */
export function buildStacks(prs: Pr[]): PrStack[] {
  const stacks: PrStack[] = []
  const byRepo = new Map<string, Pr[]>()
  for (const pr of prs) byRepo.set(pr.repoFull, [...(byRepo.get(pr.repoFull) ?? []), pr])

  for (const repoPrs of byRepo.values()) {
    const byHead = new Map<string, Pr>()
    for (const pr of [...repoPrs].sort(byAge)) if (!byHead.has(pr.head)) byHead.set(pr.head, pr)
    const children = new Map<number, Pr[]>()
    const parentOf = new Map<number, Pr>()
    for (const pr of repoPrs) {
      const parent = pr.base !== pr.head ? byHead.get(pr.base) : undefined
      if (!parent || parent === pr) continue
      parentOf.set(pr.number, parent)
      children.set(parent.number, [...(children.get(parent.number) ?? []), pr])
    }
    for (const list of children.values()) list.sort(byAge)

    // A PR starts a stack when it has no parent, is not its parent's first child, or changes ticket.
    const continues = (pr: Pr): boolean => {
      const parent = parentOf.get(pr.number)
      if (!parent) return false
      if (children.get(parent.number)?.[0] !== pr) return false
      if (pr.keys.length > 0 && parent.keys.length > 0 && !shareKey(pr.keys, parent.keys)) return false
      return true
    }

    for (const start of repoPrs.filter((pr) => !continues(pr))) {
      const chain = [start]
      const seen = new Set([start.number])
      for (;;) {
        const next = children.get(chain.at(-1)!.number)?.[0]
        if (!next || seen.has(next.number) || !continues(next)) break
        seen.add(next.number)
        chain.push(next)
      }
      const keys = [...new Set(chain.flatMap((p) => p.keys))].sort()
      stacks.push({
        id: `${start.repoFull}#${start.number}`,
        name: stackName(chain),
        repo: start.repo,
        repoFull: start.repoFull,
        prs: chain,
        onTopOf: parentOf.get(start.number)?.number ?? null,
        keys,
        createdAt: Math.min(...chain.map((p) => p.createdAt)),
        waiting: chain.filter((p) => p.status.kind === 'waiting').length
      })
    }
  }
  return stacks.sort(byAge)
}

/** Joins stacks that share a Linear key or sit on one another; oldest initiative first. */
export function buildInitiatives(stacks: PrStack[]): Initiative[] {
  const parent = stacks.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const join = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  stacks.forEach((s, i) => {
    stacks.forEach((t, j) => {
      if (j <= i) return
      if (shareKey(s.keys, t.keys)) join(i, j)
      const sitsOn = (a: PrStack, b: PrStack) =>
        a.onTopOf !== null && a.repoFull === b.repoFull && b.prs.some((p) => p.number === a.onTopOf)
      if (sitsOn(s, t) || sitsOn(t, s)) join(i, j)
    })
  })
  const groups = new Map<number, PrStack[]>()
  stacks.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), s]))

  return [...groups.values()]
    .map((group) => {
      const sorted = [...group].sort(byAge)
      const keys = [...new Set(sorted.flatMap((s) => s.keys))].sort()
      return {
        id: sorted[0].id,
        name: initiativeName(sorted),
        keys,
        stacks: sorted,
        createdAt: sorted[0].createdAt
      }
    })
    .sort(byAge)
}

function initiativeName(stacks: PrStack[]): string {
  if (stacks.length === 1) return stacks[0].name
  const words = commonPrefix(stacks.map((s) => s.name.split(' ')))
  return words.length ? words.join(' ') : stacks[0].name
}

export function buildSnapshot(login: string, raw: RawPr[], now = Date.now()): Snapshot {
  const prs = raw.filter((r) => r && typeof r.number === 'number').map(toPr)
  return { login, fetchedAt: now, total: prs.length, initiatives: buildInitiatives(buildStacks(prs)) }
}
