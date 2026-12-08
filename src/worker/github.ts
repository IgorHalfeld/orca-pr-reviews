// The GitHub side, through the gh CLI: your PRs or your review requests for a set of filters,
// your login and orgs.
import { buildSnapshot } from '../domain/initiatives'
import type { RawPr } from '../domain/pr'
import { searchQuery } from '../domain/search'
import { scopedFilters, type Accounts, type Filters, type ListError, type PrKind, type Snapshot } from '../protocol'
import { runFirst, type ExecError } from './exec'

const GH = ['gh', '/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']
const MAX_PAGES = 10

export const QUERY = `query($q: String!, $cursor: String) {
  viewer { login }
  search(query: $q, type: ISSUE, first: 50, after: $cursor) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title url createdAt state isDraft reviewDecision additions deletions
        baseRefName headRefName
        author { login }
        repository { name nameWithOwner }
        reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Team { slug } } } }
        latestReviews(first: 20) { nodes { state author { login } } }
        reviewThreads(first: 100) { totalCount nodes { isResolved comments(last: 1) { nodes { author { login } } } } }
      }
    }
  }
}`

/** A failure the panel can show as is. */
export class GhError extends Error {
  constructor(
    readonly code: ListError['code'],
    message: string
  ) {
    super(message)
  }
}

export const toListError = (error: unknown): ListError =>
  error instanceof GhError
    ? { code: error.code, message: error.message }
    : { code: 'gh_failed', message: String((error as Error)?.message ?? error) }

async function gh(args: string[]): Promise<string> {
  try {
    return await runFirst(GH, args)
  } catch (error) {
    const e = error as ExecError
    if (e.code === 'ENOENT') {
      throw new GhError('gh_missing', 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then Refresh.')
    }
    const stderr = (e.stderr || e.message || '').trim()
    if (/auth login|not logged|authenticat|HTTP 401|bad credentials/i.test(stderr)) {
      throw new GhError('gh_signed_out', 'The GitHub CLI is signed out. Run `gh auth login`, then Refresh.')
    }
    throw new GhError('gh_failed', `gh failed: ${stderr.split('\n')[0] || 'unknown error'}`)
  }
}

interface SearchPage {
  data?: {
    viewer: { login: string }
    search: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: RawPr[] }
  }
  errors?: { message: string }[]
}

/** Runs `gh api graphql` page by page for the filters and groups the result. */
export async function fetchSnapshot(requested: Filters, now = Date.now(), kind: PrKind = 'mine'): Promise<Snapshot> {
  const filters = scopedFilters(kind, requested)
  let search: string
  try {
    search = searchQuery(filters, now, kind)
  } catch (error) {
    throw new GhError('bad_filters', (error as Error).message)
  }
  let login = ''
  const nodes: RawPr[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `q=${search}`]
    if (cursor) args.push('-F', `cursor=${cursor}`)
    let parsed: SearchPage
    try {
      parsed = JSON.parse(await gh(args))
    } catch (error) {
      if (error instanceof GhError) throw error
      throw new GhError('gh_failed', 'gh returned something that is not JSON.')
    }
    if (!parsed.data) {
      throw new GhError('gh_failed', parsed.errors?.map((e) => e.message).join('; ') || 'GitHub returned no data.')
    }
    login = parsed.data.viewer.login
    nodes.push(...parsed.data.search.nodes)
    if (!parsed.data.search.pageInfo.hasNextPage) break
    cursor = parsed.data.search.pageInfo.endCursor
  }
  return buildSnapshot(login, nodes, filters, search, now)
}

/** Your login and the organizations you belong to, for the account picker. */
export async function fetchAccounts(): Promise<Accounts> {
  const [login, orgs] = await Promise.all([
    gh(['api', 'user', '--jq', '.login']),
    gh(['api', 'user/orgs', '--paginate', '--jq', '.[].login'])
  ])
  const names = orgs.split('\n').map((s) => s.trim()).filter(Boolean)
  return { login: login.trim(), orgs: [...new Set(names)].sort((a, b) => a.localeCompare(b)) }
}
