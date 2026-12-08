// The panel (manifest panel entry): two tabs, "My PRs" and "Review requests", each with its header,
// filters and initiatives. State lives in src/panel/state.ts, what the panel does in
// src/panel/actions.ts, the pieces in src/panel/components/.
import { Box, Button, Callout, EmptyState, Heading, read, RelativeTime, Row, set, Spinner, Stack, Tab, Tabs, Text, type PanelContext } from 'orca'
import type { ListError, PrKind } from './protocol'
import { chooseTab, loadSaved, refresh } from './panel/actions'
import { FilterBar } from './panel/components/FilterBar'
import { Initiatives } from './panel/components/Initiatives'
import { plural } from './panel/format'
import { currentSnapshot, customFor, error, loading, tab, touched } from './panel/state'

export function setup(ctx: PanelContext): void {
  touched.clear()
  set(customFor, null)
  void loadSaved(ctx.signal)
}

/** What each tab says about itself. */
const TAB_TEXT: Record<PrKind, { title: string; about: string; loading: string; failed: string; empty: string }> = {
  mine: {
    title: 'My PRs',
    about: 'Your PRs and their review state · grouped by Linear ticket, newest first',
    loading: 'Loading your PRs from GitHub…',
    failed: 'Could not load your PRs',
    empty: 'Nothing authored by you matches these filters.'
  },
  review: {
    title: 'Review requests',
    about: 'Open PRs waiting on your review, or a team you are on · grouped by Linear ticket, newest first',
    loading: 'Loading your review requests from GitHub…',
    failed: 'Could not load your review requests',
    empty: 'No open PR in these filters is waiting on your review.'
  }
}

function errorTitle(kind: PrKind, failure: ListError): string {
  if (failure.code === 'gh_missing' || failure.code === 'gh_signed_out') return 'GitHub CLI needed'
  if (failure.code === 'bad_filters') return 'Check the filters'
  return TAB_TEXT[kind].failed
}

/** "My PRs · 14" once the tab's list for the current filters is in. */
function tabLabel(kind: PrKind): string {
  const data = currentSnapshot(kind)
  return data ? `${TAB_TEXT[kind].title} · ${data.total}` : TAB_TEXT[kind].title
}

function TabBody({ kind }: { kind: PrKind }) {
  const text = TAB_TEXT[kind]
  const data = currentSnapshot(kind)
  const busy = read(loading)[kind]
  const failure = read(error)[kind]
  // paddingX "md" (12px) lines the heading and everything below up with the first tab's label,
  // which Orca's tab bar insets by 12px (3px list padding, 1px border, 8px trigger padding).
  return (
    <Box paddingX="md" gap="lg">
      <Row justify="between" align="start" wrap gap="sm">
        <Stack gap="xs">
          <Heading level={1}>{text.title}</Heading>
          <Text muted size="sm">{text.about}</Text>
          {data ? (
            <Text muted size="xs">
              {plural(data.total, 'PR')} · Updated <RelativeTime at={data.fetchedAt} />
            </Text>
          ) : null}
        </Stack>
        <Button variant="outline" size="sm" icon="refresh" disabled={busy} onPress={() => refresh()}>
          {busy ? 'Refreshing…' : 'Refresh'}
        </Button>
      </Row>
      <FilterBar kind={kind} />
      {failure ? (
        <Callout tone="danger" title={errorTitle(kind, failure)} icon="error">
          <Text size="sm">{failure.message}</Text>
        </Callout>
      ) : null}
      {!data && busy ? <Spinner label={text.loading} /> : null}
      {data && data.total === 0 ? <EmptyState title="No PRs" description={text.empty} icon="check" /> : null}
      {data ? <Initiatives kind={kind} initiatives={data.initiatives} /> : null}
    </Box>
  )
}

export default function Panel() {
  return (
    <Tabs label="PR lists" value={read(tab)} onChange={chooseTab}>
      <Tab value="mine" label={tabLabel('mine')}>
        <TabBody kind="mine" />
      </Tab>
      <Tab value="review" label={tabLabel('review')}>
        <TabBody kind="review" />
      </Tab>
    </Tabs>
  )
}
