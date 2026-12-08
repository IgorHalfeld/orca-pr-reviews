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

/** `orca orchestration send --to bot:<name> --type handoff`. */
export async function sendHandoff(bot: string, subject: string, body: string): Promise<void> {
  try {
    await runFirst(orcaCandidates(), [
      'orchestration', 'send', '--to', `bot:${bot}`, '--type', 'handoff', '--subject', subject, '--body', body, '--json'
    ])
  } catch (error) {
    const e = error as ExecError
    const why = e.code === 'ENOENT' ? 'the orca CLI was not found' : (e.stderr || e.message || '').trim().split('\n')[0]
    throw Object.assign(new Error(`Could not send to ${bot}: ${why}`), { code: 'bot_send_failed' })
  }
}
