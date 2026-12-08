// Orca bots, through the orca CLI: the plugin host API has no method to list or message bots.
import type { Bot } from '../protocol'
import { runFirst, type ExecError } from './exec'

const orcaCandidates = () =>
  [process.env.ORCA_CLI_COMMAND, 'orca', '/Applications/Orca.app/Contents/Resources/bin/orca'].filter(
    (c): c is string => Boolean(c)
  )

/** `orca bot list --json`. */
export async function fetchBots(): Promise<Bot[]> {
  const parsed = JSON.parse(await runFirst(orcaCandidates(), ['bot', 'list', '--json'])) as {
    ok?: boolean
    result?: { bots?: { name: string; specialty?: string; paused?: boolean }[] }
    error?: { message?: string }
  }
  if (!parsed.ok) throw new Error(parsed.error?.message || 'orca bot list failed.')
  return (parsed.result?.bots ?? []).map((b) => ({ name: b.name, specialty: b.specialty ?? '', paused: Boolean(b.paused) }))
}

type CliAnswer<T> = { ok?: boolean; result?: T; error?: { code?: string; message?: string } }

async function orcaJson<T>(args: string[]): Promise<T> {
  const parsed = JSON.parse(await runFirst(orcaCandidates(), [...args, '--json'])) as CliAnswer<T>
  if (!parsed.ok || !parsed.result) throw new Error([parsed.error?.code, parsed.error?.message].filter(Boolean).join(': ') || `orca ${args[0]} failed.`)
  return parsed.result
}

/** The id of the bot's open Home Chat, from `orca bot chats --bot <name>`. */
async function homeChat(bot: string): Promise<string> {
  const { chats = [] } = await orcaJson<{ chats?: { id: string; home?: boolean; closed?: boolean }[] }>(['bot', 'chats', '--bot', bot])
  const home = chats.find((c) => c.home && !c.closed)
  if (!home) throw new Error(`${bot} has no open Home Chat`)
  return home.id
}

/**
 * Posts the message in the bot's Home Chat with `orca agent send`. `orca orchestration send`
 * needs the sender's own Orca terminal, and the worker has none.
 */
export async function sendToBot(bot: string, subject: string, body: string): Promise<{ chatId: string }> {
  try {
    const chatId = await homeChat(bot)
    await orcaJson(['agent', 'send', `orca_session_id:${chatId}`, '--text', `${subject}\n\n${body}`])
    return { chatId }
  } catch (error) {
    const e = error as ExecError
    const why = e.code === 'ENOENT' ? 'the orca CLI was not found' : (e.stderr || e.message || '').trim().split('\n')[0]
    throw Object.assign(new Error(`Could not send to ${bot}: ${why}`), { code: 'bot_send_failed' })
  }
}
