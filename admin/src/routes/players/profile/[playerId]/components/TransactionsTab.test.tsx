/**
 * The profile's Transactions tab: its Type filter offers a credit player's chip moves only while agents, which own
 * the chips, are on for the whitelabel (owner 2026-12-10: an off module shows nowhere).
 */
import assert from 'node:assert/strict'
import { afterEach, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApolloLink, InMemoryCache, Observable } from '@apollo/client'
import { MockedProvider } from '@apollo/client/testing'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { TransactionsTab } from './TransactionsTab'

vi.mock('@/shared/core/CurrencyContext', () => ({ useCurrency: () => ({ formatAmount: (value: number, currency = 'INR') => `${currency} ${value.toFixed(2)}` }) }))

afterEach(() => { useModuleAccessStore.getState().setModulesOff([]) })

function page() {
  const link = new ApolloLink(() => new Observable((observer) => {
    queueMicrotask(() => {
      observer.next({ data: { playerTransactions: { __typename: 'PlayerTransactionsPage', items: [], total: 0, hasMore: false } } })
      observer.complete()
    })
  }))
  return render(<MockedProvider cache={new InMemoryCache()} link={link}><TransactionsTab playerId="p1" dateRange="all_time" dateFrom={null} dateTo={null} /></MockedProvider>)
}

const typeOptions = () => [...(screen.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement).options].map((option) => option.text)

test('with agents on the Type filter offers chip deposits and withdrawals', () => {
  page()
  const options = typeOptions()
  for (const label of ['Chip Deposit', 'Chip Withdrawal']) assert.ok(options.includes(label), `${label} offered: ${options.join(', ')}`)
})

test('with agents off the Type filter has no chip options, and every other type stays', () => {
  useModuleAccessStore.getState().setModulesOff(['agents'])
  page()
  assert.deepEqual(typeOptions(), [
    'All Types', 'All Deposits', 'All Withdrawals', 'Deposit', 'Manual Deposit', 'Withdrawal', 'Manual Withdrawal', 'Transfer', 'Adjustment',
    'Bonus Win Forfeited',
  ])
})

test('with bonuses off the Type filter has no Bonus Win Forfeited option', () => {
  useModuleAccessStore.getState().setModulesOff(['bonuses'])
  page()
  assert.ok(!typeOptions().includes('Bonus Win Forfeited'), typeOptions().join(', '))
})

test('a forfeited bonus win (meta.type bonus_win_forfeited) shows as Bonus Win Forfeited', async () => {
  const link = new ApolloLink(() => new Observable((observer) => {
    queueMicrotask(() => {
      observer.next({ data: { playerTransactions: { __typename: 'PlayerTransactionsPage', items: [{ ...row('ledger_9', 'bonus_win_forfeited', 'Matka'), reference: 'matka:bet-1' }], total: 1, hasMore: false } } })
      observer.complete()
    })
  }))
  render(<MockedProvider cache={new InMemoryCache()} link={link}><TransactionsTab playerId="p1" dateRange="all_time" dateFrom={null} dateTo={null} /></MockedProvider>)
  await screen.findByText('matka:bet-1')
  assert.ok(screen.queryByText('Bonus Win Forfeited', { selector: 'td *, td' }) !== null, 'the row is not labelled Bonus Win Forfeited')
})

/* Old data of an off module is hidden (owner 2026-12-10): with agents off no chip row shows, even one an older
   server still sends or a page cached before the switch, and a chip type picked before the switch reads All Types. */
const row = (id: string, type: string, method: string) => ({
  __typename: 'PlayerTransaction', id, type, method, amount: 100, fees: 0, netAmount: 100, status: 'completed', reference: `ref-${id}`,
  provider: null, currency: 'INR', createdAt: '2026-12-01T10:00:00.000Z', metadata: null, balanceBefore: 0, balanceAfter: 100,
})
const ROWS = [row('ledger_1', 'chip_deposit', 'Chip deposit'), row('ledger_2', 'chip_withdrawal', 'Chip withdrawal'), row('deposit_3', 'deposit', 'UPI')]
let sentTypes: (string | undefined)[] = []

function pageWithRows() {
  sentTypes = []
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const type = (operation.variables.filter as { type?: string } | undefined)?.type
    sentTypes.push(type)
    // Answered as the server filters: a type asks for its own rows only.
    const items = type ? ROWS.filter((r) => r.type === type) : ROWS
    queueMicrotask(() => {
      observer.next({ data: { playerTransactions: { __typename: 'PlayerTransactionsPage', items, total: items.length, hasMore: false } } })
      observer.complete()
    })
  }))
  return render(<MockedProvider cache={new InMemoryCache()} link={link}><TransactionsTab playerId="p1" dateRange="all_time" dateFrom={null} dateTo={null} /></MockedProvider>)
}

test('with agents on chip rows show with their labels', async () => {
  pageWithRows()
  await screen.findByText('ref-deposit_3')
  assert.ok(screen.queryByText('Chip Deposit', { selector: 'td *, td' }) !== null, 'a chip deposit row')
  assert.ok(screen.queryByText('ref-ledger_2') !== null, 'a chip withdrawal row')
})

test('with agents off no chip row shows, and the other rows stay', async () => {
  useModuleAccessStore.getState().setModulesOff(['agents'])
  pageWithRows()
  await screen.findByText('ref-deposit_3')
  assert.ok(screen.queryByText('ref-ledger_1') === null, 'a chip deposit row is shown while agents are off')
  assert.ok(screen.queryByText('ref-ledger_2') === null, 'a chip withdrawal row is shown while agents are off')
  assert.ok(screen.queryByText('Chip Deposit', { selector: 'td *, td' }) === null, 'a chip label is shown while agents are off')
})

test('a chip type picked before agents went off reads All Types and is not sent', async () => {
  pageWithRows()
  await screen.findByText('ref-deposit_3')
  fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: 'chip_deposit' } })
  await waitFor(() => assert.ok(sentTypes.includes('chip_deposit'), 'the chip type was not sent while agents are on'))
  await waitFor(() => assert.ok(screen.queryByText('ref-deposit_3') === null, 'the chip filter did not apply'))
  act(() => { useModuleAccessStore.getState().setModulesOff(['agents']) })
  await waitFor(() => assert.ok((screen.getByRole('combobox', { name: 'Type' }) as HTMLSelectElement).value === '', 'the Type filter still holds a chip type'))
  // The list is All Types again (not an empty chip-only list with its rows hidden).
  await waitFor(() => assert.ok(screen.queryByText('ref-deposit_3') !== null, 'the list still asks for chip rows only'))
  assert.ok(screen.queryByText('ref-ledger_1') === null, 'a chip row is shown while agents are off')
})
