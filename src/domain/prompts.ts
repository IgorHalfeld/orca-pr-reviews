// What agents and bots are told about a stack. Pure.
import { MAX_INSTRUCTIONS, type PrStack, type StackAction } from '../protocol'
import { prRange } from './stacks'

function stackList(stack: PrStack): string {
  const count = stack.prs.length
  const lines = stack.prs.map((p, i) => `${i + 1}/${count}. #${p.number} ${p.title} (${p.base} <- ${p.head}) ${p.url}`)
  const kind = count === 1 ? 'PR' : `Stack "${stack.name}"`
  return `${kind} in ${stack.repoFull}, ${count} PR${count === 1 ? '' : 's'}, bottom to top:\n${lines.join('\n')}`
}

/** The person's instructions, trimmed and capped; "" when there are none. */
export const cleanInstructions = (text: unknown): string => (typeof text === 'string' ? text.trim().slice(0, MAX_INSTRUCTIONS) : '')

const withInstructions = (message: string, instructions: string | undefined): string => {
  const text = cleanInstructions(instructions)
  return text ? `${message}\n\nInstructions from me: ${text}` : message
}

/** The prompt an agent in the workspace starts with. */
export function stackPrompt(stack: PrStack, action: StackAction, instructions?: string): string {
  return withInstructions(basePrompt(stack, action), instructions)
}

function basePrompt(stack: PrStack, action: StackAction): string {
  const intro = stackList(stack)
  if (action === 'review') {
    return `${intro}\n\nReview this stack PR by PR, bottom to top. Read each PR's own diff with \`gh pr diff <number> --repo ${stack.repoFull}\` (each PR's diff is against the PR below it) and its description. For each PR, list correctness bugs, risky changes and missing tests, with file:line references, then give an overall verdict for the stack. Do not post anything on GitHub.`
  }
  return `${intro}\n\nAddress the review comments on this stack. For each PR, bottom to top, read the unresolved review threads (\`gh api graphql\` on reviewThreads, or \`gh pr view <number> --repo ${stack.repoFull} --comments\`), check out its branch (${stack.prs.map((p) => p.head).join(', ')}), make the fixes the comments ask for, and commit on that branch; when a lower branch changes, rebase the branches above it. Draft a short reply for each thread. Do not push, reply on GitHub or resolve threads until I confirm.`
}

/** The message a bot gets for Start Review: what to review, every PR URL, and any instructions. */
export function botHandoff(stack: PrStack, instructions?: string): { subject: string; body: string } {
  const one = stack.prs.length === 1
  return {
    subject: `Review ${one ? 'PR' : 'stack'}: ${stack.name} (${stack.repoFull} ${prRange(stack)})`,
    body: withInstructions(
      `Please review ${one ? 'this PR' : "this stack of PRs, bottom to top; each PR's diff is against the PR below it"}.\n\n${stackList(stack)}`,
      instructions
    )
  }
}
