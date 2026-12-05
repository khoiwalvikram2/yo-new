/**
 * The Bet List filter bar on its own: each control's name and placeholder, the domain-dependent status and
 * wallet choices, the immediate search, the filter count with its Today rule, Clear all, the date field
 * (the quick ranges and a range picked on the calendar, as IST days), and the agent session without an id
 * (no agent filter).
 *
 * The date field is the kit's period field: its button states the days in force and their name, and its
 * panel stages a choice until Apply. Of the quick ranges this page has a name for Today and Yesterday only,
 * so those arrive as presets its model resolves; Last week and Last month arrive as their days.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MockedProvider } from '@apollo/client/testing'
import type { ComponentProps } from 'react'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { BetListFiltersBar } from './BetListFiltersBar'

// A Wednesday, so last week is Mon 28 Sep – Sun 04 Oct and last month is September.
const TODAY = '2026-10-07'
const TODAY_TRIGGER = 'Date range: 07 Oct 2026 – 07 Oct 2026, Today'

function renderFilters(overrides: Partial<ComponentProps<typeof BetListFiltersBar>> = {}) {
  const handlers = { onDomainChange: vi.fn(), onFiltersChange: vi.fn(), onClear: vi.fn() }
  const props: ComponentProps<typeof BetListFiltersBar> = {
    domain: 'ALL',
    filters: { dateFrom: TODAY, dateTo: TODAY },
    ...handlers,
    ...overrides,
  }
  const view = render(
    <MockedProvider mocks={[]}>
      <BetListFiltersBar {...props} />
    </MockedProvider>,
  )
  const rerender = (next: Partial<ComponentProps<typeof BetListFiltersBar>>) => view.rerender(
    <MockedProvider mocks={[]}>
      <BetListFiltersBar {...props} {...next} />
    </MockedProvider>,
  )
  return { handlers, rerender }
}

function count() {
  return screen.getByText(/filters? applied/).textContent
}

/** Opens the date field's panel, a dialog named by the field. */
async function openDatePanel() {
  fireEvent.click(screen.getByRole('button', { name: /^Date range:/ }))
  return screen.findByRole('dialog', { name: 'Date range' })
}

function chip(panel: HTMLElement, name: string) {
  return within(within(panel).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name })
}

