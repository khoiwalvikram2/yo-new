/**
 * The ledger's date filter is the kit's period field: one "Date range" button in place of the Start date /
 * End date pair. These cases follow what it sends to PlayerWalletLedger: nothing until Apply, a range as
 * its two yyyy-MM-dd days from the first page, and no date bounds once the range is cleared.
 * The clock is pinned to Tuesday 22 Sep 2026 (IST), so "Yesterday" and "Last week" are known days.
 */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/shared/core/authStore'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { pickCalendarRange } from '@/ui/testing/calendarRange'
import { LedgerTab } from './LedgerTab'

vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ formatAmount: (value: number) => `INR ${value.toFixed(2)}` }) }))
vi.mock('@/shared/core/useFormatDate', () => ({ useFormatDate: () => ({ formatDate: (value: string) => value.slice(0, 10), formatTime: () => '10:00' }) }))

type LedgerCall = { playerId: string; filter: Record<string, unknown> }
let calls: LedgerCall[]
const TOTAL = 120

function mount() {
  const seen = calls
  const link = new ApolloLink((operation) => new Observable((observer) => {
    seen.push(structuredClone(operation.variables) as LedgerCall)
    queueMicrotask(() => {
      const { limit, offset } = operation.variables.filter as { limit: number; offset: number }
      const items = Array.from({ length: Math.max(0, Math.min(limit, TOTAL - offset)) }, (_, index) => ({
        __typename: 'WalletLedgerEntry', id: `entry-${offset + index}`, walletType: 'cash', category: 'deposit', direction: 'credit', amount: 100,
        balanceBefore: 0, balanceAfter: 100, description: `Entry ${offset + index}`, referenceType: null, referenceId: null, meta: null, createdAt: '2026-09-10T10:00:00Z',
      }))
      observer.next({ data: { playerWalletLedger: { __typename: 'WalletLedgerResult', items, total: TOTAL, hasMore: offset + limit < TOTAL } } })
      observer.complete()
    })
  }))
  // network-only: every change of the filter is a request, so the last call is always the filter in force
  // (cache-first would answer a filter it has seen before without one).
  return render(
    <MockedProvider cache={new InMemoryCache()} link={link} defaultOptions={{ watchQuery: { fetchPolicy: 'network-only' } }}>
      <MemoryRouter><LedgerTab playerId="player-1" /></MemoryRouter>
    </MockedProvider>,
  )
}

const lastFilter = () => calls.at(-1)?.filter ?? {}
const dates = () => ({ dateFrom: lastFilter().dateFrom, dateTo: lastFilter().dateTo })
const NO_DATES = { dateFrom: undefined, dateTo: undefined }

/** Opens the period field from its button and returns the popover. */
async function openDates() {
  fireEvent.click(screen.getByRole('button', { name: /^Date range:/ }))
  return screen.findByRole('dialog', { name: 'Date range' })
}
async function datesClosed() {
  await waitFor(() => assert.ok(screen.queryByRole('dialog', { name: 'Date range' }) === null, 'the date popover closed'))
}
/** Stages one of the quick ranges and applies it. */
async function applyChip(name: string) {
  const dialog = await openDates()
  fireEvent.click(within(within(dialog).getByRole('group', { name: 'Quick ranges' })).getByRole('button', { name }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
  await datesClosed()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-09-22T08:00:00Z'))
  calls = []
  useAuthStore.setState({ user: { id: 'operator1', name: 'Preview Operator' }, agent: undefined, roles: [], permissions: [{ domain: 'players.ledger', actions: ['view'] }] })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

test('opens on All dates with no date bounds, and one field replaces the Start date / End date pair', async () => {
  mount(); await screen.findByText('Entry 0')
  assert.deepEqual(calls[0], { playerId: 'player-1', filter: { walletType: 'cash', category: undefined, categories: undefined, direction: undefined, includeAdjustmentDirection: undefined, dateFrom: undefined, dateTo: undefined, limit: 50, offset: 0 } })
  assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))
  assert.ok(screen.queryByLabelText('Start date') === null, 'no separate start field')
  assert.ok(screen.queryByLabelText('End date') === null, 'no separate end field')
  assert.equal(screen.getByRole('status').textContent, '0 filters applied')
})

test('a range picked on the calendar reaches the query as its two days, only on Apply, and from the first page', async () => {
  mount(); await screen.findByText('Entry 0')
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => assert.equal(lastFilter().offset, 50))

  const dialog = await openDates()
  pickCalendarRange(dialog, '2026-09-01', '2026-09-15')
  assert.ok(within(dialog).getByText('01 Sep 2026 – 15 Sep 2026'))
  assert.deepEqual(dates(), NO_DATES, 'the staged range is not queried before Apply')

  fireEvent.click(within(dialog).getByRole('button', { name: 'Apply' }))
  await waitFor(() => assert.deepEqual(dates(), { dateFrom: '2026-09-01', dateTo: '2026-09-15' }))
  assert.equal(lastFilter().offset, 0, 'a new range starts from the first page')
  assert.equal(lastFilter().walletType, 'cash')
  await datesClosed()
  assert.ok(screen.getByRole('button', { name: 'Date range: 01 Sep 2026 – 15 Sep 2026, Custom' }))
  assert.equal(screen.getByRole('status').textContent, '1 filter applied')
})

