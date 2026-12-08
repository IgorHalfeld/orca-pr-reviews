// Start Review and Address review comments, with their target, agent and model pickers.
import { Box, Button, Input, read, Row, Select, set } from 'orca'
import { MAX_INSTRUCTIONS, MODEL_RE, type AgentKind, type PrKind, type PrStack } from '../../protocol'
import { cancelCustomModel, chooseAgent, chooseModel, chooseReviewTarget, launch, saveCustomModel, typeInstructions } from '../actions'
import { hasComments } from '../format'
import { AGENT_NAME, AGENT_OPTIONS, CUSTOM_MODEL_VALUE, DEFAULT_MODEL_VALUE, modelOptions, reviewOptions } from '../options'
import { addressAgent, agentModels, bots, customDraft, customFor, instructions, reviewTarget } from '../state'

function ModelPicker({ agent, label, stackId }: { agent: AgentKind; label: string; stackId: string }) {
  const model = read(agentModels)[agent]
  const typing = read(customFor)
  const typingHere = typing?.agent === agent && typing.stackId === stackId
  return (
    <Box width={140}>
      <Select
        label={label}
        labelHidden
        value={typingHere ? CUSTOM_MODEL_VALUE : model || DEFAULT_MODEL_VALUE}
        options={modelOptions(agent, model)}
        onChange={(v) => chooseModel(agent, stackId, v)}
      />
    </Box>
  )
}

/** The custom model id field, shown in the card where "Custom model id…" was picked. */
export function CustomModelField({ stackId }: { stackId: string }) {
  const typing = read(customFor)
  if (!typing || typing.stackId !== stackId) return null
  const draft = read(customDraft).trim()
  const invalid = draft !== '' && !MODEL_RE.test(draft)
  return (
    <Row gap="xs" align="end" wrap>
      <Box minWidth={200}>
        <Input
          label={`${AGENT_NAME[typing.agent]} model id`}
          placeholder={typing.agent === 'codex' ? 'e.g. gpt-5-codex' : 'e.g. claude-opus-5-5'}
          value={read(customDraft)}
          invalid={invalid}
          onChange={(v) => set(customDraft, v)}
          onSubmit={saveCustomModel}
        />
      </Box>
      <Button size="sm" variant="outline" disabled={invalid} onPress={saveCustomModel}>
        Use model
      </Button>
      <Button size="sm" variant="ghost" onPress={cancelCustomModel}>
        Cancel
      </Button>
    </Row>
  )
}

/** Review with (an agent and its model, or a bot), optional instructions, and Start Review. */
function ReviewActions({ stack, addressToo }: { stack: PrStack; addressToo: boolean }) {
  const target = read(reviewTarget)
  const who = target === 'agent' ? 'agent' : 'bot'
  return (
    <Row gap="xs" align="center" wrap>
      <Box width={200}>
        <Select label="Review with" labelHidden value={target} options={reviewOptions(read(bots), target)} onChange={chooseReviewTarget} />
      </Box>
      {target === 'agent' ? <ModelPicker agent="claude" label="Review model" stackId={stack.id} /> : null}
      {/* A fixed width that never shrinks, so the row wraps instead of cutting the placeholder. */}
      <Box width={addressToo ? 300 : 260} maxWidth="100%" shrink={false}>
        <Input
          label="Instructions"
          labelHidden
          placeholder={`Instructions for the ${addressToo ? 'agent or bot' : who} (optional)`}
          value={read(instructions)[stack.id] ?? ''}
          maxLength={MAX_INSTRUCTIONS}
          onChange={(v) => typeInstructions(stack.id, v)}
        />
      </Box>
      <Button variant="outline" size="sm" icon="play" onPress={() => launch(stack, 'review')}>
        Start Review
      </Button>
    </Row>
  )
}

/**
 * The action row of a stack card or a single PR. The instructions field goes with whichever
 * action is pressed: Start Review, and on My PRs also Address review comments. On My PRs, Address review comments is always
 * there, and disabled while nothing has review threads or requested changes, so every row reads
 * the same. Review requests are other people's PRs, so they only get Start Review.
 */
export function StackActions({ kind, stack }: { kind: PrKind; stack: PrStack }) {
  if (kind === 'review') return <ReviewActions stack={stack} addressToo={false} />
  const agent = read(addressAgent)
  const canAddress = hasComments(stack.prs)
  return (
    <Row gap="sm" wrap align="center">
      <Row gap="xs" align="center">
        <Box width={96}>
          <Select label="Agent" labelHidden value={agent} options={AGENT_OPTIONS} onChange={chooseAgent} />
        </Box>
        <ModelPicker agent={agent} label="Address model" stackId={stack.id} />
        <Button
          variant="outline"
          size="sm"
          icon="agent"
          disabled={!canAddress}
          tooltip={canAddress ? undefined : 'No review comments or requested changes yet'}
          onPress={() => launch(stack, 'address')}
        >
          Address review comments
        </Button>
      </Row>
      <ReviewActions stack={stack} addressToo />
    </Row>
  )
}