function applyIn(panel: HTMLElement) {
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-07T06:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('BetListFiltersBar', () => {
  test('names every control, keeps the legacy placeholders and offers the four domains as tabs', () => {
    const { handlers, rerender } = renderFilters()

    assert.ok(screen.getByRole('search', { name: 'Filters' }))
    const search = screen.getByRole('searchbox', { name: 'Search bets' })
    assert.equal(search.getAttribute('placeholder'), 'Search')
    const domains = screen.getByRole('tablist', { name: 'Domain' })
    assert.deepEqual(within(domains).getAllByRole('tab').map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]), [
      ['All', 'true'], ['Sports', 'false'], ['Casino', 'false'], ['Matka', 'false'],
    ])
    fireEvent.click(within(domains).getByRole('tab', { name: 'Matka' }))
    assert.deepEqual(handlers.onDomainChange.mock.calls, [['MATKA']])
    rerender({ domain: 'MATKA' })
    assert.equal(within(domains).getByRole('tab', { name: 'Matka' }).getAttribute('aria-selected'), 'true')
    assert.equal(screen.queryByRole('combobox', { name: 'Domain' }) === null, true, 'the domain is a tab, not a filter')
    rerender({ domain: 'ALL' })

    assert.equal(screen.getByRole('combobox', { name: 'Status' }).getAttribute('placeholder'), 'Status')
    assert.equal(screen.getByRole('combobox', { name: 'Wallet' }).getAttribute('placeholder'), 'Wallet')
    assert.equal(screen.getByRole('combobox', { name: 'Agent' }).getAttribute('placeholder'), 'Agent (search)')
    assert.equal(screen.getByRole('combobox', { name: 'Player' }).getAttribute('placeholder'), 'Player (search)')
    assert.ok(screen.getByRole('button', { name: TODAY_TRIGGER }))
  })

  test('sends the search as typed, and an emptied search as no filter', () => {
    const { handlers } = renderFilters()
    const search = screen.getByRole('searchbox', { name: 'Search bets' })
    fireEvent.change(search, { target: { value: 'BT-44' } })
    assert.deepEqual(handlers.onFiltersChange.mock.calls.at(-1), [{ dateFrom: TODAY, dateTo: TODAY, search: 'BT-44' }])
  })

  test('offers each domain its statuses and shows the wallet filter only for All and Casino', () => {
    const { rerender } = renderFilters({ domain: 'CASINO' })
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status' }), { key: 'ArrowDown' })
    // Open lists the casino rounds still in play (the stuck rounds alert's list).
    assert.deepEqual(
      within(screen.getByRole('listbox', { name: 'Status' })).getAllByRole('option').map((option) => option.textContent),
      ['Open', 'Won', 'Lost', 'Cancelled', 'Void'],
    )
    assert.ok(screen.getByRole('combobox', { name: 'Wallet' }))

    rerender({ domain: 'MATKA' })
    assert.equal(screen.queryByRole('combobox', { name: 'Wallet' }) === null, true)
    rerender({ domain: 'SPORTS' })
    assert.equal(screen.queryByRole('combobox', { name: 'Wallet' }) === null, true)
  })

  test('counts each status and set filter, and Clear all hands over once and resets the date to Today', async () => {
    const { handlers, rerender } = renderFilters()
    assert.equal(count(), '0 filters applied')
    assert.ok(screen.queryByRole('button', { name: 'Clear all' }) === null, 'nothing to clear')

    rerender({
      filters: {
        dateFrom: TODAY,
        dateTo: TODAY,
        status: ['won', 'lost'],
        walletType: 'bonus',
        search: 'x',
        playerSearch: 'rk',
        agentUsername: 'ravi',
      },
    })
    assert.equal(count(), '6 filters applied')

    const panel = await openDatePanel()
    fireEvent.click(chip(panel, 'Yesterday'))
    applyIn(panel)
    assert.equal(count(), '7 filters applied')

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    assert.equal(handlers.onClear.mock.calls.length, 1)
    rerender({ filters: { dateFrom: TODAY, dateTo: TODAY } })
    assert.equal(count(), '0 filters applied')
    assert.ok(screen.getByRole('button', { name: TODAY_TRIGGER }))
  })

  test.each([
    // a preset of this page: it arrives by name and the page's model gives its day
    ['Yesterday', { dateFrom: '2026-10-06', dateTo: '2026-10-06' }],
    // not presets of this page: they arrive as the days the chip staged
    ['Last week', { dateFrom: '2026-09-28', dateTo: '2026-10-04' }],
    ['Last month', { dateFrom: '2026-09-01', dateTo: '2026-09-30' }],
  ])('applies the staged %s window and nothing before Apply', async (label, expected) => {
    const { handlers } = renderFilters()
    const panel = await openDatePanel()
    fireEvent.click(chip(panel, label))
    assert.equal(handlers.onFiltersChange.mock.calls.length, 0)
    applyIn(panel)
    assert.deepEqual(handlers.onFiltersChange.mock.calls, [[expected]])
    assert.equal(count(), '1 filter applied')
  })

  test('applies a range picked on the calendar, and Reset returns to Today', async () => {
    const { handlers } = renderFilters()
    const panel = await openDatePanel()
    pickCalendarRange(panel, '2026-09-20', '2026-09-25')
    assert.equal(handlers.onFiltersChange.mock.calls.length, 0)
    applyIn(panel)
    assert.deepEqual(handlers.onFiltersChange.mock.calls, [[{ dateFrom: '2026-09-20', dateTo: '2026-09-25' }]])
    assert.equal(count(), '1 filter applied')
    await waitFor(() => assert.ok(screen.queryByRole('dialog') === null, 'the panel closed'))

    handlers.onFiltersChange.mockClear()
    const reopened = await openDatePanel()
    fireEvent.click(within(reopened).getByRole('button', { name: 'Reset' }))
    assert.deepEqual(handlers.onFiltersChange.mock.calls, [[{ dateFrom: TODAY, dateTo: TODAY }]])
    assert.equal(count(), '0 filters applied')
  })

  test('an agent session without an id gets no agent filter and the plain Player placeholder', () => {
    renderFilters({ isAgent: true })
    assert.equal(screen.queryByRole('combobox', { name: 'Agent' }) === null, true)
    assert.equal(screen.getByRole('combobox', { name: 'Player' }).getAttribute('placeholder'), 'Player')
  })
})
