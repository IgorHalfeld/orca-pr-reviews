// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import { buildSnapshot } from './domain/initiatives'
import * as panel from './panel'
import { modelOptions, openInitiatives } from './panel/options'
import { FILTERS, LOGIN, RAW_PRS, REVIEW_FILTERS, REVIEW_RAW_PRS, REVIEW_SEARCH, SEARCH } from './test/fixtures'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FILTERS, SEARCH, Date.now())
const reviewSnapshot = buildSnapshot(LOGIN, REVIEW_RAW_PRS, REVIEW_FILTERS, REVIEW_SEARCH, Date.now())
type ListInput = { filters: typeof FILTERS; kind?: 'mine' | 'review' }
/** A prs.list stub that answers each tab with its own snapshot. */
const list = (asked: ListInput[] = []) => (input: never) => {
  const i = input as ListInput
  asked.push(i)
  return { snapshot: i.kind === 'review' ? reviewSnapshot : snapshot, error: null }
}
const accounts = { login: LOGIN, orgs: ['TIKR-com'] }
const bots = [{ name: 'Chad PR Review', specialty: '', paused: false }]

function host(extra: { requests?: Record<string, (input: never) => unknown>; storage?: Record<string, unknown> } = {}) {
  return mockHost({
    storage: { snapshot, reviewSnapshot, filters: FILTERS, accounts, bots, ...extra.storage } as never,
    requests: { 'prs.bots': () => ({ bots, error: null }), ...extra.requests } as never
  })
}

