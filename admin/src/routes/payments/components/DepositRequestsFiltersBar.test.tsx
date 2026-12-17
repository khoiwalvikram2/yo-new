import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { DepositRequestsFiltersBar } from './DepositRequestsFiltersBar'
import type { DepositDateRange } from '../depositRequestsModel'

/* The queue card's head (2026-12-05, the mockup's page=queue): the status tabs, the period field beside them
   (in sight, the owner's 2026-11-18 ruling), the Method select behind Filters on a narrow bar, the one search
   below. */

// The clock below is pinned to Saturday 3 Oct 2026 (IST), for the page's model and the field alike.
const TODAY: DepositDateRange = { from: '2026-10-03', to: '2026-10-03' }
// A named period reads as its name alone, so the field stays compact beside the tabs.
const TODAY_TRIGGER = 'Date range: Today'
// The model's own window: today and the seven days before it.
const LAST_7_DAYS: DepositDateRange = { from: '2026-09-26', to: '2026-10-03' }
const LAST_7_DAYS_TRIGGER = 'Date range: Last 7 days'
// The Pending tab opens on every date: its count is of every pending request.
const ALL_TRIGGER = 'Date range: All dates'

/** Opens the date popover from its trigger and returns the dialog. */
async function openDates(triggerName: string) {
  fireEvent.click(screen.getByRole('button', { name: triggerName }))
  return screen.findByRole('dialog', { name: 'Date range' })
}

function quickRange(dialog: HTMLElement, name: string) {
  return within(within(dialog).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name })
}

