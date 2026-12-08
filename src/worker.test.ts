// Runs src/worker.ts's activate(orca) with the orca object Orca passes, over a mock host.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { FETCHED_AT, LOGIN, RAW_PRS } from './fixtures'
import { buildSnapshot } from './model'
import * as main from './worker'
import { fetchSnapshot, GhError, stackPrompt } from './worker'

const snapshot = buildSnapshot(LOGIN, RAW_PRS, FETCHED_AT)
const page = (nodes: unknown[], hasNextPage: boolean, endCursor: string | null) =>
  JSON.stringify({ data: { viewer: { login: LOGIN }, search: { pageInfo: { hasNextPage, endCursor }, nodes } } })

test('fetchSnapshot pages through gh and builds the snapshot', async () => {
  const calls: string[][] = []
  const snap = await fetchSnapshot(async (_file, args) => {
    calls.push(args)
    return args.includes('cursor=c1') ? page(RAW_PRS.slice(4), false, null) : page(RAW_PRS.slice(0, 4), true, 'c1')
  })
  assert.equal(calls.length, 2)
  assert.equal(snap.total, 8)
  assert.equal(snap.login, LOGIN)
})

test('fetchSnapshot explains a missing or signed-out gh', async () => {
  const enoent = Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' })
  await assert.rejects(
    fetchSnapshot(async () => { throw enoent }),
    (e: unknown) => e instanceof GhError && e.code === 'gh_missing'
  )
  const signedOut = Object.assign(new Error('exit 4'), { code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login' })
  await assert.rejects(
    fetchSnapshot(async () => { throw signedOut }),
    (e: unknown) => e instanceof GhError && e.code === 'gh_signed_out'
  )
})

test('prs.launch starts claude in the workspace on the stack top branch', async () => {
  const stack = snapshot.initiatives[0].stacks[0]
  const host = mockHost({
    storage: { snapshot: snapshot as never },
    results: {
      'project.list': { projects: [{ id: 'p1', name: 'tikr-admin-ui', kind: 'git', hostId: 'local', path: '/r/tikr-admin-ui' }], truncated: false },
      'workspace.list': {
        workspaces: [
          { id: 'w-main', kind: 'worktree', name: 'tikr-admin-ui', projectId: 'p1', path: '/r/tikr-admin-ui', branch: 'develop', hostId: 'local' },
          { id: 'w-top', kind: 'worktree', name: 'compare', projectId: 'p1', path: '/w/compare', branch: 'feat/macuna/insights-ui-compare-runs', hostId: 'local' }
        ],
        truncated: false
      },
      'agent.launch': { terminalId: 't1' }
    }
  })
  const worker = await mountWorker(main, { host })
  const answer = await worker.request('prs.launch', { stackId: stack.id, action: 'review' })
  assert.deepEqual(answer, { terminalId: 't1', workspace: 'compare' })
  assert.deepEqual(host.callsOf('agent.launch'), [ { workspaceId: 'w-top', agent: 'claude', prompt: stackPrompt(stack, 'review') }])
  assert.match(stackPrompt(stack, 'address'), /#171 .*\n.*#172/)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('prs.launch refuses a stack it does not know', async () => {
  const worker = await mountWorker(main, { host: mockHost({ storage: { snapshot: snapshot as never } }) })
  await assert.rejects(worker.request('prs.launch', { stackId: 'nope#1', action: 'review' }))
  await worker.deactivate()
})
