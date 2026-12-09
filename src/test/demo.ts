// Made-up PRs for the README screenshot (`orca plugin shot . --scenario demo`): a fictional org,
// people and tickets. Never loaded by Orca itself.
import { buildSnapshot } from '../domain/initiatives'
import type { RawPr } from '../domain/pr'
import type { Filters } from '../protocol'

const ME = 'octo-dev'
const HOUR = 3600_000

type Extra = Partial<RawPr> & { waiting?: string[]; approvedBy?: string[]; changesBy?: string; answered?: number; open?: number }

function pr(repo: string, number: number, title: string, base: string, head: string, hoursAgo: number, now: number, extra: Extra = {}): RawPr {
  const { waiting = [], approvedBy = [], changesBy, answered = 0, open = 0, ...rest } = extra
  const reviews = [
    ...approvedBy.map((login) => ({ state: 'APPROVED', author: { login } })),
    ...(changesBy ? [{ state: 'CHANGES_REQUESTED', author: { login: changesBy } }] : [])
  ]
  return {
    number,
    title,
    url: `https://github.com/acme/${repo}/pull/${number}`,
    createdAt: new Date(now - hoursAgo * HOUR).toISOString(),
    state: 'OPEN',
    isDraft: false,
    reviewDecision: changesBy ? 'CHANGES_REQUESTED' : approvedBy.length ? 'APPROVED' : 'REVIEW_REQUIRED',
    additions: (number * 37) % 900 + 12,
    deletions: (number * 11) % 120,
    baseRefName: base,
    headRefName: head,
    author: { login: extra.author?.login ?? ME },
    repository: { name: repo, nameWithOwner: `acme/${repo}` },
    reviewRequests: { nodes: waiting.map((login) => ({ requestedReviewer: { login } })) },
    latestReviews: { nodes: reviews },
    reviewThreads: {
      totalCount: answered + open,
      nodes: [
        ...Array.from({ length: answered }, () => ({ isResolved: true, comments: { nodes: [{ author: { login: 'alice' } }] } })),
        ...Array.from({ length: open }, () => ({ isResolved: false, comments: { nodes: [{ author: { login: 'bob' } }] } }))
      ]
    },
    ...rest
  }
}

export const DEMO_FILTERS: Filters = { account: 'org:acme', range: '30d', from: '', to: '', state: 'all' }

export function demoSnapshot(now = Date.now()) {
  const S = 'feat/checkout'
  const raw: RawPr[] = [
    // APP-142: a checkout stack of four, and a two-PR stack branching off its second PR.
    pr('storefront', 412, 'APP-142: Add the checkout layout and route', 'main', `${S}-01-layout`, 200, now, { approvedBy: ['alice'], answered: 4 }),
    pr('storefront', 413, 'APP-142: Address form with validation', `${S}-01-layout`, `${S}-02-address`, 190, now, { changesBy: 'bob', answered: 3, open: 2 }),
    pr('storefront', 418, 'APP-142: Payment step with saved cards', `${S}-02-address`, `${S}-03-payment`, 150, now, { waiting: ['alice', 'carol'], answered: 1 }),
    pr('storefront', 421, 'APP-142: Order summary and confirmation', `${S}-03-payment`, `${S}-04-summary`, 30, now, { isDraft: true }),
    pr('storefront', 425, 'APP-142: Gift cards at checkout', `${S}-02-address`, 'feat/gift-cards-01-input', 70, now, { waiting: ['carol'] }),
    pr('storefront', 426, 'APP-142: Apply the gift card balance to order totals and refund what is left to the original card', 'feat/gift-cards-01-input', 'feat/gift-cards-02-balance', 20, now, { waiting: ['carol'], answered: 2 }),
    // APP-137: an API stack, one merged.
    pr('api', 88, 'APP-137: Orders endpoint returns line items', 'main', 'feat/orders-01-items', 400, now, { state: 'MERGED', approvedBy: ['alice'] }),
    pr('api', 91, 'APP-137: Paginate the orders endpoint', 'feat/orders-01-items', 'feat/orders-02-paging', 300, now, { waiting: ['bob'], answered: 5 }),
    // APP-150: one PR.
    pr('api', 95, 'APP-150: Rate limit the login endpoint', 'main', 'fix/login-rate-limit', 10, now, { approvedBy: ['bob', 'carol'] }),
    // No ticket.
    pr('docs', 12, 'Fix typos in the contributing guide', 'main', 'docs/typos', 50, now, { waiting: ['alice'] })
  ]
  return buildSnapshot(ME, raw, DEMO_FILTERS, 'author:@me is:pr archived:false org:acme', now)
}

/** Review requests: open PRs by teammates that ask for octo-dev's review, or their team's. */
export function demoReviewSnapshot(now = Date.now()) {
  const by = (login: string) => ({ author: { login } })
  const raw: RawPr[] = [
    // APP-155: a stack of three by alice; the top PR's title wraps, as long titles do in a narrow panel.
    pr('api', 101, 'APP-155: Add the refunds table', 'main', 'feat/refunds-01-table', 40, now, { ...by('alice'), waiting: [ME] }),
    pr('api', 102, 'APP-155: Refunds endpoint', 'feat/refunds-01-table', 'feat/refunds-02-endpoint', 36, now, { ...by('alice'), waiting: [ME, 'carol'], answered: 1, open: 1 }),
    pr('api', 104, 'APP-155: Email the customer when a refund lands and verify the payment provider webhooks before marking it paid', 'feat/refunds-02-endpoint', 'feat/refunds-03-email', 12, now, { ...by('alice'), waiting: [ME] }),
    // APP-149: one PR by bob, asked of the whole web team, on a long branch.
    pr('storefront', 430, 'APP-149: Show delivery estimates on the product page', 'main', 'bob/app-149-show-delivery-estimates-on-the-product-page-with-carrier-cutoffs', 6, now, {
      ...by('bob'),
      reviewRequests: { nodes: [{ requestedReviewer: { slug: 'web' } }] }
    }),
    // No ticket.
    pr('docs', 14, 'Document the release checklist', 'main', 'docs/release-checklist', 70, now, { ...by('carol'), waiting: [ME], approvedBy: [] })
  ]
  return buildSnapshot(ME, raw, { ...DEMO_FILTERS, state: 'open' }, 'review-requested:@me is:pr archived:false is:open org:acme', now)
}

export const DEMO_ACCOUNTS = { login: ME, orgs: ['acme'] }
export const DEMO_BOTS = [{ name: 'Review Bot', specialty: 'Reviews pull requests', paused: false }]
