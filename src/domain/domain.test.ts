import { assert, test } from 'orca/testing'
import { FETCHED_AT, FILTERS, LOGIN, RAW_PRS, REVIEW_FILTERS, REVIEW_RAW_PRS, REVIEW_SEARCH, SEARCH } from '../test/fixtures'
import { buildSnapshot } from './initiatives'
import { cleanTitle, linearKeys } from './pr'
import { searchQuery } from './search'

const snap = buildSnapshot(LOGIN, RAW_PRS, FILTERS, SEARCH, FETCHED_AT)
const stacks = snap.initiatives.flatMap((i) => i.stacks)
const byNumber = new Map(stacks.flatMap((s) => s.prs).map((p) => [p.number, p]))

test('builds the GitHub search from the filters', () => {
  assert.equal(searchQuery(FILTERS, FETCHED_AT), SEARCH)
  assert.equal(
    searchQuery({ account: 'org:TIKR-com', range: '30d', from: '', to: '', state: 'open' }, FETCHED_AT),
    'author:@me is:pr archived:false is:open org:TIKR-com created:>=2026-11-07 sort:created-desc'
  )
  assert.match(searchQuery({ ...FILTERS, account: 'user:IgorHalfeld', range: '7d' }, FETCHED_AT), / user:IgorHalfeld created:>=2026-11-30 /)
  assert.match(searchQuery({ ...FILTERS, range: 'custom', from: '2026-10-01', to: '2026-10-31' }), / created:2026-10-01\.\.2026-10-31 /)
  assert.match(searchQuery({ ...FILTERS, range: 'custom', from: '2026-10-01', to: '' }), / created:>=2026-10-01 /)
  assert.throws(() => searchQuery({ ...FILTERS, range: 'custom', from: '10/1/26', to: '' }), /YYYY-MM-DD/)
  assert.throws(() => searchQuery({ ...FILTERS, account: 'org:bad name' }), /Unknown account/)
})

test('chains base -> head into stacks and splits a fan-out', () => {
  assert.equal(snap.total, 14)
  const ui = stacks.filter((s) => s.repo === 'tikr-admin-ui')
  assert.deepEqual(
    ui.map((s) => [s.name, s.prs.map((p) => p.number), s.onTopOf?.number ?? null, s.trunk]),
    [
      ['Insights UI', [171, 172, 173, 180, 187, 188, 212], null, 'develop'],
      ['Batches', [175, 176], 172, 'feat/macuna/insights-ui-02-models-prompts']
    ]
  )
  assert.equal(ui[1].onTopOf?.stackId, ui[0].id)
})

test('groups by majority Linear key, newest first, No ticket last', () => {
  assert.deepEqual(
    snap.initiatives.map((i) => [i.name, i.stacks.map((s) => s.prs[0].number)]),
    [
      ['DEV-2699', [2159]],
      ['DEV-2182', [171, 175]],
      ['DEV-2185', [2170]],
      ['FE-1306', [1563]],
      ['No ticket', [5]]
    ]
  )
  const dev2182 = snap.initiatives[1]
  assert.equal(dev2182.title, 'Add the Insights Module Skeleton')
  assert.deepEqual(dev2182.keys, ['DEV-2182', 'DEV-2185'])
  assert.deepEqual(snap.initiatives[0].keys, ['DEV-2699', 'DEV-2700'])
  assert.deepEqual(snap.initiatives[4].keys, [])
})

test('labels review status, state and threads', () => {
  assert.equal(byNumber.get(171)!.status.label, 'Waiting on willedouglas')
  assert.equal(byNumber.get(187)!.status.label, 'Draft')
  assert.equal(byNumber.get(212)!.status.label, 'Approved · willedouglas')
  assert.equal(byNumber.get(2159)!.status.kind, 'changes')
  assert.equal(byNumber.get(5)!.status.label, 'Review required')
  assert.deepEqual([byNumber.get(1563)!.state, byNumber.get(1563)!.status.label], ['merged', 'Merged'])
  assert.deepEqual(byNumber.get(173)!.threads, { total: 12, resolved: 0, answered: 11, unanswered: 1 })
})

test('finds Linear keys and cleans titles', () => {
  assert.deepEqual(linearKeys('[Insights] DEV-2182: x and fe-12'), ['DEV-2182', 'FE-12'])
  assert.equal(cleanTitle('[Insights] DEV-2182: Name the Rule'), 'Name the Rule')
  assert.equal(cleanTitle('DEV-2699 - Movers'), 'Movers')
})

test('review requests search for open PRs that ask for your review, whatever the State filter', () => {
  assert.equal(searchQuery(FILTERS, FETCHED_AT, 'review'), REVIEW_SEARCH)
  assert.equal(
    searchQuery({ account: 'org:TIKR-com', range: '7d', from: '', to: '', state: 'all' }, FETCHED_AT, 'review'),
    'review-requested:@me is:pr archived:false is:open org:TIKR-com created:>=2026-11-30 sort:created-desc'
  )
  assert.ok(!searchQuery(FILTERS, FETCHED_AT, 'review').includes('author:@me'))
})

test('review requests keep their authors and group into stacks and tickets like your PRs', () => {
  const review = buildSnapshot(LOGIN, REVIEW_RAW_PRS, REVIEW_FILTERS, REVIEW_SEARCH, FETCHED_AT)
  assert.equal(review.total, 4)
  assert.deepEqual(
    review.initiatives.map((i) => [i.name, i.stacks.map((s) => s.prs.map((p) => `${p.number}@${p.author}`))]),
    [
      ['DEV-2710', [['2164@willedouglas', '2165@willedouglas']]],
      ['FE-1400', [['2189@bobby']]],
      ['No ticket', [['2115@bobby']]]
    ]
  )
  assert.equal(review.initiatives[1].stacks[0].prs[0].status.label, 'Waiting on frontend')
  assert.equal(byNumber.get(171)!.author, LOGIN)
})
