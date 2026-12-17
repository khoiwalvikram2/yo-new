import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { DepositRequestsFiltersBar } from './DepositRequestsFiltersBar'
import type { DepositDateRange } from '../depositRequestsModel'

// The clock below is pinned to Saturday 3 Oct 2026 (IST), for the page's model and the field alike.
const TODAY: DepositDateRange = { from: '2026-10-03', to: '2026-10-03' }
const TODAY_TRIGGER = 'Date range: 03 Oct 2026 – 03 Oct 2026, Today'
// The model's own window: today and the seven days before it.
const LAST_7_DAYS: DepositDateRange = { from: '2026-09-26', to: '2026-10-03' }
// The page reads the preset off the range it holds, so the field states the days and the page's name for them.
const LAST_7_DAYS_TRIGGER = 'Date range: 26 Sep 2026 – 03 Oct 2026, Last 7 Days'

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
    dateRange: TODAY,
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
  test('preserves the controlled search, status and method options and callbacks', () => {
    const { handlers } = renderFilters()

    const search = screen.getByRole('searchbox', { name: 'Search deposit requests' })
    assert.equal(search.getAttribute('placeholder'), 'UTR, Reference ID...')
    fireEvent.change(search, { target: { value: 'UTR-42' } })
    assert.deepEqual(handlers.onChangeQuery.mock.calls, [['UTR-42']])

    const status = screen.getByRole('combobox', { name: 'Status' }) as HTMLSelectElement
    assert.deepEqual([...status.options].map((option) => [option.value, option.text]), [
      ['', 'All Status'],
      ['PENDING', 'Pending'],
      ['APPROVED', 'Approved'],
      ['REJECTED', 'Rejected'],
      ['CANCELLED', 'Cancelled'],
    ])
    fireEvent.change(status, { target: { value: 'APPROVED' } })
    fireEvent.change(status, { target: { value: '' } })
    assert.deepEqual(handlers.onChangeStatus.mock.calls, [['APPROVED'], ['']])

    const method = screen.getByRole('combobox', { name: 'Method' }) as HTMLSelectElement
    assert.deepEqual([...method.options].map((option) => [option.value, option.text]), [
      ['', 'All Methods'],
      ['BANK_TRANSFER', 'Bank Transfer'],
      ['UPI', 'UPI'],
      ['CRYPTO', 'Crypto (USDT)'],
      ['GATEWAY', 'Payment Gateway'],
    ])
    fireEvent.change(method, { target: { value: 'UPI' } })
    fireEvent.change(method, { target: { value: '' } })
    fireEvent.change(method, { target: { value: 'CRYPTO' } })
    assert.deepEqual(handlers.onChangeMethod.mock.calls, [['UPI'], [''], ['CRYPTO']])
  })

  test('counts Pending as the initial filter, treats Today as the default and delegates Clear all once', () => {
    const { handlers, rerender, props } = renderFilters()
    assert.equal(screen.getByRole('status').textContent, '1 filter applied')
    assert.ok(screen.getByRole('button', { name: TODAY_TRIGGER }))

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(handlers.onClearAll.mock.calls.length, 1)
    assert.equal(handlers.onChangeStatus.mock.calls.length, 0)
    assert.equal(handlers.onChangeDateRange.mock.calls.length, 0)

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

  test('opens staged on the range in force, applies a range picked on the calendar and restores Today on Reset', async () => {
    // Last 7 Days is in force. The field has no chip for it, but it was given the days, so the panel opens
    // with that range staged on the calendar and no chip pressed.
    const { handlers } = renderFilters({ dateRange: LAST_7_DAYS })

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

  test('handles missing date endpoints as the Today default and names an applied custom range', () => {
    const { rerender, props } = renderFilters({ status: '', dateRange: { from: '2026-09-01' } })
    assert.ok(screen.getByRole('button', { name: TODAY_TRIGGER }))
    assert.equal(screen.getByRole('status').textContent, '0 filters applied')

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
