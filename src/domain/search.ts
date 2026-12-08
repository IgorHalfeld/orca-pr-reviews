// Panel filters -> the GitHub search string. Pure.
import type { Filters } from '../protocol'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000
const RANGE_DAYS = { '7d': 7, '30d': 30, '90d': 90 } as const

const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** The GitHub search for these filters; throws on a malformed custom date or account. */
export function searchQuery(filters: Filters, now = Date.now()): string {
  const parts = ['author:@me', 'is:pr', 'archived:false']
  if (filters.state === 'open') parts.push('is:open')
  if (filters.account !== 'all') {
    if (!/^(user|org):[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(filters.account)) {
      throw new Error(`Unknown account "${filters.account}".`)
    }
    parts.push(filters.account)
  }
  if (filters.range === 'custom') {
    const from = filters.from.trim()
    const to = filters.to.trim()
    for (const d of [from, to]) {
      if (d && !DATE_RE.test(d)) throw new Error(`"${d}" is not a date: use YYYY-MM-DD.`)
    }
    if (from && to) parts.push(`created:${from}..${to}`)
    else if (from) parts.push(`created:>=${from}`)
    else if (to) parts.push(`created:<=${to}`)
  } else {
    parts.push(`created:>=${isoDay(now - RANGE_DAYS[filters.range] * DAY_MS)}`)
  }
  parts.push('sort:created-desc')
  return parts.join(' ')
}