test('draws the cached snapshot as initiatives, chains and single rows', async () => {
  let fetches = 0
  const h = host({ requests: { 'prs.list': () => (fetches++, { snapshot, error: null }) } })
  const view = await mount(panel, { host: h })
  assert.equal(fetches, 0)
  assert.ok(view.find({ type: 'Heading', text: 'My PRs' }))
  assert.ok(view.find({ text: 'My PRs · 14' }))
  assert.ok(view.find({ text: 'Review requests · 4' }))
  assert.deepEqual(
    view.findAll({ type: 'Heading' }).map((h) => h.text),
    ['My PRs', 'DEV-2699', 'Movers Story Check Hand-Over', 'DEV-2182', 'Insights UI', 'Batches', 'DEV-2185', 'FE-1306', 'No ticket']
  )
  // Top of the stack first, trunk last.
  const positions = view.findAll({ text: /^\d+\/7$/ }).map((n) => n.text)
  assert.deepEqual(positions, ['7/7', '6/7', '5/7', '4/7', '3/7', '2/7', '1/7'])
  assert.ok(view.find({ text: /Trunk develop/ }))
  assert.ok(view.find({ text: 'Merged' }))

  await view.press({ text: /^#171 · / })
  assert.equal(h.callsOf('shell.openExternal').length, 1)

  await view.press({ label: 'Collapse Insights UI' })
  assert.equal(view.find({ text: '7/7' }), null)
  assert.ok(view.find({ text: /4 waiting · 1 approved · 2 draft/ }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('changing a filter refetches both tabs with it and remembers it', async () => {
  const asked: ListInput[] = []
  const h = host({ requests: { 'prs.list': list(asked) } })
  const view = await mount(panel, { host: h })
  await view.select({ label: 'Account' }, 'org:TIKR-com')
  const filters = { ...FILTERS, account: 'org:TIKR-com' }
  assert.deepEqual(asked, [{ filters, kind: 'mine' }, { filters, kind: 'review' }])
  assert.equal((h.data().storage.filters as { account: string }).account, 'org:TIKR-com')

  // Review requests are always open PRs, so State only refetches My PRs.
  await view.select({ label: 'State' }, 'open')
  assert.deepEqual(asked.slice(2).map((a) => a.kind), ['mine'])

  await view.select({ label: 'Created' }, 'custom')
  assert.equal(asked.length, 3) // waits for Apply
  await view.type({ label: 'From' }, '2026-10-01')
  await view.press({ text: 'Apply' })
  assert.deepEqual(asked.slice(3).map((a) => [a.kind, a.filters.from]), [['mine', '2026-10-01'], ['review', '2026-10-01']])
  await view.unmount()
})

test('Review requests lists other people\'s PRs with their authors and only Start Review', async () => {
  const launched: unknown[] = []
  const h = host({ requests: { 'prs.launch': (input: never) => (launched.push(input), { message: 'Claude started in movers.' }) } })
  const view = await mount(panel, { host: h })
  await view.select({ label: 'PR lists' }, 'review')
  assert.equal(h.data().storage.tab, 'review')
  assert.deepEqual(
    view.findAll({ type: 'Heading' }).map((n) => n.text),
    ['Review requests', 'DEV-2710', 'Movers', 'FE-1400', 'No ticket']
  )
  assert.ok(view.find({ text: /^by @willedouglas · cdk-backend · #2164–#2165/ }))
  assert.ok(view.find({ text: /^by @willedouglas · develop ← / }))
  assert.ok(view.find({ text: /^by @bobby · terminal-nuxt2 · develop ← feat\/watchlist-bulk-edit/ }))
  assert.ok(view.find({ text: 'Waiting on frontend' }))
  assert.equal(view.findAll({ role: 'button', text: 'Address review comments' }).length, 0)
  assert.equal(view.find({ label: 'State' }), null)
  const starts = view.findAll({ role: 'button', text: 'Start Review' })
  assert.equal(starts.length, 3)
  // Each card has its own instructions field; its text goes with that card's Start Review.
  const fields = view.findAll({ label: 'Instructions' })
  assert.equal(fields.length, 3)
  await view.type(fields[0], '  focus on the migration  ')
  await view.press(starts[0])
  assert.deepEqual(launched.at(-1), {
    stackId: reviewSnapshot.initiatives[0].stacks[0].id,
    action: 'review',
    agent: 'claude',
    target: 'agent',
    models: { claude: '', codex: '' },
    instructions: 'focus on the migration'
  })
  await view.press(starts[1])
  assert.equal((launched.at(-1) as { instructions: string }).instructions, '')
  assert.ok(view.find({ text: 'Claude started in movers.' }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('reopening the panel restores the selected tab', async () => {
  const h = host()
  let view = await mount(panel, { host: h })
  await view.select({ label: 'PR lists' }, 'review')
  await view.unmount()
  view = await mount(panel, { host: h })
  assert.equal(view.valueOf({ label: 'PR lists' }), 'review')
  assert.ok(view.find({ type: 'Heading', text: 'Review requests' }))
  await view.select({ label: 'PR lists' }, 'mine')
  assert.equal(h.data().storage.tab, 'mine')
  await view.unmount()
})

test('the Review requests count and empty state come from its own list', async () => {
  const view = await mount(panel, {
    host: mockHost({
      storage: { snapshot, filters: FILTERS } as never,
      requests: {
        'prs.list': (input: never) =>
          (input as ListInput).kind === 'review'
            ? { snapshot: { ...reviewSnapshot, total: 0, initiatives: [] }, error: null }
            : { snapshot, error: null },
        'prs.accounts': () => ({ accounts, error: null }),
        'prs.bots': () => ({ bots, error: null })
      } as never
    })
  })
  assert.ok(view.find({ text: 'Review requests · 0' }))
  await view.select({ label: 'PR lists' }, 'review')
  assert.ok(view.find({ type: 'EmptyState' }))
  assert.ok(view.find({ type: 'Heading', text: 'Review requests' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('fetches on open with no cache and shows a gh error', async () => {
  const view = await mount(panel, {
    host: mockHost({
      requests: {
        'prs.list': () => ({ snapshot: null, error: { code: 'gh_missing', message: 'The GitHub CLI (gh) is not installed.' } }),
        'prs.accounts': () => ({ accounts: null, error: null }),
        'prs.bots': () => ({ bots: [], error: null })
      }
    })
  })
  assert.ok(view.find({ type: 'Callout' }))
  assert.ok(view.find({ text: 'The GitHub CLI (gh) is not installed.' }))
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('Start Review and Address use the remembered target and agent', async () => {
  const launched: unknown[] = []
  const h = host({ requests: { 'prs.launch': (input: never) => (launched.push(input), { message: 'Sent to Chad PR Review.' }) } })
  const view = await mount(panel, { host: h })
  const stackId = snapshot.initiatives[1].stacks[0].id
  await view.select({ label: 'Review with' }, 'bot:Chad PR Review')
  await view.select({ label: 'Agent' }, 'codex')
  const reviews = view.findAll({ text: 'Start Review', role: 'button' })
  await view.press(reviews[1]) // DEV-2182's Insights UI stack (DEV-2699's is first)
  assert.deepEqual(launched.at(-1), { stackId, action: 'review', agent: 'codex', target: 'bot:Chad PR Review', models: { claude: '', codex: '' }, instructions: '' })
  assert.ok(view.find({ text: 'Sent to Chad PR Review.' }))
  assert.equal(h.data().storage.reviewTarget, 'bot:Chad PR Review')
  assert.equal(h.data().storage.addressAgent, 'codex')
  await view.unmount()
})

test('opens the newest initiatives within the PR budget and remembers toggles', () => {
  const big = (id: string, prs: number) => ({ id, stacks: [{ prs: Array.from({ length: prs }) }] }) as never
  const list = [big('a', 30), big('b', 15), big('c', 5), big('d', 50)]
  assert.deepEqual([...openInitiatives(list, {})], ['a', 'c'])
  assert.deepEqual([...openInitiatives(list, { a: false, d: true })], ['b', 'c', 'd'])
})

test('reopening the panel restores the saved filters, agent and review target', async () => {
  const asked: ListInput[] = []
  const h = host({ requests: { 'prs.list': list(asked) } })
  let view = await mount(panel, { host: h })
  await view.select({ label: 'Agent' }, 'codex') // drawn while the cached snapshot matches
  await view.select({ label: 'Account' }, 'org:TIKR-com')
  await view.select({ label: 'State' }, 'open')
  await view.select({ label: 'Created' }, 'custom')
  await view.type({ label: 'From' }, '2026-10-01')
  await view.press({ text: 'Apply' })
  await view.unmount()

  view = await mount(panel, { host: h })
  assert.equal(view.valueOf({ label: 'Account' }), 'org:TIKR-com')
  assert.equal(view.valueOf({ label: 'State' }), 'open')
  assert.equal(view.valueOf({ label: 'Created' }), 'custom')
  assert.equal(view.valueOf({ label: 'From' }), '2026-10-01')
  assert.equal(h.data().storage.addressAgent, 'codex')
  // The saved filters drive the fetch on reopen.
  const saved = { account: 'org:TIKR-com', range: 'custom', from: '2026-10-01', to: '', state: 'open' }
  assert.deepEqual(asked.slice(-2), [{ filters: saved, kind: 'mine' }, { filters: saved, kind: 'review' }])
  await view.unmount()
})

test('picks a model per agent, accepts a custom id, and sends it with the launch', async () => {
  const launched: { models?: unknown }[] = []
  const h = host({ requests: { 'prs.launch': (input: never) => (launched.push(input), { message: 'ok' }) } })
  let view = await mount(panel, { host: h })
  await view.select({ label: 'Review model' }, 'claude-opus-5-5')
  assert.ok(modelOptions('claude', '').some((o) => o.label === 'Opus 5.5'))
  await view.select({ label: 'Agent' }, 'codex')
  await view.select({ label: 'Address model' }, 'custom')
  await view.type({ label: 'Codex model id' }, 'gpt-5-codex')
  await view.press({ text: 'Use model' })
  assert.deepEqual(h.data().storage.agentModels, { claude: 'claude-opus-5-5', codex: 'gpt-5-codex' })
  await view.press(view.findAll({ text: 'Start Review', role: 'button' })[1])
  assert.deepEqual(launched.at(-1)!.models, { claude: 'claude-opus-5-5', codex: 'gpt-5-codex' })
  await view.unmount()

  view = await mount(panel, { host: h })
  assert.equal(view.valueOf({ label: 'Review model' }), 'claude-opus-5-5')
  assert.equal(view.findAll({ label: 'Address model' }).length > 0, true)
  assert.equal(view.valueOf({ label: 'Address model' }), 'gpt-5-codex')
  await view.unmount()
})

test('single PRs get the same actions as stacks; Address is disabled without comments', async () => {
  const view = await mount(panel, { host: host() })
  const open = openInitiatives(snapshot.initiatives, {})
  const shown = snapshot.initiatives.filter((i) => open.has(i.id)).flatMap((i) => i.stacks)
  const addresses = view.findAll({ role: 'button', text: 'Address review comments' })
  assert.equal(view.findAll({ role: 'button', text: 'Start Review' }).length, shown.length)
  assert.equal(addresses.length, shown.length)
  // #2170 (DEV-2185) is a single PR with no threads.
  const disabled = addresses.filter((b) => b.disabled)
  assert.ok(disabled.length >= 1)
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
