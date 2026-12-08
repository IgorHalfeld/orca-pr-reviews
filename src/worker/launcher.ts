// The two stack actions: start an agent in the stack's workspace, or hand the stack to a bot.
import type { OrcaWorkerApi } from 'orca/worker'
import { safeModel, type ModelQueue } from '../domain/models'
import { botHandoff, stackPrompt } from '../domain/prompts'
import type { AgentKind, AgentModels, PrStack, ReviewTarget, StackAction } from '../protocol'
import { sendToBot } from './orca-cli'
import { pickWorkspace } from './workspaces'

const AGENTS: AgentKind[] = ['claude', 'codex']
const AGENT_NAME: Record<AgentKind, string> = { claude: 'Claude', codex: 'Codex' }

export interface LaunchRequest {
  action: StackAction
  agent?: AgentKind
  target?: ReviewTarget
  models?: AgentModels
  instructions?: string
}

export function createLauncher(orca: OrcaWorkerApi, models: ModelQueue) {
  async function startAgent(stack: PrStack, action: StackAction, agent: AgentKind, model: string, instructions?: string) {
    const workspace = await pickWorkspace(orca, stack)
    const release = model ? models.add(workspace.id, agent, model) : () => {}
    try {
      await orca.host.call('agent.launch', { workspaceId: workspace.id, agent, prompt: stackPrompt(stack, action, instructions) })
    } finally {
      release() // a launch the hook never saw must not leave its model for the next one
    }
    return { message: `${AGENT_NAME[agent]}${model ? ` (${model})` : ''} started in ${workspace.name}.` }
  }

  async function handToBot(stack: PrStack, bot: string, instructions?: string) {
    const { subject, body } = botHandoff(stack, instructions)
    await sendToBot(bot, subject, body)
    return { message: `Sent to ${bot}'s Home Chat.` }
  }

  /** Start Review goes to the chosen target (Claude by default); Address uses the chosen agent. */
  return async function launch(stack: PrStack, request: LaunchRequest): Promise<{ message: string }> {
    const modelFor = (agent: AgentKind) => safeModel(request.models?.[agent])
    if (request.action === 'review') {
      const target = request.target ?? 'agent'
      if (target.startsWith('bot:')) return handToBot(stack, target.slice(4), request.instructions)
      return startAgent(stack, 'review', 'claude', modelFor('claude'), request.instructions)
    }
    const agent = request.agent && AGENTS.includes(request.agent) ? request.agent : 'claude'
    return startAgent(stack, 'address', agent, modelFor(agent), request.instructions)
  }
}
