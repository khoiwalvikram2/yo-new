/**
 * The analytics drawer against a mocked GraphQL server: the provider and vendor queries with the IST range
 * they send, the quick ranges and a calendar range through the kit period field (and Reset), the
 * provider and vendor figures (computed from the data, with none of the legacy fixed badges), the vendor
 * breakdown, the empty and loading states, the titles, and the range surviving a close and reopen.
 * The field's chips are the same on every page (Today, Yesterday, Last week, Last month); the drawer's own
 * 7D and 30D presets are not among them, so every range applied here reaches it as custom days.
 */
import { beforeEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, Observable, type FetchResult, type Operation } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { istDayEnd, istDayStart, istToday } from '@/ui/components/istDate'
import { formatDayRange, standardRangeDays } from '@/ui/components/rangePresets'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { addDays, type AnalyticsMode } from '../providersPageModel'
import { AnalyticsDrawer } from './AnalyticsDrawer'

/** The legacy badges were fixed numbers shown whatever the data: none of them may be on screen. */
function assertNoFixedBadges(dialog: HTMLElement) {
  for (const figure of ['12.5%', '8.3%', '15.2%', '10.8%']) {
    assert.equal(within(dialog).queryByText((_, element) => !!element?.textContent?.includes(figure) && element.children.length === 0), null, figure)
  }
}

interface ServerCall {
  operationName: string
  variables: Record<string, unknown>
}

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    formatAmount: (amount: number) => `INR ${Number(amount).toFixed(2)}`,
    convertFromWhitelabelCurrency: (amount: number) => amount,
  }),
}))

let server: {
  calls: ServerCall[]
  totalGGR: number
  breakdown: Array<Record<string, unknown>>
  vendor: { ggr: number; shareAmount: number; transactionCount: number; totalStake: number }
}

function handle(operation: Operation): FetchResult {
  const variables = operation.variables as Record<string, unknown>
  switch (operation.operationName) {
    case 'ProviderAnalytics':
      return {
        data: {
          providerAnalytics: {
            __typename: 'ProviderAnalytics',
            providerId: variables.providerId,
            totalGGR: server.totalGGR,
            vendorBreakdown: server.breakdown.map((v) => ({ __typename: 'VendorBreakdown', ...v })),
          },
        },
      }
    case 'VendorAnalytics':
      return {
        data: {
          vendorAnalytics: {
            __typename: 'VendorAnalytics',
            vendorId: variables.vendorId,
            vendorName: 'Evolution',
            ...server.vendor,
          },
        },
      }
    default:
      throw new Error(`unexpected operation ${operation.operationName}`)
  }
}

function serverLink() {
  return new ApolloLink((operation) => new Observable<FetchResult>((observer) => {
    server.calls.push({ operationName: operation.operationName, variables: { ...operation.variables } })
    Promise.resolve()
      .then(() => handle(operation))
      .then(
        (result) => {
          observer.next(result)
          observer.complete()
        },
        (error: unknown) => observer.error(error),
      )
  }))
}

function lastSent(operationName: string) {
  return server.calls.filter((call) => call.operationName === operationName).at(-1)?.variables
}

const PROVIDER_MODE: AnalyticsMode = { type: 'provider', providerId: 'p1', title: 'Analytics • QTech' }
const VENDOR_MODE: AnalyticsMode = { type: 'vendor', providerId: 'p1', vendorId: 'v1', title: 'Analytics • Evolution' }

function drawer(mode: AnalyticsMode | null, open = true, onClose = vi.fn()) {
  return <AnalyticsDrawer open={open} onClose={onClose} mode={mode} />
}

function renderDrawer(mode: AnalyticsMode | null, onClose = vi.fn()) {
  const link = serverLink()
  const view = render(<MockedProvider link={link}>{drawer(mode, true, onClose)}</MockedProvider>)
  return {
    ...view,
    reopen: (open: boolean) => view.rerender(<MockedProvider link={link}>{drawer(mode, open, onClose)}</MockedProvider>),
  }
}

const today = () => istToday()

function rangeTrigger(): HTMLElement {
  return screen.getByRole('button', { name: /^Date Range: / })
}

/** What the period button says: the days in force, then the name they go by. */
const rangeName = () => rangeTrigger().getAttribute('aria-label')
const named = (from: string, to: string, name: string) => `Date Range: ${formatDayRange(from, to)}, ${name}`

/** Opens the period popover (quick ranges, a month calendar, Apply) and returns it. */
async function openRange(): Promise<HTMLElement> {
  fireEvent.click(rangeTrigger())
  return screen.findByRole('dialog', { name: 'Date Range' })
}

/** Stages one of the quick ranges in the open popover, then applies it. */
function applyQuickRange(panel: HTMLElement, name: string) {
  fireEvent.click(within(within(panel).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name }))
  fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
}

