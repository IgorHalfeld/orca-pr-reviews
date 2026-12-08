// What the panel does: load saved state, fetch both tabs, change tabs, filters and models, launch.
// Every worker request goes through here.
import { plugin, read, set, storage, type Tone } from 'orca'
import {
  DEFAULT_FILTERS,
  MODEL_RE,
  PR_KINDS,
  STORAGE_KEYS,
  type Accounts,
  type AgentKind,
  type AgentModels,
  type Bot,
  type Filters,
  type PrKind,
  type ReviewTarget,
  type Snapshot,
  type PrStack,
  type StackAction
} from '../protocol'
import { CUSTOM_MODEL_VALUE, DEFAULT_MODEL_VALUE } from './options'
import {
  accounts,
  addressAgent,
  agentModels,
  bots,
  currentSnapshot,
  customDraft,
  customFor,
  draftFrom,
  draftTo,
  error,
  filters,
  instructions,
  launches,
  loading,
  remember,
  reviewTarget,
  snapshots,
  STALE_MS,
  tab,
  touched
} from './state'

/** Bumped per fetch of each tab, so an older answer that lands late never replaces a newer one. */
const fetchSeq: Record<PrKind, number> = { mine: 0, review: 0 }

async function fetchKind(kind: PrKind): Promise<void> {
  const seq = ++fetchSeq[kind]
  const current = () => seq === fetchSeq[kind]
  set(loading, { ...read(loading), [kind]: true })
  try {
    const answer = await plugin.request('prs.list', { filters: read(filters), kind }, { timeoutMs: 90_000 })
    if (!current()) return
    if (answer.snapshot) set(snapshots, { ...read(snapshots), [kind]: answer.snapshot })
    set(error, { ...read(error), [kind]: answer.error })
  } catch (e) {
    if (current()) set(error, { ...read(error), [kind]: { code: 'gh_failed', message: (e as Error).message || 'The worker did not answer.' } })
  } finally {
    if (current()) set(loading, { ...read(loading), [kind]: false })
  }
}

/** Refetches both tabs (their counts both show), or only the kinds given. */
export async function refresh(kinds: PrKind[] = PR_KINDS): Promise<void> {
  await Promise.all(kinds.map(fetchKind))
}

/** A filter change refetches at once, except picking "Custom range", which waits for Apply. */
export function changeFilters(patch: Partial<Filters>): void {
  const next: Filters = { ...read(filters), ...patch }
  remember(filters, STORAGE_KEYS.filters, next)
  if (patch.range === 'custom') {
    set(draftFrom, next.from)
    set(draftTo, next.to)
    return
  }
  // Review requests are always open PRs, so the State filter only changes My PRs.
  void refresh(Object.keys(patch).every((k) => k === 'state') ? ['mine'] : PR_KINDS)
}

export const chooseTab = (value: string) => remember(tab, STORAGE_KEYS.tab, value === 'review' ? 'review' : 'mine')

export function applyCustomRange(): void {
  remember(filters, STORAGE_KEYS.filters, {
    ...read(filters),
    range: 'custom',
    from: read(draftFrom).trim(),
    to: read(draftTo).trim()
  })
  void refresh()
}

export const chooseAgent = (agent: string) => remember(addressAgent, STORAGE_KEYS.addressAgent, agent as AgentKind)
export const chooseReviewTarget = (target: string) => remember(reviewTarget, STORAGE_KEYS.reviewTarget, target as ReviewTarget)

function setModel(agent: AgentKind, model: string): void {
  remember(agentModels, STORAGE_KEYS.agentModels, { ...read(agentModels), [agent]: model })
}

/** A model select changed; "Custom model id…" opens the id field in that stack's card. */
export function chooseModel(agent: AgentKind, stackId: string, value: string): void {
  if (value === CUSTOM_MODEL_VALUE) {
    set(customFor, { agent, stackId })
    set(customDraft, read(agentModels)[agent])
    return
  }
  set(customFor, null)
  setModel(agent, value === DEFAULT_MODEL_VALUE ? '' : value)
}

