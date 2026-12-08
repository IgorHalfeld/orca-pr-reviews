// "My PRs": your open PRs grouped into initiatives and stacks. The last snapshot lives in the
// plugin's storage (written by src/worker.ts), so the panel draws it at once; Refresh refetches.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  EmptyState,
  Heading,
  Link,
  plugin,
  read,
  RelativeTime,
  Row,
  Separator,
  set,
  shell,
  Spinner,
  Stack,
  Text,
  type PanelContext,
  type Tone
} from 'orca'
import type { Initiative, ListError, Pr, PrStack, Snapshot, StackAction, StatusKind } from './protocol'

/** The worker writes this key; `persist: 'storage'` reads it before the first render. */
const snapshot = atom<Snapshot | null>('snapshot', null, { persist: 'storage' })
const loading = atom(false)
const error = atom<ListError | null>(null)
/** Last launch result or failure, per stack id. */
const launches = atom<Record<string, { tone: Tone; text: string }>>({})

/** Fetch on open when nothing is cached or the cache is older than this. */
const STALE_MS = 15 * 60 * 1000

export async function refresh(): Promise<void> {
  set(loading, true)
  try {
    const answer = await plugin.request('prs.list', undefined, { timeoutMs: 90_000 })
    if (answer.snapshot) set(snapshot, answer.snapshot)
    set(error, answer.error)
  } catch (e) {
    set(error, { code: 'gh_failed', message: (e as Error).message || 'The worker did not answer.' })
  } finally {
    set(loading, false)
  }
}

async function launch(stack: PrStack, action: StackAction): Promise<void> {
  const note = (tone: Tone, text: string) => set(launches, { ...read(launches), [stack.id]: { tone, text } })
  note('neutral', action === 'review' ? 'Starting a review agent…' : 'Starting an agent on the comments…')
  try {
    const { workspace } = await plugin.request('prs.launch', { stackId: stack.id, action })
    note('success', `Agent started in ${workspace}.`)
  } catch (e) {
    note('danger', (e as Error).message || 'Could not start the agent.')
  }
}

export function setup(_ctx: PanelContext): void {
  const cached = read(snapshot)
  if (!cached || Date.now() - cached.fetchedAt > STALE_MS) void refresh()
}

