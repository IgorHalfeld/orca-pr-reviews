// Start Review and Address review comments, with their target, agent and model pickers.
import { Box, Button, IconButton, Input, read, Row, Select, set } from 'orca'
import { MODEL_RE, type AgentKind, type PrStack } from '../../protocol'
import { cancelCustomModel, chooseAgent, chooseModel, chooseReviewTarget, launch, saveCustomModel } from '../actions'
import { hasComments } from '../format'
import { AGENT_NAME, AGENT_OPTIONS, CUSTOM_MODEL_VALUE, DEFAULT_MODEL_VALUE, modelOptions, modelSuffix, reviewOptions } from '../options'
import { addressAgent, agentModels, bots, customDraft, customFor, reviewTarget } from '../state'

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

/** The full action row of a stack card. */
export function StackActions({ stack }: { stack: PrStack }) {
  const agent = read(addressAgent)
  const target = read(reviewTarget)
  return (
    <Row gap="sm" wrap align="center">
      {hasComments(stack.prs) ? (
        <Row gap="xs" align="center">
          <Box width={96}>
            <Select label="Agent" labelHidden value={agent} options={AGENT_OPTIONS} onChange={chooseAgent} />
          </Box>
          <ModelPicker agent={agent} label="Address model" stackId={stack.id} />
          <Button variant="outline" size="sm" icon="agent" onPress={() => launch(stack, 'address')}>
            Address review comments
          </Button>
        </Row>
      ) : null}
      <Row gap="xs" align="center">
        <Box width={170}>
          <Select label="Review with" labelHidden value={target} options={reviewOptions(read(bots), target)} onChange={chooseReviewTarget} />
        </Box>
        {target === 'agent' ? <ModelPicker agent="claude" label="Review model" stackId={stack.id} /> : null}
        <Button variant="outline" size="sm" icon="play" onPress={() => launch(stack, 'review')}>
          Start Review
        </Button>
      </Row>
    </Row>
  )
}

/** Icon buttons for a single PR row, using the choices last made on a stack card. */
export function CompactActions({ stack }: { stack: PrStack }) {
  const agent = read(addressAgent)
  const target = read(reviewTarget)
  const models = read(agentModels)
  return (
    <Row gap="none">
      {hasComments(stack.prs) ? (
        <IconButton
          icon="agent"
          label="Address review comments"
          tooltip={`Address review comments with ${AGENT_NAME[agent]}${modelSuffix(agent, models[agent])}`}
          variant="ghost"
          size="sm"
          onPress={() => launch(stack, 'address')}
        />
      ) : null}
      <IconButton
        icon="play"
        label="Start Review"
        tooltip={target === 'agent' ? `Start Review with Claude${modelSuffix('claude', models.claude)}` : `Send to ${target.slice(4)} for review`}
        variant="ghost"
        size="sm"
        onPress={() => launch(stack, 'review')}
      />
    </Row>
  )
}
