// The panel's state. Values the worker also uses, and the person's choices, mirror the plugin's
// storage (STORAGE_KEYS): they are plain atoms loaded in setup and written with `remember`,
// because a `persist: 'storage'` atom keeps only the first set a panel makes to it in Orca 1.4.292.
import { atom, read, set, storage, type Atom, type Tone } from 'orca'
import {
  DEFAULT_FILTERS,
  DEFAULT_MODELS,
  type Accounts,
  type AgentKind,
  type AgentModels,
  type Bot,
  type Filters,
  type ListError,
  type PrKind,
  type ReviewTarget,
  type Snapshot,
  scopedFilters
} from '../protocol'

// Written by the worker: the last snapshot of each tab.
export const snapshots = atom<Record<PrKind, Snapshot | null>>('snapshots', { mine: null, review: null })
export const accounts = atom<Accounts | null>('accounts', null)
export const bots = atom<Bot[]>('bots', [])

// The person's choices.
/** The selected tab. */
export const tab = atom<PrKind>('tab', 'mine')
export const filters = atom<Filters>('filters', DEFAULT_FILTERS)
export const addressAgent = atom<AgentKind>('addressAgent', 'claude')
export const reviewTarget = atom<ReviewTarget>('reviewTarget', 'agent')
export const agentModels = atom<AgentModels>('agentModels', DEFAULT_MODELS)

// View state kept across panel runs (Orca's own panel store).
/** Stack ids the person collapsed. */
export const collapsed = atom<Record<string, boolean>>('collapsed', {}, { persist: 'plugin' })
/** Initiatives the person opened (true) or closed (false); the rest follow OPEN_BUDGET. */
export const initiativeOpen = atom<Record<string, boolean>>('initiativeOpen', {}, { persist: 'plugin' })
/** The same for the Review requests tab, where a ticket can group other people's PRs. */
export const reviewInitiativeOpen = atom<Record<string, boolean>>('reviewInitiativeOpen', {}, { persist: 'plugin' })

// This run only.
export const draftFrom = atom('draftFrom', '')
export const draftTo = atom('draftTo', '')
/** The stack card where a custom model id is being typed, for which agent, and the draft. */
export const customFor = atom<{ agent: AgentKind; stackId: string } | null>('customFor', null)
export const customDraft = atom('customDraft', '')
/** Per tab: a fetch is running, and the last fetch's failure. */
export const loading = atom<Record<PrKind, boolean>>({ mine: false, review: false })
export const error = atom<Record<PrKind, ListError | null>>({ mine: null, review: null })
/** Instructions typed for the agent or bot, per stack id (this run only). */
export const instructions = atom<Record<string, string>>({})
/** Last launch result or failure, per stack id. */
export const launches = atom<Record<string, { tone: Tone; text: string }>>({})

/** Fetch on open when nothing matching is cached or the cache is older than this. */
export const STALE_MS = 15 * 60 * 1000

/** Keys the person changed in this run: a stored value that loads late must not undo them. */
export const touched = new Set<string>()

/** Sets the atom and stores the value under `key`. */
export function remember<T>(target: Atom<T>, key: string, value: T): void {
  touched.add(key)
  set(target, value)
  void storage.set(key, value as never).catch(() => {})
}

export const sameFilters = (a: Filters | undefined, b: Filters): boolean =>
  Boolean(a) &&
  a!.account === b.account &&
  a!.range === b.range &&
  a!.state === b.state &&
  (b.range !== 'custom' || (a!.from === b.from && a!.to === b.to))

/** The tab's snapshot to draw: only one fetched with the current filters (and in the current shape). */
export function currentSnapshot(kind: PrKind): Snapshot | null {
  const value = read(snapshots)[kind]
  return value && value.filters && Array.isArray(value.initiatives) && sameFilters(value.filters, scopedFilters(kind, read(filters)))
    ? value
    : null
}
