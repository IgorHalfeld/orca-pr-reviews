// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh host.
// The worker's CLI calls are stubbed so check never runs the real gh or orca.
import { defineCheck } from 'orca/testing'
import { buildSnapshot } from './domain/initiatives'
import { DEMO_ACCOUNTS, DEMO_BOTS, DEMO_FILTERS, demoReviewSnapshot, demoSnapshot } from './test/demo'
import type { Filters, PrKind, Snapshot } from './protocol'
import { FETCHED_AT, FILTERS, LOGIN, RAW_PRS, REVIEW_FILTERS, REVIEW_RAW_PRS, REVIEW_SEARCH, SEARCH } from './test/fixtures'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FILTERS, SEARCH, FETCHED_AT)
const reviewSnapshot = buildSnapshot(LOGIN, REVIEW_RAW_PRS, REVIEW_FILTERS, REVIEW_SEARCH, FETCHED_AT)
/** A prs.list stub answering each tab with its own snapshot. */
const list = (mine: Snapshot | null, review: Snapshot | null) => ({ kind }: { filters: Filters; kind?: PrKind }) => ({
  snapshot: kind === 'review' ? review : mine,
  error: null
})
const side = {
  'prs.accounts': () => ({ accounts: { login: LOGIN, orgs: ['TIKR-com', 'vuejs-br'] }, error: null }),
  'prs.bots': () => ({ bots: [{ name: 'Chad PR Review', specialty: 'Reviews PRs', paused: false }], error: null })
}

// Like "All states · last 3 months" on the owner's account: ~300 PRs, most without a stack.
const many = buildSnapshot(
  LOGIN,
  Array.from({ length: 300 }, (_, i) => ({
    ...RAW_PRS[13],
    number: 3000 + i,
    title: i % 3 === 0 ? `Chore ${i}` : `DEV-${2000 + Math.floor(i / 2)} - Change ${i}`,
    headRefName: `feat/change-${i}`,
    baseRefName: 'develop',
    createdAt: new Date(FETCHED_AT - i * 3600_000).toISOString()
  })),
  FILTERS,
  SEARCH,
  FETCHED_AT
)

const demo = demoSnapshot()
const demoReview = demoReviewSnapshot()
const demoSide = {
  storage: {
    snapshot: demo as never,
    reviewSnapshot: demoReview as never,
    filters: DEMO_FILTERS as never,
    accounts: DEMO_ACCOUNTS as never,
    bots: DEMO_BOTS as never,
    agentModels: { claude: 'claude-opus-5-5', codex: '' } as never
  },
  requests: {
    'prs.list': list(demo, demoReview),
    'prs.accounts': () => ({ accounts: DEMO_ACCOUNTS, error: null }),
    'prs.bots': () => ({ bots: DEMO_BOTS, error: null })
  }
}

export default defineCheck({
  // The README screenshots: `orca plugin shot . --scenario demo` (My PRs) and `demoReview`
  // (Review requests). Made-up org, people and tickets.
  demo: demoSide,
  demoReview: { ...demoSide, storage: { ...demoSide.storage, tab: 'review' as never, reviewTarget: 'bot:Review Bot' as never } },
  many: {
    storage: { snapshot: many as never, filters: FILTERS as never },
    requests: { ...side, 'prs.list': list(many, reviewSnapshot) }
  },
  cached: {
    storage: { snapshot: snapshot as never, reviewSnapshot: reviewSnapshot as never, filters: FILTERS as never },
    requests: { ...side, 'prs.list': list(snapshot, reviewSnapshot) }
  },
  reviewTab: {
    storage: { snapshot: snapshot as never, reviewSnapshot: reviewSnapshot as never, filters: FILTERS as never, tab: 'review' as never },
    requests: { ...side, 'prs.list': list(snapshot, reviewSnapshot) }
  },
  collapsed: {
    storage: { snapshot: snapshot as never, filters: FILTERS as never },
    persisted: { plugin: { collapsed: { [snapshot.initiatives[1].stacks[0].id]: true } } },
    requests: { ...side, 'prs.list': list(snapshot, reviewSnapshot) }
  },
  customRange: {
    storage: { filters: { ...FILTERS, range: 'custom', from: '2026-10-01', to: '' } as never },
    requests: { ...side, 'prs.list': () => ({ snapshot: null, error: { code: 'bad_filters', message: '"10/1" is not a date: use YYYY-MM-DD.' } }) }
  },
  ghMissing: {
    requests: {
      ...side,
      'prs.list': () => ({
        snapshot: null,
        error: { code: 'gh_missing', message: 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then Refresh.' }
      })
    }
  },
  empty: {
    requests: {
      ...side,
      'prs.list': () => ({ snapshot: { ...snapshot, total: 0, initiatives: [], filters: { ...FILTERS, range: '30d', state: 'open' } }, error: null })
    }
  }
})
