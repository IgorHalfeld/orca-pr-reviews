// "My PRs": your PRs grouped into initiatives (one per Linear key) and stacks drawn as chains, top
// of the stack first and the trunk at the bottom. The last snapshot, the filters and the launch
// choices live in the plugin's storage, so the panel draws at once; Refresh refetches.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  EmptyState,
  Heading,
  IconButton,
  Input,
  Link,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  shell,
  storage,
  Spinner,
  Stack,
  Text,
  update,
  type PanelContext,
  type Tone
} from 'orca'
import {
  DEFAULT_FILTERS,
  type Accounts,
  type AgentKind,
  type Bot,
  type Filters,
  type Initiative,
  type ListError,
  type Pr,
  type PrStack,
  type ReviewTarget,
  type Snapshot,
  type StackAction,
  type StatusKind
} from './protocol'

// What src/worker.ts keeps in the plugin's storage (same keys), loaded in setup. These are plain
// atoms written through `storage` by hand: a `persist: 'storage'` atom keeps only the first set
// a panel makes to it in this Orca (1.4.292), so the filters would stop changing.
const snapshot = atom<Snapshot | null>('snapshot', null)
const accounts = atom<Accounts | null>('accounts', null)
const bots = atom<Bot[]>('bots', [])
// The panel's own choices, remembered in storage.
const filters = atom<Filters>('filters', DEFAULT_FILTERS)
const addressAgent = atom<AgentKind>('addressAgent', 'claude')
const reviewTarget = atom<ReviewTarget>('reviewTarget', 'agent')

/** Keys the person changed in this run: the stored value loading late must not undo them. */
const touched = new Set<string>()

/** Sets the atom and stores the value under the same key. */
function remember<T>(target: typeof filters | typeof addressAgent | typeof reviewTarget, key: string, value: T): void {
  touched.add(key)
  set(target as never, value as never)
  void storage.set(key, value as never).catch(() => {})
}
/** Stack ids the person collapsed. */
const collapsed = atom<Record<string, boolean>>('collapsed', {}, { persist: 'plugin' })
/** Initiatives the person opened (true) or closed (false); the rest follow OPEN_BUDGET. */
const initiativeOpen = atom<Record<string, boolean>>('initiativeOpen', {}, { persist: 'plugin' })

/**
 * Initiatives open by default, newest first, until this many PRs are drawn: Orca refuses a render
 * past 5000 nodes, and "All states" over three months can be hundreds of PRs.
 */
const OPEN_BUDGET = 40
/** Custom range drafts, applied with Apply. */
const draftFrom = atom('draftFrom', '')
const draftTo = atom('draftTo', '')

const loading = atom(false)
const error = atom<ListError | null>(null)
/** Last launch result or failure, per stack id. */
const launches = atom<Record<string, { tone: Tone; text: string }>>({})

/** Fetch on open when nothing matching is cached or the cache is older than this. */
const STALE_MS = 15 * 60 * 1000

const sameFilters = (a: Filters | undefined, b: Filters) =>
  Boolean(a) && a!.account === b.account && a!.range === b.range && a!.state === b.state &&
  (b.range !== 'custom' || (a!.from === b.from && a!.to === b.to))

/** A snapshot this panel can draw for the current filters (older plugin versions stored another shape). */
function current(): Snapshot | null {
  const value = read(snapshot)
  return value && value.filters && sameFilters(value.filters, read(filters)) ? value : null
}

/** Bumped per fetch, so an older answer that lands late never replaces a newer one. */
let fetchSeq = 0

export async function refresh(): Promise<void> {
  const seq = ++fetchSeq
  set(loading, true)
  try {
    const answer = await plugin.request('prs.list', { filters: read(filters) }, { timeoutMs: 90_000 })
    if (seq !== fetchSeq) return
    if (answer.snapshot) set(snapshot, answer.snapshot)
    set(error, answer.error)
  } catch (e) {
    if (seq === fetchSeq) set(error, { code: 'gh_failed', message: (e as Error).message || 'The worker did not answer.' })
  } finally {
    if (seq === fetchSeq) set(loading, false)
  }
}

