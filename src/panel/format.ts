// Text and tones the panel shows. Pure.
import type { Tone } from 'orca'
import type { Pr, StatusKind } from '../protocol'

export const STATUS: Record<StatusKind, { tone: Tone; dot: string }> = {
  draft: { tone: 'neutral', dot: '○' },
  open: { tone: 'neutral', dot: '●' },
  waiting: { tone: 'warning', dot: '●' },
  approved: { tone: 'success', dot: '✓' },
  changes: { tone: 'danger', dot: '✕' },
  merged: { tone: 'accent', dot: '◆' },
  closed: { tone: 'neutral', dot: '⊘' }
}

/** Text props for a tone: neutral reads as muted. */
export const toneProps = (tone: Tone) => (tone === 'neutral' ? { muted: true } : { tone })

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function shortDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`
}

export function reviewLine(prs: Pr[]): string {
  const open = prs.filter((p) => p.state === 'open')
  const waiting = open.filter((p) => p.status.kind === 'waiting').length
  if (open.length === 0) return 'All merged or closed'
  if (waiting > 0) return `${waiting} of ${open.length} waiting for review`
  if (open.every((p) => p.status.kind === 'approved' || p.status.kind === 'draft')) return 'All approved or draft'
  if (open.some((p) => p.status.kind === 'changes')) return 'Changes requested'
  return 'No reviewers requested'
}

const SUMMARY_ORDER: StatusKind[] = ['changes', 'waiting', 'open', 'approved', 'draft', 'merged', 'closed']
const SUMMARY_NAMES: Record<StatusKind, string> = {
  changes: 'changes requested',
  waiting: 'waiting',
  open: 'no reviewers',
  approved: 'approved',
  draft: 'draft',
  merged: 'merged',
  closed: 'closed'
}

/** "3 waiting · 2 approved · 1 draft" for a collapsed stack. */
export function statusSummary(prs: Pr[]): string {
  return SUMMARY_ORDER.map((k) => [k, prs.filter((p) => p.status.kind === k).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${SUMMARY_NAMES[k]}`)
    .join(' · ')
}

/** "@alice", or "unknown author" for a deleted account. */
export const authorOf = (pr: Pr): string => (pr.author ? `@${pr.author}` : 'unknown author')

/** "@alice" or "@alice, @bob" for a stack. */
export const authorsOf = (prs: Pr[]): string => [...new Set(prs.map(authorOf))].join(', ')

export const hasComments = (prs: Pr[]) => prs.some((p) => p.threads.total > 0 || p.status.kind === 'changes')