const STATUS_TONE: Record<StatusKind, Tone> = {
  draft: 'neutral',
  approved: 'success',
  waiting: 'warning',
  changes: 'danger',
  open: 'neutral'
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

function reviewLine(stack: PrStack): string {
  if (stack.waiting > 0) return `${stack.waiting} of ${stack.prs.length} waiting for review`
  if (stack.prs.every((p) => p.status.kind === 'approved' || p.status.kind === 'draft')) {
    return 'All approved or draft'
  }
  if (stack.prs.some((p) => p.status.kind === 'changes')) return 'Changes requested'
  return 'No reviewers requested'
}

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

function PrRow({ pr, index, count }: { pr: Pr; index: number; count: number }) {
  return (
    <Box direction="row" gap="md" align="center" paddingY="sm" wrap>
      <Box width={32} shrink={false}>
        <Text muted size="sm">{`${index + 1}/${count}`}</Text>
      </Box>
      <Box grow gap="xs" minWidth={220}>
        <Text size="sm" weight="medium">
          <Link onPress={() => shell.openExternal(pr.url)}>{`#${pr.number} · ${pr.title}`}</Link>
        </Text>
        <Text muted size="xs">{`${pr.base} ← ${pr.head}`}</Text>
      </Box>
      <Row gap="md" align="center" wrap>
        <Comments pr={pr} />
        <Text size="sm">{`Opened ${shortDate(pr.createdAt)}`}</Text>
        <Text size="sm" muted>{`+${pr.additions} −${pr.deletions}`}</Text>
        <Badge tone={STATUS_TONE[pr.status.kind]}>{pr.status.label}</Badge>
      </Row>
    </Box>
  )
}

function StackCard({ stack }: { stack: PrStack }) {
  const notice = read(launches)[stack.id]
  const hasComments = stack.prs.some((p) => p.threads.total > 0 || p.status.kind === 'changes')
  return (
    <Box border radius="md" padding="md" gap="sm" background="card">
      <Row justify="between" align="start" wrap gap="sm">
        <Stack gap="xs">
          <Row gap="xs" align="center" wrap>
            <Heading level={3}>{stack.name}</Heading>
            <Text muted size="sm">{`· ${plural(stack.prs.length, 'PR')}`}</Text>
          </Row>
          <Text muted size="sm">
            {stack.repo} · {prRange(stack)} · opened <RelativeTime at={stack.createdAt} /> · {reviewLine(stack)}
            {stack.onTopOf !== null ? ` · On top of #${stack.onTopOf}` : ''}
          </Text>
        </Stack>
        <Row gap="xs">
          {hasComments ? (
            <Button variant="outline" size="sm" icon="agent" onPress={() => launch(stack, 'address')}>
              Address review comments
            </Button>
          ) : null}
          <Button variant="outline" size="sm" icon="play" onPress={() => launch(stack, 'review')}>
            Start Review
          </Button>
        </Row>
      </Row>
      {notice ? (
        <Text size="xs" tone={notice.tone === 'neutral' ? undefined : notice.tone} muted={notice.tone === 'neutral'}>
          {notice.text}
        </Text>
      ) : null}
      <Stack gap="none">
        {stack.prs.map((pr, i) => (
          <Stack key={String(pr.number)} gap="none">
            <Separator />
            <PrRow pr={pr} index={i} count={stack.prs.length} />
          </Stack>
        ))}
      </Stack>
    </Box>
  )
}

function InitiativeSection({ initiative }: { initiative: Initiative }) {
  const prs = initiative.stacks.flatMap((s) => s.prs)
  const repos = [...new Set(initiative.stacks.map((s) => s.repo))].sort()
  const waiting = prs.filter((p) => p.status.kind === 'waiting').length
  return (
    <Stack gap="sm">
      <Stack gap="xs">
        <Row gap="sm" align="center" wrap>
          <Heading level={2}>{initiative.name}</Heading>
          {initiative.keys.length ? <Text muted size="sm">{initiative.keys.join(' · ')}</Text> : null}
        </Row>
        <Text muted size="sm">
          {plural(initiative.stacks.length, 'stack')} · {plural(prs.length, 'PR')} · {repos.join(', ')} · oldest opened{' '}
          <RelativeTime at={initiative.createdAt} /> · {`${waiting} of ${prs.length} waiting for review`}
        </Text>
      </Stack>
      {initiative.stacks.map((stack) => (
        <StackCard key={stack.id} stack={stack} />
      ))}
    </Stack>
  )
}

export default function Panel() {
  const data = read(snapshot)
  const busy = read(loading)
  const failure = read(error)
  return (
    <Stack gap="lg">
      <Row justify="between" align="start" wrap gap="sm">
        <Stack gap="xs">
          <Heading level={1}>My PRs</Heading>
          <Text muted size="sm">Your open PRs and their review state · grouped by initiative, oldest first</Text>
          {data ? (
            <Text muted size="xs">
              {plural(data.total, 'open PR')} · Updated <RelativeTime at={data.fetchedAt} />
            </Text>
          ) : null}
        </Stack>
        <Button variant="outline" size="sm" icon="refresh" disabled={busy} onPress={refresh}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </Button>
      </Row>
      {failure ? (
        <Callout tone="danger" title={failure.code === 'gh_failed' ? 'Could not load your PRs' : 'GitHub CLI needed'} icon="error">
          <Text size="sm">{failure.message}</Text>
        </Callout>
      ) : null}
      {!data && busy ? <Spinner label="Loading your PRs from GitHub…" /> : null}
      {data && data.total === 0 ? (
        <EmptyState title="No open PRs" description="Nothing authored by you is open right now." icon="check" />
      ) : null}
      {data?.initiatives.map((initiative) => (
        <InitiativeSection key={initiative.id} initiative={initiative} />
      ))}
    </Stack>
  )
}
