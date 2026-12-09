// A stack as a collapsible chain (top of the stack first, trunk last), or a single PR as one row.
// On the Review requests tab they name the author.
import { Box, Heading, IconButton, read, RelativeTime, Row, Stack, Text, update } from 'orca'
import { prRange } from '../../domain/stacks'
import type { PrKind, PrStack } from '../../protocol'
import { authorOf, authorsOf, reviewLine, STATUS, statusSummary, toneProps } from '../format'
import { collapsed } from '../state'
import { ChainRow, LaunchNotice, OnTopOf, PrBody, TrunkRow } from './PrParts'
import { CustomModelField, StackActions } from './StackActions'

export function StackCard({ kind, stack }: { kind: PrKind; stack: PrStack }) {
  const byLine = kind === 'review' ? `by ${authorsOf(stack.prs)} · ` : ''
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
            <Row gap="none" align="center" wrap>
              <Text muted size="sm">
                {byLine}{stack.repo} · {prRange(stack)} · opened <RelativeTime at={stack.latestAt} /> · {reviewLine(stack.prs)}
              </Text>
              <OnTopOf stack={stack} />
            </Row>
            {isCollapsed ? <Text size="xs" muted>{statusSummary(stack.prs)}</Text> : null}
          </Stack>
        </Row>
        <StackActions kind={kind} stack={stack} />
      </Row>
      <CustomModelField stackId={stack.id} />
      <LaunchNotice stack={stack} />
      {isCollapsed ? null : (
        <Stack gap="none">
          {topFirst.map((pr, i) => (
            <ChainRow key={String(pr.number)} pr={pr} position={count - i} count={count} first={i === 0} showAuthor={kind === 'review'} />
          ))}
          <TrunkRow stack={stack} />
        </Stack>
      )}
    </Box>
  )
}

/** A PR that is not part of a stack: one row, with the same actions as a stack card. */
export function SinglePr({ kind, stack }: { kind: PrKind; stack: PrStack }) {
  const pr = stack.prs[0]
  const s = STATUS[pr.status.kind]
  return (
    <Box border radius="md" paddingX="md" paddingY="sm" gap="xs" background="card">
      <Box direction="row" gap="sm" align="start">
        <Box width={20} shrink={false} align="center">
          <Text {...toneProps(s.tone)} weight="semibold">
            {s.dot}
          </Text>
        </Box>
        <PrBody
          pr={pr}
          detail={
            <Row gap="none" align="center" wrap>
              <Text muted size="xs">{`${kind === 'review' ? `by ${authorOf(pr)} · ` : ''}${pr.repo} · ${pr.base} ← ${pr.head}`}</Text>
              <OnTopOf stack={stack} />
            </Row>
          }
        />
      </Box>
      <StackActions kind={kind} stack={stack} />
      <CustomModelField stackId={stack.id} />
      <LaunchNotice stack={stack} />
    </Box>
  )
}
