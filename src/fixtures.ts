// Sample GitHub search nodes for tests and `orca plugin check`, shaped like the mockup's
// Insights initiative plus an unrelated PR. Never loaded by Orca itself.
import type { RawPr } from './model'

const ME = 'IgorHalfeld'
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 15)).toISOString()

function pr(
  number: number,
  title: string,
  base: string,
  head: string,
  created: number,
  extra: Partial<RawPr> & { waiting?: string[]; approvedBy?: string[]; answered?: number; open?: number } = {}
): RawPr {
  const { waiting = [], approvedBy = [], answered = 0, open = 0, ...rest } = extra
  const repo = rest.repository ?? { name: 'tikr-admin-ui', nameWithOwner: 'TIKR-com/tikr-admin-ui' }
  return {
    number,
    title,
    url: `https://github.com/${repo.nameWithOwner}/pull/${number}`,
    createdAt: day(created),
    isDraft: false,
    reviewDecision: approvedBy.length ? 'APPROVED' : 'REVIEW_REQUIRED',
    additions: number * 7,
    deletions: number % 9,
    baseRefName: base,
    headRefName: head,
    author: { login: ME },
    repository: repo,
    reviewRequests: { nodes: waiting.map((login) => ({ requestedReviewer: { login } })) },
    latestReviews: { nodes: approvedBy.map((login) => ({ state: 'APPROVED', author: { login } })) },
    reviewThreads: {
      totalCount: answered + open,
      nodes: [
        ...Array.from({ length: answered }, () => ({ isResolved: false, comments: { nodes: [{ author: { login: ME } }] } })),
        ...Array.from({ length: open }, () => ({ isResolved: false, comments: { nodes: [{ author: { login: 'willedouglas' } }] } }))
      ]
    },
    ...rest
  }
}

const UI = 'feat/macuna/insights-ui'
const W = { waiting: ['willedouglas'] }

export const RAW_PRS: RawPr[] = [
  pr(171, 'DEV-2182: Add the Insights Module Skeleton', 'develop', `${UI}-01-module-skeleton`, 9, { ...W, answered: 7 }),
  pr(172, 'DEV-2182: Add the Insights Models and Prompts Screens', `${UI}-01-module-skeleton`, `${UI}-02-models-prompts`, 9, { ...W, answered: 9 }),
  pr(173, 'DEV-2182: Add the Insights Report Types Editor', `${UI}-02-models-prompts`, `${UI}-03-report-types`, 9, { ...W, answered: 11, open: 1 }),
  pr(180, 'DEV-2182: Add Run Eval Comparison and Run Filters', `${UI}-03-report-types`, `${UI}-compare-runs`, 10, { ...W, answered: 6 }),
  pr(187, 'DEV-2185: Show Run Grades in Comparisons', `${UI}-compare-runs`, `${UI}-run-grades`, 11, { isDraft: true }),
  pr(188, 'DEV-2185: Add Frozen Reruns to Run Details', `${UI}-run-grades`, `${UI}-frozen-reruns`, 11, { isDraft: true }),
  pr(212, '[Insights] DEV-2182: Name the Escape Code Rule on the Run Page', `${UI}-frozen-reruns`, `${UI}-escape-code-label`, 24, { approvedBy: ['willedouglas'] }),
  pr(2159, 'DEV-2699 - Movers Story Check Hand-Over', 'develop', 'igorhalfeld/dev-2699-movers', 30, {
    repository: { name: 'cdk-backend', nameWithOwner: 'TIKR-com/cdk-backend' },
    reviewDecision: 'CHANGES_REQUESTED',
    latestReviews: { nodes: [{ state: 'CHANGES_REQUESTED', author: { login: 'bobby' } }] },
    open: 2
  })
]

/** A login and fetch time that make a stable snapshot. */
export const LOGIN = ME
export const FETCHED_AT = Date.UTC(2026, 11, 7, 12)
