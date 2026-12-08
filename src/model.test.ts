import { assert, test } from 'orca/testing'
import { FETCHED_AT, LOGIN, RAW_PRS } from './fixtures'
import { buildSnapshot, cleanTitle, linearKeys } from './model'

const snap = buildSnapshot(LOGIN, RAW_PRS, FETCHED_AT)
const stacks = snap.initiatives.flatMap((i) => i.stacks)

test('chains base -> head into stacks, splitting where the ticket changes', () => {
  assert.equal(snap.total, 8)
  const ui = stacks.filter((s) => s.repo === 'tikr-admin-ui')
  assert.deepEqual(
    ui.map((s) => s.prs.map((p) => p.number)),
    [[171, 172, 173, 180], [187, 188], [212]]
  )
  assert.deepEqual(ui.map((s) => s.onTopOf), [null, 180, 188])
  assert.equal(ui[0].name, 'Insights UI')
  assert.equal(ui[0].waiting, 4)
  assert.equal(ui[2].name, 'Name the Escape Code Rule on the Run Page')
})

test('groups stacks into initiatives by Linear key and stacking, oldest first', () => {
  assert.deepEqual(
    snap.initiatives.map((i) => [i.name, i.keys, i.stacks.length]),
    [
      ['Insights UI', ['DEV-2182', 'DEV-2185'], 3],
      ['Movers Story Check Hand-Over', ['DEV-2699'], 1]
    ]
  )
})

test('labels review status and counts answered threads', () => {
  const byNumber = new Map(stacks.flatMap((s) => s.prs).map((p) => [p.number, p]))
  assert.equal(byNumber.get(171)!.status.label, 'Waiting on willedouglas')
  assert.equal(byNumber.get(187)!.status.label, 'Draft')
  assert.equal(byNumber.get(212)!.status.label, 'Approved · willedouglas')
  assert.equal(byNumber.get(2159)!.status.kind, 'changes')
  assert.deepEqual(byNumber.get(173)!.threads, { total: 12, resolved: 0, answered: 11, unanswered: 1 })
})

test('finds Linear keys and cleans titles', () => {
  assert.deepEqual(linearKeys('[Insights] DEV-2182: x and fe-12'), ['DEV-2182', 'FE-12'])
  assert.equal(cleanTitle('[Insights] DEV-2182: Name the Rule'), 'Name the Rule')
  assert.equal(cleanTitle('DEV-2699 - Movers'), 'Movers')
})
