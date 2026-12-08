// The plugin's worker (manifest `main`): wires the panel's requests and the agent.launch.before
// hook to the modules in src/worker/ and src/domain/. Orca transpiles it on load; a save restarts
// it and drops in-memory state, so what must last lives in orca.storage.
import type { OrcaWorkerApi } from 'orca/worker'
import { applyQueuedModel, ModelQueue } from './domain/models'
import { STORAGE_KEYS, type Accounts, type Bot, type PrStack, type Snapshot } from './protocol'
import { fetchAccounts, fetchSnapshot, toListError } from './worker/github'
import { createLauncher } from './worker/launcher'
import { fetchBots } from './worker/orca-cli'

async function stored<T>(orca: OrcaWorkerApi, key: string): Promise<T | null> {
  const value = await orca.storage.get(key)
  return value === null || value === undefined ? null : (value as unknown as T)
}

const findStack = (snapshot: Snapshot | null, stackId: string): PrStack | undefined =>
  snapshot?.initiatives.flatMap((i) => i.stacks).find((s) => s.id === stackId)

export default function activate(orca: OrcaWorkerApi): void {
  const models = new ModelQueue()
  const launch = createLauncher(orca, models)

  // Adds `--model` to launches this worker asked for; every other launch passes unchanged.
  orca.hooks.on('agent.launch.before', (event, next) => next({ ...event, command: applyQueuedModel(models, event) }))

  orca.panels.handle('prs.list', async ({ filters }) => {
    try {
      const snapshot = await fetchSnapshot(filters)
      await orca.storage.set(STORAGE_KEYS.snapshot, snapshot as never)
      return { snapshot, error: null }
    } catch (error) {
      const e = toListError(error)
      orca.log(`prs.list failed: ${e.code}: ${e.message}`)
      return { snapshot: await stored<Snapshot>(orca, STORAGE_KEYS.snapshot), error: e }
    }
  })

  orca.panels.handle('prs.accounts', async () => {
    try {
      const accounts = await fetchAccounts()
      await orca.storage.set(STORAGE_KEYS.accounts, accounts as never)
      return { accounts, error: null }
    } catch (error) {
      return { accounts: await stored<Accounts>(orca, STORAGE_KEYS.accounts), error: toListError(error) }
    }
  })

  orca.panels.handle('prs.bots', async () => {
    try {
      const bots = await fetchBots()
      await orca.storage.set(STORAGE_KEYS.bots, bots as never)
      return { bots, error: null }
    } catch (error) {
      orca.log(`prs.bots failed: ${(error as Error).message}`)
      const cached = await stored<Bot[]>(orca, STORAGE_KEYS.bots)
      return { bots: Array.isArray(cached) ? cached : [], error: (error as Error).message }
    }
  })

  orca.panels.handle('prs.launch', async ({ stackId, ...request }) => {
    const stack = findStack(await stored<Snapshot>(orca, STORAGE_KEYS.snapshot), stackId)
    if (!stack) throw Object.assign(new Error('That stack is gone. Refresh and try again.'), { code: 'not_found' })
    return launch(stack, request)
  })
}
