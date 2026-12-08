// "My PRs" (manifest panel entry): the header, filters, and initiatives. State lives in
// src/panel/state.ts, what the panel does in src/panel/actions.ts, the pieces in src/panel/components/.
import { Button, Callout, EmptyState, Heading, read, RelativeTime, Row, set, Spinner, Stack, Text, type PanelContext } from 'orca'
import type { ListError } from './protocol'
import { loadSaved, refresh } from './panel/actions'
import { FilterBar } from './panel/components/FilterBar'
import { Initiatives } from './panel/components/Initiatives'
import { plural } from './panel/format'
import { currentSnapshot, customFor, error, loading, touched } from './panel/state'

export function setup(ctx: PanelContext): void {
  touched.clear()
  set(customFor, null)
  void loadSaved(ctx.signal)
}

function errorTitle(failure: ListError): string {
  if (failure.code === 'gh_missing' || failure.code === 'gh_signed_out') return 'GitHub CLI needed'
  if (failure.code === 'bad_filters') return 'Check the filters'
  return 'Could not load your PRs'
}

export default function Panel() {
  const data = currentSnapshot()
  const busy = read(loading)
  const failure = read(error)
  return (
    <Stack gap="lg">
      <Row justify="between" align="start" wrap gap="sm">
        <Stack gap="xs">
          <Heading level={1}>My PRs</Heading>
          <Text muted size="sm">Your PRs and their review state · grouped by Linear ticket, newest first</Text>
          {data ? (
            <Text muted size="xs">
              {plural(data.total, 'PR')} · Updated <RelativeTime at={data.fetchedAt} />
            </Text>
          ) : null}
        </Stack>
        <Button variant="outline" size="sm" icon="refresh" disabled={busy} onPress={refresh}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </Button>
      </Row>
      <FilterBar />
      {failure ? (
        <Callout tone="danger" title={errorTitle(failure)} icon="error">
          <Text size="sm">{failure.message}</Text>
        </Callout>
      ) : null}
      {!data && busy ? <Spinner label="Loading your PRs from GitHub…" /> : null}
      {data && data.total === 0 ? <EmptyState title="No PRs" description="Nothing authored by you matches these filters." icon="check" /> : null}
      {data ? <Initiatives initiatives={data.initiatives} /> : null}
    </Stack>
  )
}
