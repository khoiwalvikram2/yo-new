/**
 * The profile's Transactions tab: its Type filter offers a credit player's chip moves only while agents, which own
 * the chips, are on for the whitelabel (owner 2026-12-10: an off module shows nowhere).
 */
import assert from 'node:assert/strict'
import { afterEach, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
  ])
})