/** The figure rows: label, sub and value as their text. */
function figureRows(): string[] {
  const dialog = screen.getByRole('dialog')
  const list = dialog.querySelector('ul')
  assert.ok(list)
  return [...list.querySelectorAll('li')].map((li) => li.textContent ?? '')
}

beforeEach(() => {
  server = {
    calls: [],
    totalGGR: 1500,
    breakdown: [
      { vendorId: 'v1', vendorName: 'Evolution', ggr: 1000, shareAmount: 100, transactionCount: 8 },
      { vendorId: 'v2', vendorName: 'Ezugi', ggr: 500, shareAmount: 50, transactionCount: 4 },
    ],
    vendor: { ggr: 1000, shareAmount: 100, transactionCount: 8, totalStake: 4000 },
  }
})

describe('AnalyticsDrawer', () => {
  test('without a mode it asks for a provider or vendor and queries nothing', async () => {
    const onClose = vi.fn()
    renderDrawer(null, onClose)

    assert.ok(screen.getByRole('dialog', { name: 'Provider Analytics' }))
    assert.ok(screen.getByText('Select a provider or vendor to view analytics'))
    assert.equal(rangeName(), named(today(), today(), 'Today'))
    assert.ok(screen.getByText('View real-time performance metrics and analytics'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    assert.equal(server.calls.length, 0)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    assert.equal(onClose.mock.calls.length, 1)
  })

  test('a provider: today in IST, the headline figures with no fixed badge, and the vendor breakdown', async () => {
    renderDrawer(PROVIDER_MODE)

    assert.ok(screen.getByRole('dialog', { name: 'Analytics • QTech' }))
    assert.ok(screen.getByText('Loading analytics...'))
    await screen.findByText('Total GGR')
    assert.deepEqual(lastSent('ProviderAnalytics'), {
      providerId: 'p1',
      start: istDayStart(today()),
      end: istDayEnd(today()),
    })

    const dialog = screen.getByRole('dialog')
    for (const text of ['INR 1500.00', 'Gross Gaming Revenue', 'Total Share Amount', 'INR 150.00', 'Your commission']) {
      assert.ok(within(dialog).getByText(text), text)
    }
    assertNoFixedBadges(dialog)
    assert.deepEqual(figureRows(), [
      'Active Vendorswith bets in range2',
      'Transactionsin range12',
      'Avg/Vendorper vendorINR 750.00',
    ])

    assert.ok(screen.getByRole('heading', { level: 3, name: 'Vendor Performance Breakdown' }))
    const evolution = screen.getByText('Evolution').closest('li') as HTMLElement
    assert.ok(within(evolution).getByText('8 transactions'))
    assert.ok(within(evolution).getByText('Up'))
    assert.ok(within(evolution).getByText('Contribution'))
    assert.ok(within(evolution).getByText('66.7%'))
    assert.deepEqual([...evolution.querySelectorAll('dd')].map((dd) => dd.textContent), ['INR 1000.00', 'INR 100.00'])
  })

  test('a provider with a negative total: every vendor that took bets is active, each with its signed share', async () => {
    // September's shape: the house lost overall, and the share of that negative total read 0.0% for every vendor
    // while "Active Vendors" counted only the vendors with a positive GGR.
    server.totalGGR = -400
    server.breakdown = [
      { vendorId: 'v1', vendorName: 'Evolution', ggr: 300, shareAmount: 30, transactionCount: 8 },
      { vendorId: 'v2', vendorName: 'Ezugi', ggr: -700, shareAmount: 0, transactionCount: 4 },
    ]
    renderDrawer(PROVIDER_MODE)
    await screen.findByText('Total GGR')

    assert.equal(figureRows()[0], 'Active Vendorswith bets in range2')
    const evolution = screen.getByText('Evolution').closest('li') as HTMLElement
    const ezugi = screen.getByText('Ezugi').closest('li') as HTMLElement
    assert.ok(within(evolution).getByText('30.0%'), 'out of the 1,000 moved, Evolution won the house 300')
    assert.ok(within(ezugi).getByText('-70.0%'), 'and Ezugi lost it 700')
  })

  test('the quick ranges and a calendar range change the instants sent; Reset returns to today', async () => {
    renderDrawer(PROVIDER_MODE)
    await screen.findByText('Total GGR')

    // The drawer's own presets ('1', '7', '30') are not names the chips go by, so each chip arrives as a
    // custom range of its days, and the trigger states the days alone.
    const yesterday = addDays(today(), -1)
    applyQuickRange(await openRange(), 'Yesterday')
    await waitFor(() =>
      assert.deepEqual(lastSent('ProviderAnalytics'), {
        providerId: 'p1',
        start: istDayStart(yesterday),
        end: istDayEnd(yesterday),
      }),
    )
    assert.equal(rangeName(), named(yesterday, yesterday, 'Yesterday'))

    const lastWeek = standardRangeDays('lastWeek', today())
    assert.equal(addDays(lastWeek.from, 6), lastWeek.to, 'a whole week')
    applyQuickRange(await openRange(), 'Last week')
    await waitFor(() =>
      assert.deepEqual(lastSent('ProviderAnalytics'), {
        providerId: 'p1',
        start: istDayStart(lastWeek.from),
        end: istDayEnd(lastWeek.to),
      }),
    )
    assert.equal(rangeName(), named(lastWeek.from, lastWeek.to, 'Last week'))

    const lastMonth = standardRangeDays('lastMonth', today())
    applyQuickRange(await openRange(), 'Last month')
    await waitFor(() =>
      assert.deepEqual(lastSent('ProviderAnalytics'), {
        providerId: 'p1',
        start: istDayStart(lastMonth.from),
        end: istDayEnd(lastMonth.to),
      }),
    )

    const panel = await openRange()
    pickCalendarRange(panel, '2026-09-01', '2026-09-15')
    fireEvent.click(within(panel).getByRole('button', { name: 'Apply' }))
    await waitFor(() =>
      assert.deepEqual(lastSent('ProviderAnalytics'), {
        providerId: 'p1',
        start: '2026-08-31T18:30:00.000Z',
        end: '2026-09-15T18:29:59.999Z',
      }),
    )
    assert.equal(rangeName(), 'Date Range: 01 Sep 2026 – 15 Sep 2026, Custom')

    fireEvent.click(within(await openRange()).getByRole('button', { name: 'Reset' }))
    await waitFor(() => assert.equal(rangeName(), named(today(), today(), 'Today')))
    await waitFor(() =>
      assert.deepEqual(lastSent('ProviderAnalytics'), {
        providerId: 'p1',
        start: istDayStart(today()),
        end: istDayEnd(today()),
      }),
    )
  })

  test('the range survives closing and reopening the drawer', async () => {
    const view = renderDrawer(PROVIDER_MODE)
    await screen.findByText('Total GGR')
    const lastWeek = standardRangeDays('lastWeek', today())
    const label = named(lastWeek.from, lastWeek.to, 'Last week')
    applyQuickRange(await openRange(), 'Last week')
    await waitFor(() => assert.equal(rangeName(), label))

    view.reopen(false)
    assert.ok(screen.queryByRole('dialog') === null, 'the drawer closed')
    view.reopen(true)
    await screen.findByRole('dialog', { name: 'Analytics • QTech' })
    assert.equal(rangeName(), label)
  })

  test('a provider with no vendor data says so', async () => {
    server.breakdown = []
    renderDrawer(PROVIDER_MODE)
    assert.ok(await screen.findByText('No vendor data available'))
    assert.deepEqual(figureRows(), [
      'Active Vendorswith bets in range0',
      'Transactionsin range0',
      'Avg/Vendorper vendorINR 0.00',
    ])
  })

  test('a vendor: its query, the figures with no fixed badge, the average stake, and the tracking note', async () => {
    renderDrawer(VENDOR_MODE)
    assert.ok(screen.getByRole('dialog', { name: 'Analytics • Evolution' }))
    await screen.findByText('Your Share')
    assert.deepEqual(lastSent('VendorAnalytics'), {
      providerId: 'p1',
      vendorId: 'v1',
      start: istDayStart(today()),
      end: istDayEnd(today()),
    })
    const dialog = screen.getByRole('dialog')
    for (const text of ['GGR', 'INR 1000.00', 'INR 100.00', 'Commission amount']) {
      assert.ok(within(dialog).getByText(text), text)
    }
    assertNoFixedBadges(dialog)
    // 4,000 staked over 8 bets; the legacy figure was |GGR| / bets (125.00), which is no average bet.
    assert.deepEqual(figureRows(), [
      'Transactionsin range8',
      'Avg Betstake per betINR 500.00',
      'Playersdistinct players not tracked—',
    ])
    assert.ok(screen.getByRole('heading', { level: 3, name: 'Performance Details' }))
    assert.ok(screen.getByText('Win rate, retention and uptime require additional tracking; show when available.'))
  })

  test('a vendor with nothing today shows no badge, no average and 0 players', async () => {
    server.vendor = { ggr: 0, shareAmount: 0, transactionCount: 0, totalStake: 0 }
    renderDrawer({ type: 'vendor', providerId: 'p1', vendorId: 'v1' })
    assert.ok(screen.getByRole('dialog', { name: 'Vendor Analytics' }))
    await screen.findByText('Your Share')
    assertNoFixedBadges(screen.getByRole('dialog'))
    assert.deepEqual(figureRows(), [
      'Transactionsin range0',
      'Avg Betstake per bet—',
      'Playersdistinct players not tracked0',
    ])
  })
})
