// Sample GitHub search nodes for tests and `orca plugin check`. Never loaded by Orca itself.
import type { RawPr } from '../domain/pr'
import type { Filters } from '../protocol'

const ME = 'IgorHalfeld'
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 15)).toISOString() // November 2026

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
    state: 'OPEN',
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
const BACKEND = { name: 'cdk-backend', nameWithOwner: 'TIKR-com/cdk-backend' }

export const RAW_PRS: RawPr[] = [
  // One chain of 7: mostly DEV-2182, so the whole stack joins DEV-2182.
  pr(171, 'DEV-2182: Add the Insights Module Skeleton', 'develop', `${UI}-01-module-skeleton`, 9, { ...W, answered: 7 }),
  pr(172, 'DEV-2182: Add the Insights Models and Prompts Screens', `${UI}-01-module-skeleton`, `${UI}-02-models-prompts`, 9, { ...W, answered: 9 }),
  pr(173, 'DEV-2182: Add the Insights Report Types Editor', `${UI}-02-models-prompts`, `${UI}-03-report-types`, 9, { ...W, answered: 11, open: 1 }),
  pr(180, 'DEV-2182: Add Run Eval Comparison and Run Filters', `${UI}-03-report-types`, `${UI}-compare-runs`, 10, { ...W, answered: 6 }),
  pr(187, 'DEV-2185: Show Run Grades in Comparisons', `${UI}-compare-runs`, `${UI}-run-grades`, 11, { isDraft: true }),
  pr(188, 'DEV-2185: Add Frozen Reruns to Run Details', `${UI}-run-grades`, `${UI}-frozen-reruns`, 11, { isDraft: true }),
  pr(212, '[Insights] DEV-2182: Name the Escape Code Rule on the Run Page', `${UI}-frozen-reruns`, `${UI}-escape-code-label`, 24, { approvedBy: ['willedouglas'] }),
  // A second branch off #172: its own stack, on top of #172.
  pr(175, 'DEV-2182: Add the Insights Batches Tab', `${UI}-02-models-prompts`, 'feat/macuna/batches-01-tab', 20, W),
  pr(176, 'DEV-2182: Move Batch Actions Below the Tab', 'feat/macuna/batches-01-tab', 'feat/macuna/batches-02-actions', 21, W),
  // Two tickets tied in one stack: the bottom PR's key wins.
  pr(2159, 'DEV-2699 - Movers Story Check Hand-Over', 'develop', 'igorhalfeld/dev-2699-movers', 30, {
    repository: BACKEND,
    reviewDecision: 'CHANGES_REQUESTED',
    latestReviews: { nodes: [{ state: 'CHANGES_REQUESTED', author: { login: 'bobby' } }] },
    open: 2
  }),
  pr(2160, 'DEV-2700 - Market Radar Queue Messages Accept Unknown Fields', 'igorhalfeld/dev-2699-movers', 'igorhalfeld/dev-2700-queue', 30, { repository: BACKEND }),
  // A standalone DEV-2185 PR in another repo.
  pr(2170, 'DEV-2185: Grade Endpoint for Run Comparisons', 'develop', 'igorhalfeld/dev-2185-grades', 12, { repository: BACKEND, ...W }),
  // No ticket, and a merged PR (state "all").
  pr(5, 'feat: support multiple pixels', 'main', 'feat/pixels', 15, { repository: { name: 'nuxt3-meta-pixel', nameWithOwner: 'IgorHalfeld/nuxt3-meta-pixel' } }),
  pr(1563, 'FE-1306 - Onboarding Survey', 'develop', 'feat/onboarding-survey', 5, {
    repository: { name: 'terminal-nuxt2', nameWithOwner: 'TIKR-com/terminal-nuxt2' },
    state: 'MERGED',
    approvedBy: ['alanmarcoss']
  })
]

// Open PRs by other people that ask for your review (directly or through a team).
const by = (login: string) => ({ author: { login } })
const TERMINAL = { name: 'terminal-nuxt2', nameWithOwner: 'TIKR-com/terminal-nuxt2' }
const MOVERS = 'feat/willedouglas/dev-2710-movers'
export const REVIEW_RAW_PRS: RawPr[] = [
  // A stack of two in cdk-backend.
  pr(2164, 'DEV-2710 - Movers Cache Table', 'develop', `${MOVERS}-01-cache`, 28, { ...by('willedouglas'), repository: BACKEND, waiting: [ME] }),
  pr(2165, 'DEV-2710 - Movers Cache Warmup Job', `${MOVERS}-01-cache`, `${MOVERS}-02-warmup`, 29, { ...by('willedouglas'), repository: BACKEND, waiting: [ME], open: 1 }),
  // A team request, and a PR with no ticket.
  pr(2189, 'FE-1400: Watchlist Bulk Edit', 'develop', 'feat/watchlist-bulk-edit', 24, {
    ...by('bobby'),
    repository: TERMINAL,
    reviewRequests: { nodes: [{ requestedReviewer: { slug: 'frontend' } }] }
  }),
  pr(2115, 'Bump the chart library', 'develop', 'chore/bump-charts', 1, { ...by('bobby'), repository: TERMINAL, waiting: [ME] })
]

/** A login, fetch time and filters that make a stable snapshot. */
export const LOGIN = ME
export const FETCHED_AT = Date.UTC(2026, 11, 7, 12)
export const FILTERS: Filters = { account: 'all', range: '90d', from: '', to: '', state: 'all' }
export const SEARCH = 'author:@me is:pr archived:false created:>=2026-09-08 sort:created-desc'
export const REVIEW_FILTERS: Filters = { ...FILTERS, state: 'open' }
export const REVIEW_SEARCH = 'review-requested:@me is:pr archived:false is:open created:>=2026-09-08 sort:created-desc'
