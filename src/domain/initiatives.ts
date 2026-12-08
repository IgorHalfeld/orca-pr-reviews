// Stacks -> initiatives (one per Linear key, "No ticket" last) and the snapshot the panel draws. Pure.
import type { Filters, Initiative, PrStack, Snapshot } from '../protocol'
import { cleanTitle, toPr, type RawPr } from './pr'
import { buildStacks, newestFirst } from './stacks'

export const NO_TICKET = 'no-ticket'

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

/** One initiative per Linear key (a whole stack joins its majority key's), newest first, "No ticket" last. */
export function buildInitiatives(stacks: PrStack[]): Initiative[] {
  const groups = new Map<string, PrStack[]>()
  for (const stack of stacks) {
    const key = majorityKey(stack) ?? NO_TICKET
    groups.set(key, [...(groups.get(key) ?? []), stack])
  }
  const initiatives = [...groups.entries()].map(([key, group]): Initiative => {
    const sorted = [...group].sort(newestFirst)
    const prs = sorted.flatMap((s) => s.prs)
    const oldest = [...prs].sort((a, b) => a.createdAt - b.createdAt)[0]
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
  return initiatives.sort((a, b) => (a.id === NO_TICKET ? 1 : b.id === NO_TICKET ? -1 : newestFirst(a, b)))
}

export function buildSnapshot(login: string, raw: RawPr[], filters: Filters, search: string, now = Date.now()): Snapshot {
  const prs = raw.filter((r) => r && typeof r.number === 'number').map(toPr)
  return { login, fetchedAt: now, total: prs.length, initiatives: buildInitiatives(buildStacks(prs)), filters, search }
}
