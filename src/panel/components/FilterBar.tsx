// Account, created range and state filters at the top of the panel.
import { Box, Button, Input, read, Row, Select, set, Stack } from 'orca'
import type { Filters } from '../../protocol'
import { applyCustomRange, changeFilters } from '../actions'
import { accountOptions, RANGE_OPTIONS, STATE_OPTIONS } from '../options'
import { accounts, draftFrom, draftTo, filters, loading } from '../state'

export function FilterBar() {
  const f = read(filters)
  return (
    <Stack gap="xs">
      <Row gap="sm" wrap align="end">
        <Box minWidth={160}>
          <Select label="Account" value={f.account} options={accountOptions(f, read(accounts))} onChange={(account) => changeFilters({ account })} />
        </Box>
        <Box minWidth={140}>
          <Select label="Created" value={f.range} options={RANGE_OPTIONS} onChange={(range) => changeFilters({ range: range as Filters['range'] })} />
        </Box>
        <Box minWidth={110}>
          <Select label="State" value={f.state} options={STATE_OPTIONS} onChange={(state) => changeFilters({ state: state as Filters['state'] })} />
        </Box>
      </Row>
      {f.range === 'custom' ? (
        <Row gap="sm" wrap align="end">
          <Box minWidth={120}>
            <Input label="From" placeholder="YYYY-MM-DD" value={read(draftFrom)} onChange={(v) => set(draftFrom, v)} onSubmit={applyCustomRange} />
          </Box>
          <Box minWidth={120}>
            <Input label="To" placeholder="YYYY-MM-DD" value={read(draftTo)} onChange={(v) => set(draftTo, v)} onSubmit={applyCustomRange} />
          </Box>
          <Button size="sm" variant="outline" disabled={read(loading)} onPress={applyCustomRange}>
            Apply
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}
