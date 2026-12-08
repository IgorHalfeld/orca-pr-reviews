// A stack as a collapsible chain (top of the stack first, trunk last), or a single PR as one row.
import { Box, Heading, IconButton, read, RelativeTime, Row, Stack, Text, update } from 'orca'
import { prRange } from '../../domain/stacks'
import type { PrStack } from '../../protocol'
import { reviewLine, STATUS, statusSummary, toneProps } from '../format'
import { collapsed } from '../state'
import { ChainRow, LaunchNotice, OnTopOf, PrMeta, PrTitle, TrunkRow } from './PrParts'
import { CustomModelField, StackActions } from './StackActions'

export function StackCard({ stack }: { stack: PrStack }) {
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
                {stack.repo} · {prRange(stack)} · opened <RelativeTime at={stack.latestAt} /> · {reviewLine(stack.prs)}
              </Text>
              <OnTopOf stack={stack} />
            </Row>
            {isCollapsed ? <Text size="xs" muted>{statusSummary(stack.prs)}</Text> : null}
          </Stack>
        </Row>
        <StackActions stack={stack} />
      </Row>
      <CustomModelField stackId={stack.id} />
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

/** A PR that is not part of a stack: one row, with the same actions as a stack card. */
export function SinglePr({ stack }: { stack: PrStack }) {
  const pr = stack.prs[0]
  const s = STATUS[pr.status.kind]
  return (
    <Box border radius="md" paddingX="md" paddingY="sm" gap="xs" background="card">
      <Box direction="row" gap="md" align="center" wrap>
        <Text {...toneProps(s.tone)} weight="semibold">
          {s.dot}
        </Text>
        <Box grow gap="xs" minWidth={220}>
          <PrTitle pr={pr} />
          <Row gap="none" align="center" wrap>
            <Text muted size="xs">{`${pr.repo} · ${pr.base} ← ${pr.head}`}</Text>
            <OnTopOf stack={stack} />
          </Row>
        </Box>
        <PrMeta pr={pr} />
      </Box>
      <StackActions stack={stack} />
      <CustomModelField stackId={stack.id} />
      <LaunchNotice stack={stack} />
    </Box>
  )
}
