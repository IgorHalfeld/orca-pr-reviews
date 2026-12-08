// PRs -> stacks: chains of PRs whose base is another PR's head, as Graphite and GitHub draw them. Pure.
import type { Pr, PrStack } from '../protocol'
import { cleanTitle } from './pr'

const oldestFirst = (a: { createdAt: number }, b: { createdAt: number }) => a.createdAt - b.createdAt
export const newestFirst = (a: { latestAt: number }, b: { latestAt: number }) => b.latestAt - a.latestAt

function branchTokens(ref: string): string[] {
  const last = ref.split('/').at(-1) ?? ref
  return last
    .toLowerCase()
    .split(/[-_.]+/)
    .filter((t) => t.length > 0 && !/^\d+[a-z]?$/.test(t) && !/^(dev|fe|be)$/.test(t))
}

export function commonPrefix(lists: string[][]): string[] {
  if (lists.length === 0) return []
  const out: string[] = []
  for (let i = 0; ; i++) {
    const token = lists[0][i]
    if (token === undefined || lists.some((l) => l[i] !== token)) return out
    out.push(token)
  }
}

function titleCase(tokens: string[]): string {
  return tokens.map((t) => (t.length <= 2 ? t.toUpperCase() : t[0].toUpperCase() + t.slice(1))).join(' ')
}

/** A name for a stack: the shared words of its branch names, else its bottom PR's title. */
export function stackName(prs: Pr[]): string {
  if (prs.length > 1) {
    const tokens = commonPrefix(prs.map((p) => branchTokens(p.head)))
    if (tokens.length > 0) return titleCase(tokens)
  }
  return cleanTitle(prs[0].title) || prs[0].head
}

/** "#171" or "#171–#212". */
export function prRange(stack: PrStack): string {
  const nums = stack.prs.map((p) => p.number)
  return nums.length === 1 ? `#${nums[0]}` : `#${Math.min(...nums)}–#${Math.max(...nums)}`
}

/** Open PRs win a branch name over merged or closed ones that used it before. */
const headPriority = (a: Pr, b: Pr) =>
  (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || a.createdAt - b.createdAt

/**
 * Chains each repository's PRs by base -> head. Where a branch has more than one PR on top of
 * it, the oldest continues the stack and each other starts its own stack "on top of" that PR.
 * Stacks keep their PRs bottom-up and come back newest first.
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

    const stackOf = new Map<number, string>()
    const chains: { chain: Pr[]; id: string }[] = []
    for (const start of repoPrs.filter((pr) => !continues(pr))) {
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
      chains.push({ chain, id })
    }
    for (const { chain, id } of chains) {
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