export function saveCustomModel(): void {
  const agent = read(customFor)?.agent
  const model = read(customDraft).trim()
  if (!agent || (model && !MODEL_RE.test(model))) return
  set(customFor, null)
  setModel(agent, model)
}

export const cancelCustomModel = () => set(customFor, null)

export const typeInstructions = (stackId: string, text: string) => set(instructions, { ...read(instructions), [stackId]: text })

export async function launch(stack: PrStack, action: StackAction): Promise<void> {
  const note = (tone: Tone, text: string) => set(launches, { ...read(launches), [stack.id]: { tone, text } })
  const target = read(reviewTarget)
  note(
    'neutral',
    action === 'address' ? 'Starting an agent on the comments…' : target === 'agent' ? 'Starting a review agent…' : `Sending to ${target.slice(4)}…`
  )
  try {
    const { message } = await plugin.request('prs.launch', {
      stackId: stack.id,
      action,
      agent: read(addressAgent),
      target,
      models: read(agentModels),
      instructions: (read(instructions)[stack.id] ?? '').trim()
    })
    note('success', message)
  } catch (e) {
    note('danger', (e as Error).message || 'Could not start it.')
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const validModel = (v: unknown) => (typeof v === 'string' && (v === '' || MODEL_RE.test(v)) ? v : '')

/** Loads what storage holds, then fetches what is missing or stale. */
export async function loadSaved(signal: AbortSignal): Promise<void> {
  const keys = [
    STORAGE_KEYS.snapshot,
    STORAGE_KEYS.reviewSnapshot,
    STORAGE_KEYS.tab,
    STORAGE_KEYS.accounts,
    STORAGE_KEYS.bots,
    STORAGE_KEYS.filters,
    STORAGE_KEYS.addressAgent,
    STORAGE_KEYS.reviewTarget,
    STORAGE_KEYS.agentModels
  ]
  const [cachedSnap, cachedReview, savedTab, cachedAccounts, cachedBots, savedFilters, savedAgent, savedTarget, savedModels] = await Promise.all(
    keys.map((k) => storage.get(k).catch(() => null))
  )
  if (signal.aborted) return

  if ((savedTab === 'mine' || savedTab === 'review') && !touched.has(STORAGE_KEYS.tab)) set(tab, savedTab)
  if (isObject(savedFilters) && !touched.has(STORAGE_KEYS.filters)) {
    set(filters, { ...DEFAULT_FILTERS, ...(savedFilters as Partial<Filters>) })
  }
  if ((savedAgent === 'claude' || savedAgent === 'codex') && !touched.has(STORAGE_KEYS.addressAgent)) {
    set(addressAgent, savedAgent)
  }
  if (
    !touched.has(STORAGE_KEYS.reviewTarget) &&
    typeof savedTarget === 'string' &&
    (savedTarget === 'agent' || savedTarget.startsWith('bot:'))
  ) {
    set(reviewTarget, savedTarget as ReviewTarget)
  }
  if (isObject(savedModels) && !touched.has(STORAGE_KEYS.agentModels)) {
    const m = savedModels as Partial<AgentModels>
    set(agentModels, { claude: validModel(m.claude), codex: validModel(m.codex) })
  }
  set(snapshots, {
    mine: isObject(cachedSnap) ? (cachedSnap as unknown as Snapshot) : read(snapshots).mine,
    review: isObject(cachedReview) ? (cachedReview as unknown as Snapshot) : read(snapshots).review
  })
  if (isObject(cachedAccounts)) set(accounts, cachedAccounts as unknown as Accounts)
  if (Array.isArray(cachedBots)) set(bots, cachedBots as unknown as Bot[])
  set(draftFrom, read(filters).from)
  set(draftTo, read(filters).to)

  const stale = PR_KINDS.filter((kind) => {
    const cached = currentSnapshot(kind)
    return !cached || Date.now() - cached.fetchedAt > STALE_MS
  })
  if (stale.length > 0) void refresh(stale)
  if (!isObject(cachedAccounts)) {
    void plugin.request('prs.accounts').then((a) => a.accounts && set(accounts, a.accounts)).catch(() => {})
  }
  void plugin.request('prs.bots').then((b) => set(bots, b.bots)).catch(() => {})
}