function changeFilters(patch: Partial<Filters>): void {
  const next: Filters = { ...read(filters), ...patch }
  remember(filters, 'filters', next)
  if (patch.range === 'custom') {
    set(draftFrom, next.from)
    set(draftTo, next.to)
    return // wait for Apply
  }
  void refresh()
}

async function launch(stack: PrStack, action: StackAction): Promise<void> {
  const note = (tone: Tone, text: string) => set(launches, { ...read(launches), [stack.id]: { tone, text } })
  const target = read(reviewTarget)
  note('neutral', action === 'address' ? 'Starting an agent on the comments…' : target === 'agent' ? 'Starting a review agent…' : `Sending to ${target.slice(4)}…`)
  try {
    const { message } = await plugin.request('prs.launch', {
      stackId: stack.id,
      action,
      agent: read(addressAgent),
      target
    })
    note('success', message)
  } catch (e) {
    note('danger', (e as Error).message || 'Could not start it.')
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

export function setup(ctx: PanelContext): void {
  touched.clear()
  void (async () => {
    const [cachedSnap, cachedAccounts, cachedBots, savedFilters, savedAgent, savedTarget] = await Promise.all(
      ['snapshot', 'accounts', 'bots', 'filters', 'addressAgent', 'reviewTarget'].map((k) => storage.get(k).catch(() => null))
    )
    if (ctx.signal.aborted) return
    if (isObject(savedFilters) && !touched.has('filters')) set(filters, { ...DEFAULT_FILTERS, ...(savedFilters as Partial<Filters>) })
    if ((savedAgent === 'claude' || savedAgent === 'codex') && !touched.has('addressAgent')) set(addressAgent, savedAgent)
    if (!touched.has('reviewTarget') && typeof savedTarget === 'string' && (savedTarget === 'agent' || savedTarget.startsWith('bot:'))) {
      set(reviewTarget, savedTarget as ReviewTarget)
    }
    if (isObject(cachedSnap)) set(snapshot, cachedSnap as unknown as Snapshot)
    if (isObject(cachedAccounts)) set(accounts, cachedAccounts as unknown as Accounts)
    if (Array.isArray(cachedBots)) set(bots, cachedBots as unknown as Bot[])
    set(draftFrom, read(filters).from)
    set(draftTo, read(filters).to)

    const cached = current()
    if (!cached || Date.now() - cached.fetchedAt > STALE_MS) void refresh()
    if (!isObject(cachedAccounts)) {
      void plugin.request('prs.accounts').then((a) => a.accounts && set(accounts, a.accounts)).catch(() => {})
    }
    void plugin.request('prs.bots').then((b) => set(bots, b.bots)).catch(() => {})
  })()
}

const STATUS: Record<StatusKind, { tone: Tone; dot: string }> = {
  draft: { tone: 'neutral', dot: '○' },
  open: { tone: 'neutral', dot: '●' },
  waiting: { tone: 'warning', dot: '●' },
  approved: { tone: 'success', dot: '✓' },
  changes: { tone: 'danger', dot: '✕' },
  merged: { tone: 'accent', dot: '◆' },
  closed: { tone: 'neutral', dot: '⊘' }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function shortDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`
}

function prRange(stack: PrStack): string {
  const nums = stack.prs.map((p) => p.number)
  return nums.length === 1 ? `#${nums[0]}` : `#${Math.min(...nums)}–#${Math.max(...nums)}`
}

function reviewLine(prs: Pr[]): string {
  const open = prs.filter((p) => p.state === 'open')
  const waiting = open.filter((p) => p.status.kind === 'waiting').length
  if (open.length === 0) return 'All merged or closed'
  if (waiting > 0) return `${waiting} of ${open.length} waiting for review`
  if (open.every((p) => p.status.kind === 'approved' || p.status.kind === 'draft')) return 'All approved or draft'
  if (open.some((p) => p.status.kind === 'changes')) return 'Changes requested'
  return 'No reviewers requested'
}

/** "3 waiting · 2 approved · 1 draft" for a collapsed stack. */
function statusSummary(prs: Pr[]): string {
  const order: StatusKind[] = ['changes', 'waiting', 'open', 'approved', 'draft', 'merged', 'closed']
  const names: Record<StatusKind, string> = {
    changes: 'changes requested', waiting: 'waiting', open: 'no reviewers', approved: 'approved',
    draft: 'draft', merged: 'merged', closed: 'closed'
  }
  return order
    .map((k) => [k, prs.filter((p) => p.status.kind === k).length] as const)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${names[k]}`)
    .join(' · ')
}

// ── Filters ────────────────────────────────────────────────────────────────

const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last month' },
  { value: '90d', label: 'Last 3 months' },
  { value: 'custom', label: 'Custom range' }
]
const STATE_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All states' }
]

function accountOptions(f: Filters, a: Accounts | null) {
  const options = [{ value: 'all', label: 'All accounts' }]
  if (a) {
    options.push({ value: `user:${a.login}`, label: `${a.login} (personal)` })
    for (const org of a.orgs.filter((o) => o !== a.login)) options.push({ value: `org:${org}`, label: org })
  }
  if (!options.some((o) => o.value === f.account)) options.push({ value: f.account, label: f.account.replace(/^\w+:/, '') })
  return options
}

function FilterBar() {
  const f = read(filters)
  const busy = read(loading)
  return (
    <Stack gap="xs">
      <Row gap="sm" wrap align="end">
        <Box minWidth={160}>
          <Select label="Account" value={f.account} options={accountOptions(f, read(accounts))} onChange={(account) => changeFilters({ account })} />
        </Box>
        <Box minWidth={140}>
          <Select label="Created" value={f.range} options={RANGE_OPTIONS} onChange={(range) => changeFilters({ range: range as Filters['range'] })} />
        </Box>
        <Box minWidth={110}>
          <Select label="State" value={f.state} options={STATE_OPTIONS} onChange={(state) => changeFilters({ state: state as Filters['state'] })} />
        </Box>
      </Row>
      {f.range === 'custom' ? (
        <Row gap="sm" wrap align="end">
          <Box minWidth={120}>
            <Input label="From" placeholder="YYYY-MM-DD" value={read(draftFrom)} onChange={(v) => set(draftFrom, v)} onSubmit={applyCustom} />
          </Box>
          <Box minWidth={120}>
            <Input label="To" placeholder="YYYY-MM-DD" value={read(draftTo)} onChange={(v) => set(draftTo, v)} onSubmit={applyCustom} />
          </Box>
          <Button size="sm" variant="outline" disabled={busy} onPress={applyCustom}>
            Apply
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}

function applyCustom(): void {
  remember(filters, 'filters', { ...read(filters), range: 'custom', from: read(draftFrom).trim(), to: read(draftTo).trim() })
  void refresh()
}

// ── PR rows and stack chains ───────────────────────────────────────────────

function Comments({ pr }: { pr: Pr }) {
  const { unanswered, answered } = pr.threads
  if (unanswered === 0 && answered === 0) return null
  return (
    <Row gap="xs">
      {unanswered > 0 ? <Badge tone="warning">{`💬 ${unanswered} to answer`}</Badge> : null}
      {answered > 0 ? <Badge tone="accent">{`💬 ${answered} answered`}</Badge> : null}
    </Row>
  )
}

function PrMeta({ pr }: { pr: Pr }) {
  return (
    <Row gap="md" align="center" wrap>
      <Comments pr={pr} />
      <Text size="sm">{`Opened ${shortDate(pr.createdAt)}`}</Text>
      <Text size="sm" muted>{`+${pr.additions} −${pr.deletions}`}</Text>
      <Badge tone={STATUS[pr.status.kind].tone}>{pr.status.label}</Badge>
    </Row>
  )
}

function PrTitle({ pr }: { pr: Pr }) {
  return (
    <Text size="sm" weight="medium">
      <Link onPress={() => shell.openExternal(pr.url)}>{`#${pr.number} · ${pr.title}`}</Link>
    </Text>
  )
}

/** The rail beside a chain row: a line in from above, the status dot, a line on down. */
function Rail({ tone, dot, top, bottom }: { tone: Tone; dot: string; top: boolean; bottom: boolean }) {
  return (
    <Box width={20} shrink={false} align="center">
      <Box width={2} height={10} background={top ? 'muted' : 'none'} />
      <Text tone={tone === 'neutral' ? undefined : tone} muted={tone === 'neutral'} weight="semibold">
        {dot}
      </Text>
      <Box width={2} grow minHeight={10} background={bottom ? 'muted' : 'none'} />
    </Box>
  )
}

function ChainRow({ pr, position, count, first }: { pr: Pr; position: number; count: number; first: boolean }) {
  const s = STATUS[pr.status.kind]
  return (
    <Box direction="row" gap="sm" align="stretch">
      <Rail tone={s.tone} dot={s.dot} top={!first} bottom />
      <Box grow direction="row" gap="md" align="center" paddingY="xs" wrap>
        <Box width={30} shrink={false}>
          <Text muted size="sm">{`${position}/${count}`}</Text>
        </Box>
        <Box grow gap="xs" minWidth={220}>
          <PrTitle pr={pr} />
          <Text muted size="xs">{`${pr.base} ← ${pr.head}`}</Text>
        </Box>
        <PrMeta pr={pr} />
      </Box>
    </Box>
  )
}

function TrunkRow({ stack }: { stack: PrStack }) {
  const parent = stack.onTopOf
  return (
    <Box direction="row" gap="sm" align="stretch">
      <Rail tone="neutral" dot={parent ? '↳' : '⎇'} top bottom={false} />
      <Box grow direction="row" gap="xs" align="center" paddingY="xs" wrap>
        <Text muted size="sm">
          {parent ? 'On top of ' : 'Trunk '}
          {parent ? <Link onPress={() => shell.openExternal(parent.url)}>{`#${parent.number}`}</Link> : null}
          {parent ? ` (${stack.trunk})` : stack.trunk}
        </Text>
      </Box>
    </Box>
  )
}

function LaunchNotice({ stack }: { stack: PrStack }) {
  const notice = read(launches)[stack.id]
  if (!notice) return null
  return (
    <Text size="xs" tone={notice.tone === 'neutral' ? undefined : notice.tone} muted={notice.tone === 'neutral'}>
      {notice.text}
    </Text>
  )
}

const AGENT_OPTIONS = [
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' }
]

function reviewOptions() {
  const options = [{ value: 'agent', label: 'Agent in workspace' }]
  for (const bot of read(bots)) {
    options.push({ value: `bot:${bot.name}`, label: `Bot: ${bot.name}${bot.paused ? ' (paused)' : ''}` })
  }
  const target = read(reviewTarget)
  if (!options.some((o) => o.value === target)) options.push({ value: target, label: `Bot: ${target.slice(4)}` })
  return options
}

const hasComments = (prs: Pr[]) => prs.some((p) => p.threads.total > 0 || p.status.kind === 'changes')

function StackActions({ stack }: { stack: PrStack }) {
  return (
    <Row gap="sm" wrap align="center">
      {hasComments(stack.prs) ? (
        <Row gap="xs" align="center">
          <Box width={96}>
            <Select label="Agent" labelHidden value={read(addressAgent)} options={AGENT_OPTIONS} onChange={(v) => remember(addressAgent, 'addressAgent', v)} />
          </Box>
          <Button variant="outline" size="sm" icon="agent" onPress={() => launch(stack, 'address')}>
            Address review comments
          </Button>
        </Row>
      ) : null}
      <Row gap="xs" align="center">
        <Box width={170}>
          <Select label="Review with" labelHidden value={read(reviewTarget)} options={reviewOptions()} onChange={(v) => remember(reviewTarget, 'reviewTarget', v)} />
        </Box>
        <Button variant="outline" size="sm" icon="play" onPress={() => launch(stack, 'review')}>
          Start Review
        </Button>
      </Row>
    </Row>
  )
}

function StackCard({ stack }: { stack: PrStack }) {
  const isCollapsed = Boolean(read(collapsed)[stack.id])
  const count = stack.prs.length
  const topFirst = [...stack.prs].reverse()
  return (
    <Box border radius="md" padding="md" gap="sm" background="card">
      <Row justify="between" align="start" wrap gap="sm">
        <Row gap="xs" align="start">
          <IconButton
            icon={isCollapsed ? 'expand' : 'collapse'}
            label={isCollapsed ? `Expand ${stack.name}` : `Collapse ${stack.name}`}
            variant="ghost"
            size="sm"
            onPress={() => update(collapsed, (c) => ({ ...c, [stack.id]: !c[stack.id] }))}
          />
          <Stack gap="xs">
            <Row gap="xs" align="center" wrap>
              <Heading level={3}>{stack.name}</Heading>
              <Text muted size="sm">{`· stack of ${count}`}</Text>
            </Row>
            <Text muted size="sm">
              {stack.repo} · {prRange(stack)} · opened <RelativeTime at={stack.latestAt} /> · {reviewLine(stack.prs)}
              {stack.onTopOf ? ' · on top of ' : ''}
              {stack.onTopOf ? <Link onPress={() => shell.openExternal(stack.onTopOf!.url)}>{`#${stack.onTopOf.number}`}</Link> : null}
            </Text>
            {isCollapsed ? <Text size="xs" muted>{statusSummary(stack.prs)}</Text> : null}
          </Stack>
        </Row>
        <StackActions stack={stack} />
      </Row>
      <LaunchNotice stack={stack} />
      {isCollapsed ? null : (
        <Stack gap="none">
          {topFirst.map((pr, i) => (
            <ChainRow key={String(pr.number)} pr={pr} position={count - i} count={count} first={i === 0} />
          ))}
          <TrunkRow stack={stack} />
        </Stack>
      )}
    </Box>
  )
}

/** A PR that is not part of a stack: one row, with small buttons for the same actions. */
function SinglePr({ stack }: { stack: PrStack }) {
  const pr = stack.prs[0]
  const s = STATUS[pr.status.kind]
  return (
    <Box border radius="md" paddingX="md" paddingY="sm" gap="xs" background="card">
      <Box direction="row" gap="md" align="center" wrap>
        <Text tone={s.tone === 'neutral' ? undefined : s.tone} muted={s.tone === 'neutral'} weight="semibold">
          {s.dot}
        </Text>
        <Box grow gap="xs" minWidth={220}>
          <PrTitle pr={pr} />
          <Text muted size="xs">
            {`${pr.repo} · ${pr.base} ← ${pr.head}`}
            {stack.onTopOf ? ' · on top of ' : ''}
            {stack.onTopOf ? <Link onPress={() => shell.openExternal(stack.onTopOf!.url)}>{`#${stack.onTopOf.number}`}</Link> : null}
          </Text>
        </Box>
        <PrMeta pr={pr} />
        <Row gap="none">
          {hasComments(stack.prs) ? (
            <IconButton icon="agent" label="Address review comments" tooltip={`Address review comments with ${read(addressAgent) === 'codex' ? 'Codex' : 'Claude'}`} variant="ghost" size="sm" onPress={() => launch(stack, 'address')} />
          ) : null}
          <IconButton icon="play" label="Start Review" tooltip={read(reviewTarget) === 'agent' ? 'Start Review with an agent' : `Send to ${read(reviewTarget).slice(4)} for review`} variant="ghost" size="sm" onPress={() => launch(stack, 'review')} />
        </Row>
      </Box>
      <LaunchNotice stack={stack} />
    </Box>
  )
}

function InitiativeSection({ initiative, open }: { initiative: Initiative; open: boolean }) {
  const prs = initiative.stacks.flatMap((s) => s.prs)
  const repos = [...new Set(initiative.stacks.map((s) => s.repo))].sort()
  const stacks = initiative.stacks.filter((s) => s.prs.length > 1).length
  const singles = initiative.stacks.length - stacks
  const groups = [stacks ? plural(stacks, 'stack') : '', singles ? plural(singles, 'single PR') : ''].filter(Boolean).join(' + ')
  return (
    <Stack gap="sm">
      <Row gap="xs" align="start">
        <IconButton
          icon={open ? 'collapse' : 'expand'}
          label={open ? `Collapse ${initiative.name}` : `Expand ${initiative.name}`}
          variant="ghost"
          size="sm"
          onPress={() => update(initiativeOpen, (o) => ({ ...o, [initiative.id]: !open }))}
        />
        <Stack gap="xs">
          <Row gap="sm" align="center" wrap>
            <Heading level={2}>{initiative.name}</Heading>
            {initiative.title ? <Text size="sm">{initiative.title}</Text> : null}
            {initiative.keys.length > 1 ? <Text muted size="xs">{`also ${initiative.keys.slice(1).join(' · ')}`}</Text> : null}
          </Row>
          <Text muted size="sm">
            {groups} · {plural(prs.length, 'PR')} · {repos.join(', ')} · newest opened <RelativeTime at={initiative.latestAt} /> · {reviewLine(prs)}
          </Text>
        </Stack>
      </Row>
      {open
        ? initiative.stacks.map((stack) =>
            stack.prs.length > 1 ? <StackCard key={stack.id} stack={stack} /> : <SinglePr key={stack.id} stack={stack} />
          )
        : null}
    </Stack>
  )
}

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

function Initiatives({ initiatives }: { initiatives: Initiative[] }) {
  const open = openInitiatives(initiatives, read(initiativeOpen))
  return (
    <Stack gap="lg">
      {initiatives.map((initiative) => (
        <InitiativeSection key={initiative.id} initiative={initiative} open={open.has(initiative.id)} />
      ))}
    </Stack>
  )
}

export default function Panel() {
  const data = current()
  const busy = read(loading)
  const failure = read(error)
  return (
    <Stack gap="lg">
      <Row justify="between" align="start" wrap gap="sm">
        <Stack gap="xs">
          <Heading level={1}>My PRs</Heading>
          <Text muted size="sm">Your PRs and their review state · grouped by Linear ticket, newest first</Text>
          {data ? (
            <Text muted size="xs">
              {plural(data.total, 'PR')} · Updated <RelativeTime at={data.fetchedAt} />
            </Text>
          ) : null}
        </Stack>
        <Button variant="outline" size="sm" icon="refresh" disabled={busy} onPress={refresh}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </Button>
      </Row>
      <FilterBar />
      {failure ? (
        <Callout
          tone="danger"
          title={failure.code === 'gh_missing' || failure.code === 'gh_signed_out' ? 'GitHub CLI needed' : failure.code === 'bad_filters' ? 'Check the filters' : 'Could not load your PRs'}
          icon="error"
        >
          <Text size="sm">{failure.message}</Text>
        </Callout>
      ) : null}
      {!data && busy ? <Spinner label="Loading your PRs from GitHub…" /> : null}
      {data && data.total === 0 ? (
        <EmptyState title="No PRs" description="Nothing authored by you matches these filters." icon="check" />
      ) : null}
      {data ? <Initiatives initiatives={data.initiatives} /> : null}
    </Stack>
  )
}