function renderFilters(overrides: Partial<React.ComponentProps<typeof DepositRequestsFiltersBar>> = {}) {
  const handlers = {
    onChangeStatus: vi.fn(),
    onChangeMethod: vi.fn(),
    onChangeQuery: vi.fn(),
    onChangeDateRange: vi.fn(),
    onClearAll: vi.fn(),
  }

  const props: React.ComponentProps<typeof DepositRequestsFiltersBar> = {
    status: 'PENDING',
    method: '',
    query: '',
    dateRange: {},
    ...handlers,
    ...overrides,
  }

  return { ...render(<DepositRequestsFiltersBar {...props} />), handlers, props }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-03T06:00:00.000Z'))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('DepositRequestsFiltersBar', () => {
  test('offers the four statuses and All as tabs with the pending count, and keeps the search and Method', () => {
    const { handlers, rerender, props } = renderFilters({ pendingCount: 12 })

    const search = screen.getByRole('searchbox', { name: 'Search deposit requests' })
    assert.equal(search.getAttribute('placeholder'), 'UTR, Reference ID...')
    fireEvent.change(search, { target: { value: 'UTR-42' } })
    assert.deepEqual(handlers.onChangeQuery.mock.calls, [['UTR-42']])

    const tabs = within(screen.getByRole('tablist', { name: 'Deposit status' })).getAllByRole('tab')
    assert.deepEqual(tabs.map((tab) => tab.getAttribute('aria-label') ?? tab.textContent), [
      'Pending, 12',
      'Approved',
      'Rejected',
      'Cancelled',
      'All',
    ])
    assert.equal(screen.getByRole('tab', { name: 'Pending, 12' }).getAttribute('aria-controls'), 'deposit-status-panel-PENDING')
    fireEvent.click(screen.getByRole('tab', { name: 'Approved' }))
    fireEvent.click(screen.getByRole('tab', { name: 'All' }))
    assert.deepEqual(handlers.onChangeStatus.mock.calls, [['APPROVED'], ['']])
    assert.ok(screen.queryByRole('combobox', { name: 'Status' }) === null, 'the tabs replace the Status select')

    const method = screen.getByRole('combobox', { name: 'Method' }) as HTMLSelectElement
    assert.deepEqual([...method.options].map((option) => [option.value, option.text]), [
      ['', 'All methods'],
      ['BANK_TRANSFER', 'Bank transfer'],
      ['UPI', 'UPI'],
      ['CRYPTO', 'Crypto (USDT)'],
      ['GATEWAY', 'Payment gateway'],
    ])
    fireEvent.change(method, { target: { value: 'UPI' } })
    fireEvent.change(method, { target: { value: '' } })
    fireEvent.change(method, { target: { value: 'CRYPTO' } })
    assert.deepEqual(handlers.onChangeMethod.mock.calls, [['UPI'], [''], ['CRYPTO']])

    rerender(<DepositRequestsFiltersBar {...props} status="" pendingCount={undefined} />)
    assert.equal(screen.getByRole('tab', { name: 'All' }).getAttribute('aria-selected'), 'true')
    assert.ok(screen.getByRole('tab', { name: 'Pending' }), 'no count until the statistics answer')
  })

  test('counts the search, the method and a period other than the tab\'s own (Pending: all dates, the rest: today), and offers Clear all only then', () => {
    const { handlers, rerender, props } = renderFilters()
    assert.equal(screen.getByRole('status').textContent, '0 filters applied', 'the status tab is not a filter')
    assert.ok(screen.getByRole('button', { name: ALL_TRIGGER }))
    assert.ok(screen.queryByRole('button', { name: 'Clear all' }) === null)

    rerender(<DepositRequestsFiltersBar {...props} dateRange={TODAY} />)
    assert.equal(screen.getByRole('status').textContent, '1 filter applied', 'Today on Pending is a filter')
    rerender(<DepositRequestsFiltersBar {...props} status="APPROVED" dateRange={TODAY} />)
    assert.equal(screen.getByRole('status').textContent, '0 filters applied', 'Today is the other tabs\' own period')

    rerender(
      <DepositRequestsFiltersBar
        {...props}
        status=""
        method="UPI"
        query="reference"
        dateRange={LAST_7_DAYS}
      />,
    )
    assert.equal(screen.getByRole('status').textContent, '3 filters applied')
    assert.ok(screen.getByRole('button', { name: LAST_7_DAYS_TRIGGER }))

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(handlers.onClearAll.mock.calls.length, 1)
    assert.equal(handlers.onChangeStatus.mock.calls.length, 0)
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0)
  })


  // Today and Yesterday are periods this page names, so they arrive as presets and the page's model turns
  // them into days. It has no name for Last week or Last month: those arrive as the days the chip staged
  // (the Monday-to-Sunday week before this one, and the calendar month before this one).
  test.each([
    ['Today', TODAY],
    ['Yesterday', { from: '2026-10-02', to: '2026-10-02' }],
    ['Last week', { from: '2026-09-21', to: '2026-09-27' }],
    ['Last month', { from: '2026-09-01', to: '2026-09-30' }],
  ])('applies the staged %s inclusive calendar range', async (chipLabel, expected) => {
    const { handlers } = renderFilters({ dateRange: LAST_7_DAYS })
    const dialog = await openDates(LAST_7_DAYS_TRIGGER)
    fireEvent.click(quickRange(dialog, chipLabel))

    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0, 'the draft must not leak before Apply')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[expected]])
  })

  test('offers All dates as a quick range, which applies no date filter', async () => {
    const { handlers } = renderFilters({ status: 'APPROVED', dateRange: TODAY })
    const dialog = await openDates(TODAY_TRIGGER)
    fireEvent.click(quickRange(dialog, 'All dates'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[{}]])
  })

  test('opens staged on the range in force, applies a range picked on the calendar and restores the tab\'s own period on Reset', async () => {
    // Last 7 Days is in force. The field has no chip for it, but it was given the days, so the panel opens
    // with that range staged on the calendar and no chip pressed.
    const { handlers } = renderFilters({ status: 'APPROVED', dateRange: LAST_7_DAYS })

    const dialog = await openDates(LAST_7_DAYS_TRIGGER)
    const apply = within(dialog).getByRole('button', { name: 'Apply' })
    assert.ok(within(dialog).getByText('26 Sep 2026 – 03 Oct 2026'), 'the summary states the range in force')
    assert.deepEqual(
      Array.from(dialog.querySelectorAll('[data-day][aria-pressed="true"]'), (day) => (day as HTMLElement).dataset.day),
      ['2026-10-03'],
      'the calendar opens on the month the range ends in, with its end marked',
    )
    assert.ok(dialog.querySelector('[role="group"][aria-label="Quick ranges"] [aria-pressed="true"]') === null, 'no quick range is this one')
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0)

    pickCalendarRange(dialog, '2026-09-08', '2026-09-12')
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0, 'the draft must not leak before Apply')
    fireEvent.click(apply)
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[{ from: '2026-09-08', to: '2026-09-12' }]])
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'Apply closed the popover'))

    handlers.onChangeDateRange.mockClear()
    const reopened = await openDates(LAST_7_DAYS_TRIGGER)
    fireEvent.click(within(reopened).getByRole('button', { name: 'Reset' }))
    assert.deepEqual(handlers.onChangeDateRange.mock.calls, [[TODAY]])
  })

  test('handles missing date endpoints as no date filter and names an applied custom range', () => {
    const { rerender, props } = renderFilters({ status: '', dateRange: { from: '2026-09-01' } })
    assert.ok(screen.getByRole('button', { name: ALL_TRIGGER }))
    assert.equal(screen.getByRole('status').textContent, '1 filter applied', 'All has today as its own period')

    rerender(
      <DepositRequestsFiltersBar
        {...props}
        status=""
        dateRange={{ from: '2026-09-01', to: '2026-09-12' }}
      />,
    )
    assert.ok(screen.getByRole('button', { name: 'Date range: 01 Sep 2026 – 12 Sep 2026, Custom' }))
    assert.equal(screen.getByRole('status').textContent, '1 filter applied')
  })
})
