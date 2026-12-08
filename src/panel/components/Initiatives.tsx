// Initiatives (one per Linear key), each collapsible, listing its stacks and single PRs.
import { Heading, IconButton, read, RelativeTime, Row, Stack, Text, update } from 'orca'
import type { Initiative, PrKind } from '../../protocol'
import { plural, reviewLine } from '../format'
import { openInitiatives } from '../options'
import { initiativeOpen, reviewInitiativeOpen } from '../state'
import { SinglePr, StackCard } from './Stacks'

function InitiativeSection({ kind, initiative, open }: { kind: PrKind; initiative: Initiative; open: boolean }) {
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
          onPress={() => update(openAtom(kind), (o) => ({ ...o, [initiative.id]: !open }))}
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
            stack.prs.length > 1 ? <StackCard key={stack.id} kind={kind} stack={stack} /> : <SinglePr key={stack.id} kind={kind} stack={stack} />
          )
        : null}
    </Stack>
  )
}

/** Each tab remembers its own open and closed tickets. */
const openAtom = (kind: PrKind) => (kind === 'review' ? reviewInitiativeOpen : initiativeOpen)

export function Initiatives({ kind, initiatives }: { kind: PrKind; initiatives: Initiative[] }) {
  const open = openInitiatives(initiatives, read(openAtom(kind)))
  return (
    <Stack gap="lg">
      {initiatives.map((initiative) => (
        <InitiativeSection key={initiative.id} kind={kind} initiative={initiative} open={open.has(initiative.id)} />
      ))}
    </Stack>
  )
}
