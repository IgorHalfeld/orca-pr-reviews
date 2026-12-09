// The pieces of a PR row: title link, meta, the chain rail, and the trunk at the bottom of a stack.
import { Badge, Box, Link, type OrcaNode, read, Row, shell, Text, type Tone } from 'orca'
import type { Pr, PrStack } from '../../protocol'
import { authorOf, shortDate, STATUS, toneProps } from '../format'
import { launches } from '../state'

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

/** Comments, opened date, line counts and the status pill. */
export function PrMeta({ pr }: { pr: Pr }) {
  return (
    <Row gap="md" align="center" wrap>
      <Comments pr={pr} />
      <Text size="sm">{`Opened ${shortDate(pr.createdAt)}`}</Text>
      <Text size="sm" muted>{`+${pr.additions} −${pr.deletions}`}</Text>
      <Badge tone={STATUS[pr.status.kind].tone}>{pr.status.label}</Badge>
    </Row>
  )
}

/**
 * "#171 · title", the number opening the PR on GitHub. Only the number is the link: Orca draws a
 * pressable Link as a <button>, and a button centres its text, so a whole title in a link that
 * wraps onto two lines is drawn centred. The number has no spaces, so it never wraps.
 */
export function PrTitle({ pr }: { pr: Pr }) {
  return (
    <Text size="sm" weight="medium">
      <Link onPress={() => shell.openExternal(pr.url)}>{`#${pr.number}`}</Link>
      {` · ${pr.title}`}
    </Text>
  )
}

/** " · on top of #N" linking to the PR a stack branches off. */
export function OnTopOf({ stack }: { stack: PrStack }) {
  const parent = stack.onTopOf
  if (!parent) return null
  return (
    <Text muted size="xs">
      {' · on top of '}
      <Link onPress={() => shell.openExternal(parent.url)}>{`#${parent.number}`}</Link>
    </Text>
  )
}

/**
 * The rail beside a chain row: a line in from above, the status dot, a line on down. The lines are
 * 2px boxes drawn by their border, since a muted background does not show on a card. The top line
 * is as tall as the row's top padding, so the dot sits level with the first line of the title.
 */
function Rail({ tone, dot, top, bottom }: { tone: Tone; dot: string; top: boolean; bottom: boolean }) {
  return (
    <Box width={20} shrink={false} align="center">
      <Box width={2} height={4} border={top} />
      <Text {...toneProps(tone)} weight="semibold">
        {dot}
      </Text>
      <Box width={2} grow minHeight={10} border={bottom} />
    </Box>
  )
}

/**
 * Title, branches and meta stacked in one column. Nothing wraps around anything else, so a long
 * title or branch only makes its own line taller and every row keeps the same left edge.
 */
export function PrBody({ pr, detail }: { pr: Pr; detail: OrcaNode }) {
  return (
    <Box grow gap="xs" minWidth={0}>
      <PrTitle pr={pr} />
      {detail}
      <PrMeta pr={pr} />
    </Box>
  )
}

export function ChainRow({ pr, position, count, first, showAuthor }: { pr: Pr; position: number; count: number; first: boolean; showAuthor: boolean }) {
  const s = STATUS[pr.status.kind]
  return (
    <Box direction="row" gap="sm" align="stretch">
      <Rail tone={s.tone} dot={s.dot} top={!first} bottom />
      <Box grow direction="row" gap="sm" align="start" paddingY="xs" minWidth={0}>
        <Box width={30} shrink={false}>
          <Text muted size="sm">{`${position}/${count}`}</Text>
        </Box>
        <PrBody pr={pr} detail={<Text muted size="xs">{`${showAuthor ? `by ${authorOf(pr)} · ` : ''}${pr.base} ← ${pr.head}`}</Text>} />
      </Box>
    </Box>
  )
}

/** The bottom of a chain: the trunk branch, or the PR the stack sits on. */
export function TrunkRow({ stack }: { stack: PrStack }) {
  const parent = stack.onTopOf
  return (
    <Box direction="row" gap="sm" align="stretch">
      <Rail tone="neutral" dot={parent ? '↳' : '⎇'} top bottom={false} />
      <Box grow direction="row" gap="xs" align="start" paddingY="xs" wrap minWidth={0}>
        <Text muted size="sm">
          {parent ? 'On top of ' : 'Trunk '}
          {parent ? <Link onPress={() => shell.openExternal(parent.url)}>{`#${parent.number}`}</Link> : null}
          {parent ? ` (${stack.trunk})` : stack.trunk}
        </Text>
      </Box>
    </Box>
  )
}

/** What the last Start Review or Address did for this stack. */
export function LaunchNotice({ stack }: { stack: PrStack }) {
  const notice = read(launches)[stack.id]
  if (!notice) return null
  return (
    <Text size="xs" {...toneProps(notice.tone)}>
      {notice.text}
    </Text>
  )
}
