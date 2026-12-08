// Choices the panel's selects offer, and which initiatives open by default. Pure.
import type { Accounts, AgentKind, Bot, Filters, Initiative, ReviewTarget } from '../protocol'

type Option = { value: string; label: string }

export const RANGE_OPTIONS: Option[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last month' },
  { value: '90d', label: 'Last 3 months' },
  { value: 'custom', label: 'Custom range' }
]

export const STATE_OPTIONS: Option[] = [
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All states' }
]

export const AGENT_OPTIONS: Option[] = [
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' }
]

export const AGENT_NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex' }

export function accountOptions(filters: Filters, accounts: Accounts | null): Option[] {
  const options = [{ value: 'all', label: 'All accounts' }]
  if (accounts) {
    options.push({ value: `user:${accounts.login}`, label: `${accounts.login} (personal)` })
    for (const org of accounts.orgs.filter((o) => o !== accounts.login)) options.push({ value: `org:${org}`, label: org })
  }
  if (!options.some((o) => o.value === filters.account)) {
    options.push({ value: filters.account, label: filters.account.replace(/^\w+:/, '') })
  }
  return options
}

export function reviewOptions(bots: Bot[], target: ReviewTarget): Option[] {
  const options = [{ value: 'agent', label: 'Agent in workspace' }]
  for (const bot of bots) options.push({ value: `bot:${bot.name}`, label: `Bot: ${bot.name}${bot.paused ? ' (paused)' : ''}` })
  if (!options.some((o) => o.value === target)) options.push({ value: target, label: `Bot: ${target.slice(4)}` })
  return options
}

export const MODEL_PRESETS: Record<AgentKind, Option[]> = {
  claude: [
    { value: 'claude-opus-5-5', label: 'Opus 5.5' },
    { value: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
    { value: 'claude-haiku-5-5', label: 'Haiku 5.5' },
    { value: 'claude-fable-5-2', label: 'Fable 5.2' }
  ],
  codex: []
}
export const DEFAULT_MODEL_VALUE = 'default'
export const CUSTOM_MODEL_VALUE = 'custom'

export function modelOptions(agent: AgentKind, current: string): Option[] {
  const options = [{ value: DEFAULT_MODEL_VALUE, label: 'Default model' }, ...MODEL_PRESETS[agent]]
  if (current && !options.some((o) => o.value === current)) options.push({ value: current, label: current })
  options.push({ value: CUSTOM_MODEL_VALUE, label: 'Custom model id…' })
  return options
}

/** " (Opus 5.5)" for a chosen model, "" for the agent's default. */
export const modelSuffix = (agent: AgentKind, model: string) =>
  model ? ` (${MODEL_PRESETS[agent].find((p) => p.value === model)?.label ?? model})` : ''

/**
 * Initiatives open by default, newest first, until this many PRs are drawn: Orca refuses a render
 * past 5000 nodes, and "All states" over three months can be hundreds of PRs.
 */
export const OPEN_BUDGET = 40

/** Which initiatives draw their PRs: the person's choice, else newest first within OPEN_BUDGET. */
export function openInitiatives(initiatives: Initiative[], chosen: Record<string, boolean>): Set<string> {
  const open = new Set<string>()
  let drawn = 0
  for (const initiative of initiatives) {
    const count = initiative.stacks.reduce((n, s) => n + s.prs.length, 0)
    const byDefault = drawn === 0 || drawn + count <= OPEN_BUDGET
    if (chosen[initiative.id] ?? byDefault) {
      open.add(initiative.id)
      drawn += count
    }
  }
  return open
}
