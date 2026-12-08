// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import { FETCHED_AT, LOGIN, RAW_PRS } from './fixtures'
import { buildSnapshot } from './model'
import * as panel from './panel'

const snapshot = { ...buildSnapshot(LOGIN, RAW_PRS, FETCHED_AT), fetchedAt: Date.now() }

test('draws the cached snapshot without fetching, and opens a PR on press', async () => {
  let fetches = 0
  const host = mockHost({
    storage: { snapshot: snapshot as never },
    requests: { 'prs.list': () => (fetches++, { snapshot, error: null }) }
  })
  const view = await mount(panel, { host })
  assert.equal(fetches, 0)
  assert.ok(view.find({ type: 'Heading', text: 'My PRs' }))
  assert.ok(view.find({ type: 'Heading', text: 'Insights UI' }))
  assert.ok(view.find({ text: /4 of 4 waiting for review/ }))
  assert.ok(view.find({ text: 'Waiting on willedouglas' }))
  assert.ok(view.find({ text: 'Approved · willedouglas' }))

  await view.press({ text: /^#171 · / })
  assert.deepEqual(host.callsOf('shell.openExternal').length, 1)

  await view.press({ text: 'Refresh' })
  assert.equal(fetches, 1)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('fetches on open with no cache and shows a gh error', async () => {
  const host = mockHost({
    requests: {
      'prs.list': () => ({ snapshot: null, error: { code: 'gh_missing', message: 'The GitHub CLI (gh) is not installed.' } })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ type: 'Callout' }))
  assert.ok(view.find({ text: 'The GitHub CLI (gh) is not installed.' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('Start Review asks the worker to launch an agent for the stack', async () => {
  const launched: unknown[] = []
  const host = mockHost({
    storage: { snapshot: snapshot as never },
    requests: { 'prs.launch': (input) => (launched.push(input), { terminalId: 't1', workspace: 'compare' }) }
  })
  const view = await mount(panel, { host })
  await view.press({ text: 'Start Review' })
  assert.deepEqual(launched, [{ stackId: snapshot.initiatives[0].stacks[0].id, action: 'review' }])
  assert.ok(view.find({ text: 'Agent started in compare.' }))
  await view.unmount()
})
