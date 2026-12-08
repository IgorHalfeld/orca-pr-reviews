// Choosing a model for an agent launch. agent.launch takes no model, so the worker queues the
// model it wants for its own launch and the agent.launch.before hook adds `--model <id>` to that
// launch's command line (Claude Code and Codex both read it). Pure: the clock is passed in.
import { MODEL_RE, type AgentKind } from '../protocol'

/** The command with `--model <model>` added, unless it already names a model. */
export function withModel(command: string, model: string): string {
  if (/(^|\s)(--model(=|\s)|-m\s)/.test(command)) return command
  return `${command} --model ${model}`
}

export const safeModel = (model: string | undefined): string => (model && MODEL_RE.test(model) ? model : '')

interface Pending {
  workspaceId: string
  agent: string
  model: string
  until: number
}

/**
 * Models waiting for launches this worker asked for. Each entry matches one launch in the same
 * workspace by the same agent within `windowMs`, and is used once; other launches find nothing.
 */
export class ModelQueue {
  private pending: Pending[] = []

  constructor(private readonly windowMs = 15_000) {}

  /** Queues `model` for the next matching launch; the returned function drops it if unused. */
  add(workspaceId: string, agent: AgentKind, model: string, now = Date.now()): () => void {
    const entry = { workspaceId, agent, model, until: now + this.windowMs }
    this.pending.push(entry)
    return () => {
      const i = this.pending.indexOf(entry)
      if (i >= 0) this.pending.splice(i, 1)
    }
  }

  /** The model for this launch, removed from the queue, or null when this plugin did not ask for it. */
  take(workspaceId: string | null, agent: string, now = Date.now()): string | null {
    const i = this.pending.findIndex((p) => p.workspaceId === workspaceId && p.agent === agent && p.until > now)
    if (i < 0) return null
    return this.pending.splice(i, 1)[0].model
  }

  get size(): number {
    return this.pending.length
  }
}

/** The agent.launch.before rewrite: the command with the queued model, or unchanged. */
export function applyQueuedModel(
  queue: ModelQueue,
  event: { workspaceId: string | null; agent: string; command: string },
  now = Date.now()
): string {
  const model = queue.take(event.workspaceId, event.agent, now)
  return model ? withModel(event.command, model) : event.command
}
