/**
 * The dashboard against stubbed replies: the three small cards and the two wide ones carry the page's own figures,
 * leave out what the queries cannot give (no oldest-wait chip, no online change), and the period control moves
 * the dashboard store's range.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { useDashboardStore } from '@/state/dashboardStore'
import { ROUTES } from '@/shared/core/constants'
import { nowIST } from '@/shared/utils/date'
import { DashboardHome } from './DashboardHome'
import { DashboardHead } from './DashboardHead'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    getCurrencySymbol: () => '₹',
    selectedCurrency: 'INR',
  }),
}))

afterEach(cleanup)

const KPIS = (ngr: number, netDeposits: number) => ({ __typename: 'OverviewKPIs', ngr, netDeposits })
const OPERATIONS = {
  __typename: 'DashboardOperations', directWithdrawals: 60000, manualWithdrawals: 40000,
  pendingWithdrawalRequests: 12, pendingWithdrawalAmount: 100000, onlineNow: 8412,
}

function mount(ui = <DashboardHome />, kpis = [KPIS(486000, 300), KPIS(432000, 275)]) {
  let kpiCalls = 0
  const today = nowIST().format('YYYY-MM-DD')
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const name = operation.operationName
    const data =
      name === 'DashboardKPIs' ? { overviewKPIs: kpis[Math.min(kpiCalls++, kpis.length - 1)] }
      : name === 'DashboardOperations' ? { dashboardOperations: OPERATIONS }
      : { dashboardTrends: [{ __typename: 'DashboardTrend', date: today, ngr: 5000, activePlayers: 900, deposits: 120000, withdrawals: 80000 }] }
    const timer = setTimeout(() => { observer.next({ data }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  return render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>{ui}</ApolloProvider>
    </MemoryRouter>,
  )
}

describe('DashboardHome', () => {
  test('the cards show the queries\' figures and nothing the data cannot give', async () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount()
    const queue = screen.getByRole('region', { name: 'Payout queue' })
    await within(queue).findByText('50%')
    assert.equal(within(queue).getByRole('link', { name: 'Payout queue' }).getAttribute('href'), ROUTES.PAYMENTS_WITHDRAWALS)
    assert.ok(within(queue).getByText('12 requests'))
    // The queries have no age for the oldest request, so no chip for it.
    assert.equal(screen.queryByText(/oldest/i), null)

    const revenue = screen.getByRole('region', { name: 'Net revenue' })
    await within(revenue).findByText('vs yesterday')
    assert.ok(within(revenue).getByText(/12\.5%/))
    assert.ok(screen.getByRole('region', { name: 'Paid out by method' }))
    assert.ok(await screen.findByRole('group', { name: /Deposits and withdrawals by day/ }))
  })

  test('the period control sets the dashboard store range', () => {
    useDashboardStore.getState().setDateRangePreset('today')
    mount(<DashboardHead name="aarav mehta" />)
    fireEvent.click(screen.getByRole('button', { name: '7 days' }))
    assert.equal(useDashboardStore.getState().filters.dateRange.preset, 'last7days')
    assert.match(screen.getByRole('heading', { level: 2 }).textContent ?? '', /^Good (morning|afternoon|evening|night), Aarav$/)
  })

  test('without the period control (other tabs keep the period button) the head shows no Today / 7 days / 30 days', () => {
    mount(<DashboardHead name="aarav mehta" period={false} />)
    assert.equal(screen.queryByRole('button', { name: '7 days' }) === null, true)
  })
})
