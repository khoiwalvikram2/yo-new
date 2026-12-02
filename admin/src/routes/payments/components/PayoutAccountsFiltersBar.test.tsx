import assert from 'node:assert/strict'
import { afterEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { pickCalendarDay } from '@/ui/testing/calendarRange'
import { PayoutAccountsFiltersBar } from './PayoutAccountsFiltersBar'

// How the field names the applied range 1–12 Sep 2026 (no quick range is ever those twelve days).
const SEPTEMBER_TRIGGER = 'Date range: 01 Sep 2026 – 12 Sep 2026, Custom'

/** Opens the date popover from its trigger and returns the dialog. */
async function openDates(triggerName: string) {
  fireEvent.click(screen.getByRole('button', { name: triggerName }))
  return screen.findByRole('dialog', { name: 'Date range' })
}

async function datesClosed() {
  await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the popover closed'))
}

function renderFilters(overrides: Partial<React.ComponentProps<typeof PayoutAccountsFiltersBar>> = {}) {
  const handlers = {
    onChangeStatus: vi.fn(),
    onChangeQuery: vi.fn(),
    onChangeDateRange: vi.fn(),
    onClearAll: vi.fn(),
  }

  const props: React.ComponentProps<typeof PayoutAccountsFiltersBar> = {
    status: '',
    query: '',
    dateRange: {},
    ...handlers,
    ...overrides,
  }

  return { ...render(<PayoutAccountsFiltersBar {...props} />), handlers, props }
}

afterEach(cleanup)

describe('PayoutAccountsFiltersBar', () => {
  test('keeps the search placeholder, All Status plus the three states, and their callbacks', () => {
    const { handlers } = renderFilters()

    assert.ok(screen.getByRole('search', { name: 'Filters' }))
    const search = screen.getByRole('searchbox', { name: 'Search payout accounts' })
    assert.equal(search.getAttribute('placeholder'), 'User name, phone, email...')
    fireEvent.change(search, { target: { value: '98765' } })
    assert.deepEqual(handlers.onChangeQuery.mock.calls, [['98765']])

    const status = screen.getByRole('combobox', { name: 'Status' }) as HTMLSelectElement
    assert.deepEqual([...status.options].map((option) => [option.value, option.text]), [
      ['', 'All Status'],
      ['PENDING', 'Pending'],
      ['APPROVED', 'Approved'],
      ['REJECTED', 'Rejected'],
    ])
    assert.equal(status.value, '')
    fireEvent.change(status, { target: { value: 'REJECTED' } })
    fireEvent.change(status, { target: { value: '' } })
    assert.deepEqual(handlers.onChangeStatus.mock.calls, [['REJECTED'], ['']])
  })

  test('starts unfiltered on All dates and hides Clear all until a filter applies', () => {
    renderFilters()
    assert.equal(screen.getByRole('status').textContent, '0 filters applied')
    assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))
    assert.ok(screen.queryByRole('button', { name: 'Clear all' }) === null, 'no Clear all while nothing is filtered')
  })

  test('counts search, status and a date range once each and delegates Clear all once', () => {
    const { handlers } = renderFilters({
      status: 'APPROVED',
      query: 'asha',
      dateRange: { from: '2026-09-01', to: '2026-09-12' },
    })
    assert.equal(screen.getByRole('status').textContent, '3 filters applied')
    assert.ok(screen.getByRole('button', { name: SEPTEMBER_TRIGGER }))

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(handlers.onClearAll.mock.calls.length, 1)
    assert.equal(handlers.onChangeStatus.mock.calls.length, 0)
    assert.equal(handlers.onChangeQuery.mock.calls.length, 0)
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0)
  })

  test('applies a range picked on the calendar only after Apply, and a single picked day as a one-day range', async () => {
    const { handlers } = renderFilters()

    const dialog = await openDates('Date range: All dates')
    pickCalendarDay(dialog, '2026-09-08')
    assert.ok(within(dialog).getByText('Pick the end date'), 'one day picked: the panel asks for the other')
    pickCalendarDay(dialog, '2026-09-12')
    assert.ok(within(dialog).getByText('08 Sep 2026 – 12 Sep 2026'))
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0, 'the draft must not leak before Apply')

    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[{ from: '2026-09-08', to: '2026-09-12' }]])
    await datesClosed()

    // The calendar has no half range to send: a start day with no end day is that one day, so the page
    // always gets both ends.
    handlers.onChangeDateRange.mockClear()
    const reopened = await openDates('Date range: All dates')
    pickCalendarDay(reopened, '2026-09-08')
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0, 'the draft must not leak before Apply')
    const apply = within(reopened).getByRole('button', { name: 'Apply' })
    assert.equal(apply.getAttribute('aria-disabled'), null)
    fireEvent.click(apply)
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[{ from: '2026-09-08', to: '2026-09-08' }]])
  })

  test('All dates and Reset both clear the date filter, as clearing the legacy picker did', async () => {
    const { handlers } = renderFilters({ dateRange: { from: '2026-09-01', to: '2026-09-12' } })

    const dialog = await openDates(SEPTEMBER_TRIGGER)
    const allDates = within(within(dialog).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name: 'All dates' })
    fireEvent.click(allDates)
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0, 'the draft must not leak before Apply')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[null]])
    await datesClosed()

    handlers.onChangeDateRange.mockClear()
    const reopened = await openDates(SEPTEMBER_TRIGGER)
    fireEvent.click(within(reopened).getByRole('button', { name: 'Reset' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[null]])
  })

  test('treats a half range from the caller as the unfiltered state', () => {
    renderFilters({ dateRange: { from: '2026-09-01' } })
    assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))
    assert.equal(screen.getByRole('status').textContent, '0 filters applied')
  })
})
