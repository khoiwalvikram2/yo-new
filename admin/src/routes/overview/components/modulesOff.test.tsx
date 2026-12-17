/**
 * A whitelabel's switched-off modules on the executive dashboard (owner 2026-12-10): for the whitelabel's
 * own staff an off product, agents, bonuses or referrals leave no line, card, tab, column, tooltip row or
 * drill-down trigger behind. Overall money totals stay as the server sends them.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import type { ReactNode } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { useDashboardStore } from '@/state/dashboardStore'
import type { AdminModule } from '@/shared/core/adminModules'
import { OperationsSections } from './OperationsSections'
import { BigBetsCard, TopRiskEventsCard } from './InsightCards'
import { PlayersTab } from './PlayersTab'
import { FinancialTab } from './FinancialTab'
import { AgentsTab } from './AgentsTab'

vi.mock('@/shared/core/CurrencyContext', () => ({
  useCurrency: () => ({
    convertFromWhitelabelCurrency: (amount: number) => amount,
    formatAmount: (amount: number) => `INR ${amount}`,
  }),
}))

afterEach(() => {
  cleanup()
  useModuleAccessStore.getState().setModulesOff([])
})

const off = (...modules: AdminModule[]) => useModuleAccessStore.getState().setModulesOff(modules)

const OPERATIONS = {
  __typename: 'DashboardOperations',
  showB2C: true, showCredit: true,
  directDeposits: 4000, manualDeposits: 1000, directWithdrawals: 1500, manualWithdrawals: 500,
  pendingDepositRequests: 3, pendingDepositAmount: 900, pendingWithdrawalRequests: 0, pendingWithdrawalAmount: 0,
  pendingPayoutAccounts: 2,
  onlineNow: 7, onlineWindowMins: 10, loggedInPlayers: 40, playersWhoBet: 25, playersWithOpenBet: 6, betsPlaced: 321,
  registeredToday: 4, inactivePlayers: 12, suspendedPlayers: 1,
  walletBalance: 250000, bonusGiven: 300, sharingAgentsActive: 5, commissionAgentsActive: 8,
  chipsDepositedByWhitelabel: 10000, chipsDepositedByAgents: 2000, chipsWithdrawnByWhitelabel: 3000,
  chipsWithdrawnByAgents: 1000, chipsGivenToAgents: 6000,
  creditLimit: 100000, creditUsed: 25000, creditAvailable: 75000, settlementDue: 4000, settledAmount: 1200,
  chipsWithPlayers: 9000, directPlayers: 30, agentPlayers: 70, creditAgentsActive: 9,
  staleSportsBets: 7, staleSportsEvents: 4, staleSportsHours: 24, stuckCasinoRounds: 2, casinoStuckMinutes: 30,
  overdueMatkaBets: 3, overdueMatkaMarkets: 1,
}

const INSIGHTS = {
  __typename: 'DashboardInsights',
  openExposure: 10000,
  riskEvents: [
    { __typename: 'DashboardRiskEvent', key: 'sports:e1', product: 'sports', label: 'India v Australia', detail: 'Cricket', startsAt: null, exposure: 6000, bets: 12, players: 5 },
    { __typename: 'DashboardRiskEvent', key: 'matka:m1', product: 'matka', label: 'KALYAN', detail: 'close · 29 Oct', startsAt: null, exposure: 4000, bets: 4, players: 2 },
  ],
  bigBets: [
    { __typename: 'DashboardBigBet', id: 'sports:b1', product: 'sports', userId: 746, username: 'rakesh001', agent: 'vijayji', label: 'India v Australia', amount: 5000, outcome: 'won', playerPl: 4000, placedAt: '2026-10-29T08:00:00.000Z' },
    { __typename: 'DashboardBigBet', id: 'casino:b2', product: 'casino', userId: 747, username: 'casinofan', agent: null, label: 'Aviator', amount: 4000, outcome: 'lost', playerPl: -4000, placedAt: '2026-10-29T09:00:00.000Z' },
  ],
  topWinners: [
    { __typename: 'DashboardTopWinner', userId: 746, username: 'rakesh001', agent: 'vijayji', profit: 100900, staked: 1100, bets: 11 },
  ],
}

const period = { __typename: 'DashboardPlayerPeriod', newPlayers: 10, bettors: 40, bets: 400, turnover: 80000, depositors: 20, deposits: 50, depositAmount: 100000 }

const PLAYERS = {
  __typename: 'DashboardPlayersTab',
  funnel: { __typename: 'DashboardPlayerFunnel', registered: 1000, depositors: 400, bettors30: 200, bettors7: 100, bettorsToday: 25 },
  byStatus: [{ __typename: 'DashboardKeyCount', key: 'active', players: 1000 }],
  byType: [
    { __typename: 'DashboardKeyCount', key: 'REGULAR', players: 600 },
    { __typename: 'DashboardKeyCount', key: 'COMMISSION_AGENT_PLAYER', players: 400 },
  ],
  daily: [{ __typename: 'DashboardPlayerDay', day: '2026-10-28', registrations: 3, firstDeposits: 1, firstDepositAmount: 500 }],
  products: [
    { __typename: 'DashboardProductPlay', product: 'sports', bettors: 10, bets: 100, stake: 20000, ggr: 800 },
    { __typename: 'DashboardProductPlay', product: 'casino', bettors: 30, bets: 300, stake: 60000, ggr: 1200 },
  ],
  topStakers: [{ __typename: 'DashboardTopStaker', userId: 7, username: 'bigbet', agent: 'neha', bets: 90, staked: 40000, playerPl: -2500 }],
  topDepositors: [{ __typename: 'DashboardTopDepositor', userId: 8, username: 'payer', agent: 'neha', deposits: 4, amount: 30000 }],
  current: period,
  previous: period,
}

const AGENTS = {
  __typename: 'DashboardAgentsTab',
  network: { __typename: 'DashboardAgentNetwork', total: 12, active: 12, suspended: 0, sharing: 2, commission: 10, credit: 0, topLevel: 5, levels: 3, newAgents: 2, playersUnderAgents: 300, directPlayers: 50 },
  commissionTotal: 4500,
  commissionByDomain: [
    { __typename: 'DashboardDomainAmount', domain: 'sports', amount: 1500 },
    { __typename: 'DashboardDomainAmount', domain: 'casino', amount: 3000 },
  ],
  settlementOwed: 0, settlementOwing: 0, agentsWithBalance: 0, settlementsPosted: 0, settlementsAmount: 0,
  leaderboard: [],
}

const KPIS = {
  ggr: 2000, agentCommission: 3000, bonusPayouts: 500, ngr: -1500, turnover: 90000,
  sportsGGR: 1500, casinoGGR: 400, matkaGGR: 100, sportsTurnover: 60000, casinoTurnover: 20000, matkaTurnover: 10000,
}

function mount(children: ReactNode) {
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const replies: Record<string, object> = {
      DashboardOperations: { dashboardOperations: OPERATIONS },
      DashboardInsights: { dashboardInsights: INSIGHTS },
      DashboardPlayersTab: { dashboardPlayersTab: PLAYERS },
      DashboardAgentsTab: { dashboardAgentsTab: AGENTS },
      DashboardTrends: { dashboardTrends: [] },
      DashboardPlayerRetention: { dashboardPlayerRetention: {
        __typename: 'DashboardPlayerRetention', dailyActive: 1, weeklyActive: 2, monthlyActive: 3, activeInPeriod: 2, activePrevious: 4,
        returning: 1, newPlayers: 10, newDepositors: 5, repeatDepositors: 1, depositors: 2, lapsing: 0,
      } },
    }
    const timer = setTimeout(() => { observer.next({ data: replies[operation.operationName] ?? {} }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  return render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>{children}</ApolloProvider>
    </MemoryRouter>,
  )
}

describe('Dashboard with modules switched off', () => {
  test('Operations: no off product in Awaiting Settlement, no chip sections, no agent or bonus figures', async () => {
    off('casino', 'agents', 'bonuses')
    mount(<OperationsSections kpis={{ totalPlayers: 100 }} />)
    await screen.findAllByText('INR 4000')
    const settlement = within(screen.getByRole('region', { name: 'Awaiting Settlement' }))
    assert.ok(settlement.getByText('Sports Bets Open > 24h'))
    assert.ok(settlement.getByText('Overdue Matka Bets'))
    assert.ok(settlement.queryByText('Stuck Casino Rounds') === null, 'absent: Stuck Casino Rounds')
    for (const name of ['Chip Movements', 'Chip Pool', 'Players & Agents', 'Balances & Agents']) {
      assert.ok(screen.queryByRole('region', { name }) === null, name)
    }
    const balances = within(screen.getByRole('region', { name: 'Balances' }))
    assert.ok(balances.getByText('Players Wallet Balance'))
    for (const label of ['Bonus Given', 'Sharing Agents', 'Commission Agents']) assert.ok(balances.queryByText(label) === null, label)
  })

  test('Operations: with every product off there is no Awaiting Settlement section', async () => {
    off('sports', 'casino', 'matka')
    mount(<OperationsSections kpis={{ totalPlayers: 100 }} />)
    await screen.findAllByText('INR 4000')
    assert.ok(screen.queryByRole('region', { name: 'Awaiting Settlement' }) === null, 'absent: region')
    assert.ok(screen.getByRole('region', { name: 'Balances & Agents' }))
  })

  test('Big bets and risk events leave out the off products and, with agents off, the agent names', async () => {
    off('casino', 'matka', 'agents')
    mount(<><BigBetsCard /><TopRiskEventsCard /></>)
    await screen.findAllByText('rakesh001')
    assert.ok(screen.queryByText('casinofan') === null, 'absent: casinofan')
    assert.ok(screen.queryByText(/vijayji/) === null, 'absent: /vijayji/')
    const risk = within(screen.getByRole('region', { name: 'Top Risk Events' }))
    assert.ok(risk.getByText('India v Australia'))
    assert.ok(risk.queryByText('KALYAN') === null, 'absent: KALYAN')
  })

  test('Players tab: no off product in Where Players Play, no agent mix or agent names with agents off', async () => {
    off('casino', 'agents')
    mount(<PlayersTab />)
    const where = within(await screen.findByRole('region', { name: 'Where Players Play' }))
    assert.ok(where.getAllByText('Sports').length > 0)
    assert.ok(where.queryByText('Casino') === null, 'absent: Casino')
    assert.ok(screen.queryByText('By type') === null, 'absent: By type')
    assert.ok(screen.queryByText('Commission agent players') === null, 'absent: Commission agent players')
    assert.ok(screen.queryByText(/neha/) === null, 'absent: /neha/')
  })

  test('Financial tab: no off product rows, no commission or bonus lines; the totals stay', async () => {
    off('casino', 'agents', 'bonuses')
    useDashboardStore.setState({ getDateRangeForQuery: () => ({ dateFrom: '2026-10-22T18:30:00.000Z', dateTo: '2026-10-29T18:29:59.999Z' }) } as never)
    mount(<FinancialTab kpis={KPIS} />)
    const flow = within(screen.getByRole('region', { name: 'Money Flow' }))
    assert.ok(flow.queryByText('Agent commission') === null, 'absent: Agent commission')
    assert.ok(flow.queryByText('Bonus paid') === null, 'absent: Bonus paid')
    assert.ok(flow.getByText('NGR'))
    const products = within(screen.getByRole('table', { name: 'Products by turnover' }))
    assert.ok(products.getByText('Sports'))
    assert.ok(products.getByText('Matka'))
    assert.ok(products.queryByText('Casino') === null, 'absent: Casino')
    // The All products row is the server's total, the off product included.
    assert.ok(products.getByText('INR 2000'))
  })

  test('Financial tab: with every product off the Products card says so instead of an empty table', async () => {
    off('sports', 'casino', 'matka')
    mount(<FinancialTab kpis={KPIS} />)
    assert.ok(screen.queryByRole('table', { name: 'Products by turnover' }) === null, 'absent: table')
    assert.ok(within(screen.getByRole('region', { name: 'Products' })).getByText('No products are on'))
  })

  test('Agents tab: commission by domain leaves out the off products', async () => {
    off('casino')
    mount(<AgentsTab />)
    await screen.findByRole('region', { name: 'Agent Network' })
    assert.ok(screen.getByText('Sports INR 1500 · agent ledgers'))
  })
})
