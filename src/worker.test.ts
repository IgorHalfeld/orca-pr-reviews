// Runs src/worker.ts's activate(orca) with the orca object Orca passes, over a mock host. The
// gh and orca CLIs are replaced with setRunner, so nothing leaves the test.
import { afterEach, assert, mockHost, mountWorker, test } from 'orca/testing'
import { buildSnapshot } from './domain/initiatives'
import { botHandoff, stackPrompt } from './domain/prompts'
import { FETCHED_AT, FILTERS, LOGIN, RAW_PRS, SEARCH } from './test/fixtures'
import * as main from './worker'
import { setRunner, type Run } from './worker/exec'
import { fetchSnapshot, GhError } from './worker/github'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FILTERS, SEARCH, FETCHED_AT)
const dev2182 = snapshot.initiatives.find((i) => i.id === 'DEV-2182')!
const stack = dev2182.stacks[0]
const page = (nodes: unknown[], hasNextPage: boolean, endCursor: string | null) =>
  JSON.stringify({ data: { viewer: { login: LOGIN }, search: { pageInfo: { hasNextPage, endCursor }, nodes } } })

afterEach(() => setRunner(null))

function fakeRunner(answer: (file: string, args: string[]) => string): { calls: [string, string[]][]; run: Run } {
  const calls: [string, string[]][] = []
  return {
    calls,
    run: async (file, args) => {
      calls.push([file, args])
      return answer(file, args)
    }
  }
}

test('fetchSnapshot pages through gh with the filters search', async () => {
  const fake = fakeRunner((_f, args) =>
    args.includes('cursor=c1') ? page(RAW_PRS.slice(4), false, null) : page(RAW_PRS.slice(0, 4), true, 'c1')
  )
  setRunner(fake.run)
  const snap = await fetchSnapshot(FILTERS, FETCHED_AT)
  assert.equal(fake.calls.length, 2)
  assert.ok(fake.calls[0][1].includes(`q=${SEARCH}`))
  assert.equal(snap.total, 14)
  assert.deepEqual(snap.filters, FILTERS)
})

test('fetchSnapshot explains a missing or signed-out gh and bad dates', async () => {
  setRunner(async () => { throw Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' }) })
  await assert.rejects(fetchSnapshot(FILTERS), (e: unknown) => e instanceof GhError && e.code === 'gh_missing')
  setRunner(async () => { throw Object.assign(new Error('exit 4'), { code: 4, stderr: 'please run:  gh auth login' }) })
  await assert.rejects(fetchSnapshot(FILTERS), (e: unknown) => e instanceof GhError && e.code === 'gh_signed_out')
  await assert.rejects(
    fetchSnapshot({ ...FILTERS, range: 'custom', from: 'soon', to: '' }),
    (e: unknown) => e instanceof GhError && e.code === 'bad_filters'
  )
})

test('prs.accounts and prs.bots read gh and the orca CLI and cache them', async () => {
  setRunner(fakeRunner((file, args) => {
    if (args[0] === 'bot') return JSON.stringify({ ok: true, result: { bots: [{ name: 'Chad PR Review', specialty: 'Reviews PRs', paused: false }] } })
    if (args[1] === 'user') return 'IgorHalfeld\n'
    return 'TIKR-com\nvuejs-br\n'
  }).run)
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('prs.accounts'), { accounts: { login: 'IgorHalfeld', orgs: ['TIKR-com', 'vuejs-br'] }, error: null })
  assert.deepEqual(await worker.request('prs.bots'), { bots: [{ name: 'Chad PR Review', specialty: 'Reviews PRs', paused: false }], error: null })
  assert.deepEqual(host.data().storage.bots, [{ name: 'Chad PR Review', specialty: 'Reviews PRs', paused: false }])
  await worker.deactivate()
})

const workspaces = {
  'project.list': { projects: [{ id: 'p1', name: 'tikr-admin-ui', kind: 'git', hostId: 'local', path: '/r/tikr-admin-ui' }], truncated: false },
  'workspace.list': {
    workspaces: [
      { id: 'w-main', kind: 'worktree', name: 'tikr-admin-ui', projectId: 'p1', path: '/r/tikr-admin-ui', branch: 'develop', hostId: 'local' },
      { id: 'w-top', kind: 'worktree', name: 'escape', projectId: 'p1', path: '/w/escape', branch: 'feat/macuna/insights-ui-escape-code-label', hostId: 'local' }
    ],
    truncated: false
  },
  'agent.launch': { terminalId: 't1' }
}

test('Address review comments launches the chosen agent on the stack top branch', async () => {
  const host = mockHost({ storage: { snapshot: snapshot as never }, results: workspaces })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('prs.launch', { stackId: stack.id, action: 'address', agent: 'codex' }), { message: 'Codex started in escape.' })
  assert.deepEqual(await worker.request('prs.launch', { stackId: stack.id, action: 'review', target: 'agent' }), { message: 'Claude started in escape.' })
  assert.deepEqual(await worker.request('prs.launch', { stackId: stack.id, action: 'address', agent: 'claude', models: { claude: 'claude-opus-5-5', codex: '' } }), { message: 'Claude (claude-opus-5-5) started in escape.' })
  assert.deepEqual(await worker.request('prs.launch', { stackId: stack.id, action: 'address', agent: 'claude', models: { claude: 'x; rm -rf ~', codex: '' } }), { message: 'Claude started in escape.' })
  assert.deepEqual(host.callsOf('agent.launch').slice(0, 2), [
    { workspaceId: 'w-top', agent: 'codex', prompt: stackPrompt(stack, 'address') },
    { workspaceId: 'w-top', agent: 'claude', prompt: stackPrompt(stack, 'review') }
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('Start Review hands the stack to a bot through the orca CLI', async () => {
  const fake = fakeRunner(() => '{"ok":true}')
  setRunner(fake.run)
  const worker = await mountWorker(main, { host: mockHost({ storage: { snapshot: snapshot as never } }) })
  assert.deepEqual(await worker.request('prs.launch', { stackId: stack.id, action: 'review', target: 'bot:Chad PR Review' }), { message: 'Sent to Chad PR Review.' })
  const { subject, body } = botHandoff(stack)
  assert.deepEqual(fake.calls[0][1], ['orchestration', 'send', '--to', 'bot:Chad PR Review', '--type', 'handoff', '--subject', subject, '--body', body, '--json'])
  assert.match(body, /https:\/\/github\.com\/TIKR-com\/tikr-admin-ui\/pull\/171/)
  assert.match(subject, /Insights UI \(TIKR-com\/tikr-admin-ui #171–#212\)/)
  await worker.deactivate()
})

test('prs.launch refuses a stack it does not know', async () => {
  const worker = await mountWorker(main, { host: mockHost({ storage: { snapshot: snapshot as never } }) })
  await assert.rejects(worker.request('prs.launch', { stackId: 'nope#1', action: 'review' }))
  await worker.deactivate()
})


test('the hook adds --model only to the launch the worker queued', async () => {
  const worker = await mountWorker(main, { host: mockHost() })
  const event = { agent: 'claude', workspaceId: 'w-top', workspaceKind: 'worktree' as const, command: 'claude', env: {} }
  const decision = await worker.hooks.fire('agent.launch.before', event)
  assert.equal(decision.kind === 'continue' && decision.event.command, 'claude')
  await worker.deactivate()
})
