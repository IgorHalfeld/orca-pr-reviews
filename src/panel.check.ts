// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh host.
// `prs.list` is stubbed so check never runs the real gh.
import { defineCheck } from 'orca/testing'
import { FETCHED_AT, LOGIN, RAW_PRS } from './fixtures'
import { buildSnapshot } from './model'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FETCHED_AT)

export default defineCheck({
  cached: {
    storage: { snapshot: snapshot as never },
    requests: { 'prs.list': () => ({ snapshot, error: null }) }
  },
  ghMissing: {
    requests: {
      'prs.list': () => ({
        snapshot: null,
        error: { code: 'gh_missing', message: 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then Refresh.' }
      })
    }
  },
  empty: {
    requests: { 'prs.list': () => ({ snapshot: { login: LOGIN, fetchedAt: FETCHED_AT, total: 0, initiatives: [] }, error: null }) }
  }
})
