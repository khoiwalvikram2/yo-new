import assert from 'node:assert/strict'
import { useState } from 'react'
import { beforeEach, test } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { useAuditStore, type AuditFilters } from '@/state/auditStore'
import { FiltersBar } from './FiltersBar'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
const defaults: AuditFilters = { page: 4, limit: 50, sort: 'timestamp:desc' }
beforeEach(() => useAuditStore.setState({ savedPresets: [], recentSearches: ['recent actor'] }))
function page() {
  function Preview() { const [filters, setFilters] = useState(defaults); return <FiltersBar filters={filters} onFiltersChange={(next) => { useAuditStore.setState({ filters: { ...filters, ...next } }); setFilters((prior) => ({ ...prior, ...next })) }} onReset={() => setFilters(defaults)} /> }
  return render(<Preview />)
}
test('free-text debounce and suggestion selection retain recent searches and page reset', async () => {
  page(); fireEvent.change(screen.getByRole('combobox', { name: 'Search audit events' }), { target: { value: 'sport' } })
  await waitFor(() => assert.equal(useAuditStore.getState().filters.search, 'sport'))
  assert.equal(useAuditStore.getState().filters.page, 1)
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search audit events' }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('option', { name: 'sports' })); assert.equal(useAuditStore.getState().filters.search, 'sports'); assert.equal(useAuditStore.getState().recentSearches[0], 'sports')
})
test('preset save, apply, rename, cancel and delete retain the full stored filter object', async () => {
  page(); fireEvent.change(screen.getByRole('textbox', { name: 'Actor ID' }), { target: { value: ' admin-1 ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Presets' })); fireEvent.click(await screen.findByRole('menuitem', { name: 'Save current filters' }))
  const dialog = await screen.findByRole('dialog', { name: 'Save filter preset' }); fireEvent.change(within(dialog).getByRole('textbox', { name: 'Preset name' }), { target: { value: '  Operator focus  ' } }); fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
  await waitFor(() => assert.equal(useAuditStore.getState().savedPresets.length, 1)); assert.deepEqual(useAuditStore.getState().savedPresets[0].filters, { ...defaults, page: 1, actorId: 'admin-1' })
  fireEvent.click(screen.getByRole('button', { name: 'Presets (1)' })); fireEvent.click(await screen.findByRole('menuitem', { name: 'Operator focus' })); assert.equal(useAuditStore.getState().filters.actorId, 'admin-1')
  fireEvent.click(screen.getByRole('button', { name: 'Presets (1)' })); fireEvent.click(await screen.findByRole('menuitem', { name: 'Manage presets' }))
  const manage = await screen.findByRole('dialog', { name: 'Manage presets' }); fireEvent.click(within(manage).getByRole('button', { name: 'Rename Operator focus' })); fireEvent.change(within(manage).getByRole('textbox', { name: 'Preset name' }), { target: { value: 'New name' } }); fireEvent.click(within(manage).getByRole('button', { name: 'Cancel' })); assert.equal(useAuditStore.getState().savedPresets[0].name, 'Operator focus')
  fireEvent.click(within(manage).getByRole('button', { name: 'Rename Operator focus' })); fireEvent.change(within(manage).getByRole('textbox', { name: 'Preset name' }), { target: { value: 'New name' } }); fireEvent.click(within(manage).getByRole('button', { name: 'Save' })); assert.equal(useAuditStore.getState().savedPresets[0].name, 'New name')
  fireEvent.click(within(manage).getByRole('button', { name: 'Delete New name' })); assert.equal(useAuditStore.getState().savedPresets.length, 0)
})
const timeRange = () => screen.getByRole('button', { name: /^Time Range:/ })
test('a range picked on the calendar applies IST day bounds, on Apply only', () => {
  page(); assert.ok(screen.getByRole('button', { name: 'Time Range: All time' }))
  fireEvent.click(timeRange()); const panel = screen.getByRole('dialog', { name: 'Time Range' })
  pickCalendarRange(panel, '2026-10-02', '2026-10-09')
  assert.equal(useAuditStore.getState().filters.from, undefined, 'nothing applies until Apply')
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
  assert.equal(useAuditStore.getState().filters.from, '2026-10-01T18:30:00.000Z'); assert.equal(useAuditStore.getState().filters.to, '2026-10-09T18:29:59.999Z')
  assert.equal(useAuditStore.getState().filters.page, 1)
  assert.ok(screen.getByRole('button', { name: /^Time Range: 02 Oct 2026 – 09 Oct 2026, / }))
})
test('the quick ranges are the four every date filter has, and All time clears the bounds', () => {
  page(); fireEvent.click(timeRange()); let panel = screen.getByRole('dialog', { name: 'Time Range' })
  assert.deepEqual(within(within(panel).getByRole('group', { name: 'Quick ranges' })).getAllByRole('button').map((chip) => chip.textContent), ['All time', 'Today', 'Yesterday', 'Last week', 'Last month'])
  fireEvent.click(within(panel).getByRole('button', { name: 'Yesterday' })); fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
  const { from, to } = useAuditStore.getState().filters
  assert.match(from ?? '', /T18:30:00\.000Z$/, 'the start of an IST day'); assert.match(to ?? '', /T18:29:59\.999Z$/, 'the end of an IST day')
  assert.equal(new Date(to as string).getTime() - new Date(from as string).getTime(), 86_400_000 - 1, 'one whole day')
  fireEvent.click(timeRange()); panel = screen.getByRole('dialog', { name: 'Time Range' })
  fireEvent.click(within(panel).getByRole('button', { name: 'All time' })); fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
  assert.equal(useAuditStore.getState().filters.from, undefined); assert.equal(useAuditStore.getState().filters.to, undefined)
  assert.ok(screen.getByRole('button', { name: 'Time Range: All time' }))
})
test('a filter with one bound only (a saved preset or a link) says which bound is in force', () => {
  render(<FiltersBar filters={{ ...defaults, from: '2026-10-01T18:30:00.000Z' }} onFiltersChange={() => {}} onReset={() => {}} />)
  assert.ok(screen.getByRole('button', { name: 'Time Range: From 02 Oct 2026' }))
})
test("the lists are the trail's own values, and a chosen value outside them stays listed", async () => {
  const served = { domains: ['deposits', 'users.security'], actions: ['approve_deposit'], resourceTypes: ['deposit_request'] }
  function Preview() { const [filters, setFilters] = useState<AuditFilters>({ ...defaults, domain: ['retired.domain'] }); return <FiltersBar filters={filters} options={served} onFiltersChange={(next) => setFilters((prior) => ({ ...prior, ...next }))} onReset={() => setFilters(defaults)} /> }
  render(<Preview />)
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Domain' }), { key: 'ArrowDown' })
  const domains = await screen.findByRole('listbox')
  assert.deepEqual(within(domains).getAllByRole('option').map((option) => option.textContent), ['deposits', 'users.security', 'retired.domain'])
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Domain' }), { key: 'Escape' })
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Action' }), { key: 'ArrowDown' })
  assert.deepEqual(within(await screen.findByRole('listbox')).getAllByRole('option').map((option) => option.textContent), ['approve_deposit'])
})