test('a quick range is sent as its days: the ledger has no named periods', async () => {
  mount(); await screen.findByText('Entry 0')
  await applyChip('Yesterday')
  await waitFor(() => assert.deepEqual(dates(), { dateFrom: '2026-09-21', dateTo: '2026-09-21' }))
  // Last week is the Monday-to-Sunday week before the one today is in.
  await applyChip('Last week')
  await waitFor(() => assert.deepEqual(dates(), { dateFrom: '2026-09-14', dateTo: '2026-09-20' }))
  assert.ok(screen.getByRole('button', { name: 'Date range: 14 Sep 2026 – 20 Sep 2026, Last week' }))
})

test('All dates, Reset and Clear all each remove the range and go back to the first page', async () => {
  mount(); await screen.findByText('Entry 0')

  await applyChip('Yesterday')
  await waitFor(() => assert.equal(dates().dateFrom, '2026-09-21'))
  await applyChip('All dates')
  await waitFor(() => assert.deepEqual(dates(), NO_DATES))
  assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))

  await applyChip('Last week')
  await waitFor(() => assert.equal(dates().dateFrom, '2026-09-14'))
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => assert.equal(lastFilter().offset, 50))
  fireEvent.click(within(await openDates()).getByRole('button', { name: 'Reset' }))
  await waitFor(() => assert.deepEqual(dates(), NO_DATES))
  assert.equal(lastFilter().offset, 0)
  await datesClosed()

  await applyChip('Yesterday')
  await waitFor(() => assert.equal(dates().dateFrom, '2026-09-21'))
  fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
  await waitFor(() => assert.deepEqual(dates(), NO_DATES))
  assert.ok(screen.getByRole('button', { name: 'Date range: All dates' }))
  assert.equal(screen.getByRole('status').textContent, '0 filters applied')
})

// A whitelabel's switched-off modules (owner 2026-12-10): no wallet or category of them to pick.
test('with casino, bonuses and referrals off the ledger offers no wallet switch and no casino, bonus or referral category', async () => {
  useModuleAccessStore.getState().setModulesOff(['casino', 'bonuses', 'referrals'])
  try {
    mount(); await waitFor(() => assert.ok(calls.length > 0))
    assert.ok(screen.queryByRole('group', { name: 'Ledger wallet' }) === null, 'no wallet switch with only cash left')
    const options = [...(screen.getByRole('combobox', { name: 'Category' }) as HTMLSelectElement).options].map((option) => option.text)
    assert.ok(options.includes('Sports Bet'), options.join(','))
    for (const gone of ['Casino Bet', 'Bonus Activation', 'Referral Earning', 'Crypto Deposit Bonus']) assert.ok(!options.includes(gone), gone)
  } finally { useModuleAccessStore.getState().setModulesOff([]) }
})
