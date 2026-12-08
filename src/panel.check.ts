// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh host.
// The worker's CLI calls are stubbed so check never runs the real gh or orca.
import { defineCheck } from 'orca/testing'
import { buildSnapshot } from './domain/initiatives'
import { FETCHED_AT, FILTERS, LOGIN, RAW_PRS, SEARCH } from './test/fixtures'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FILTERS, SEARCH, FETCHED_AT)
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

export default defineCheck({
  many: {
    storage: { snapshot: many as never, filters: FILTERS as never },
    requests: { ...side, 'prs.list': () => ({ snapshot: many, error: null }) }
  },
  cached: {
    storage: { snapshot: snapshot as never, filters: FILTERS as never },
    requests: { ...side, 'prs.list': () => ({ snapshot, error: null }) }
  },
  collapsed: {
    storage: { snapshot: snapshot as never, filters: FILTERS as never },
    persisted: { plugin: { collapsed: { [snapshot.initiatives[1].stacks[0].id]: true } } },
    requests: { ...side, 'prs.list': () => ({ snapshot, error: null }) }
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
    requests: { ...side, 'prs.list': () => ({ snapshot: { ...snapshot, total: 0, initiatives: [], filters: { ...FILTERS, range: '30d', state: 'open' } }, error: null }) }
  }
})
