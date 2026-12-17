/* Stubbed replies for the Players and Agents Bento tests (DashboardTabs.test, modulesOff.test). */
import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ApolloClient, ApolloLink, ApolloProvider, InMemoryCache, Observable } from '@apollo/client'

export const PLAYERS = {
  __typename: 'DashboardPlayersTab',
  funnel: { __typename: 'DashboardPlayerFunnel', registered: 1000, depositors: 400, bettors30: 200, bettors7: 100, bettorsToday: 25 },
  byStatus: [{ __typename: 'DashboardKeyCount', key: 'active', players: 900 }, { __typename: 'DashboardKeyCount', key: 'suspended', players: 100 }],
  byType: [
    { __typename: 'DashboardKeyCount', key: 'REGULAR', players: 600 },
    { __typename: 'DashboardKeyCount', key: 'COMMISSION_AGENT_PLAYER', players: 400 },
  ],
  topStakers: [{ __typename: 'DashboardTopStaker', userId: 7, username: 'bigbet', agent: 'neha', bets: 90, staked: 40000, playerPl: -2500 }],
}

export const RETENTION = {
  __typename: 'DashboardPlayerRetention', dailyActive: 1, weeklyActive: 2, monthlyActive: 3, activeInPeriod: 2, activePrevious: 4,
  returning: 1, newPlayers: 10, newDepositors: 5, repeatDepositors: 1, depositors: 2, lapsing: 6,
}

export const TIME = {
  __typename: 'DashboardTimeTab',
  windowFrom: '2026-09-29T00:00:00.000Z', windowTo: '2026-10-29T00:00:00.000Z', windowDays: 30, widened: true,
  heatmap: [{ __typename: 'DashboardHeatCell', weekday: 7, hour: 21, bets: 10, stake: 5800 }],
  hourly: Array.from({ length: 24 }, (_, hour) => ({ __typename: 'DashboardHourRow', hour, bets: hour === 21 ? 10 : 0, stake: 0, ggr: 0, players: 1 })),
  weekdays: Array.from({ length: 7 }, (_, i) => ({ __typename: 'DashboardWeekdayRow', weekday: i + 1, bets: i === 6 ? 4 : 1, stake: 0, ggr: 0, players: 1 })),
  month: { __typename: 'DashboardMonthRun', month: '2026-10', daysElapsed: 10, daysInMonth: 31, ggr: 0, turnover: 0, bets: 0, previousGgr: 0, previousTurnover: 0, previousBets: 0 },
}

const point = (activePlayers: number) => ({
  __typename: 'DashboardPacePoint', at: '2026-10-29T00:00:00.000Z', turnover: 0, ggr: 0, ngr: 0, deposits: 0, withdrawals: 0, sportsGGR: 0, casinoGGR: 0,
  matkaGGR: 0, depositCount: 0, withdrawalCount: 0, firstDeposits: 0, newPlayers: 0, bets: 0, activePlayers, returningPlayers: 0,
})
const window = (points: number[], total: number) => ({
  __typename: 'DashboardPaceWindow', from: '2026-10-29T00:00:00.000Z', to: '2026-10-30T00:00:00.000Z', points: points.map(point), totals: point(total), products: [],
})
export const PACE = {
  __typename: 'DashboardPace', bucket: 'HOUR', money: true, leftOut: [],
  current: window([3, 5], 40), previous: window([2, 4, 6], 50), previousSameTime: point(32),
}

export const AGENTS = {
  __typename: 'DashboardAgentsTab',
  network: { __typename: 'DashboardAgentNetwork', total: 12, active: 11, suspended: 1, sharing: 2, commission: 9, credit: 1, topLevel: 5, levels: 3, newAgents: 2, playersUnderAgents: 300, directPlayers: 100 },
  commissionTotal: 4500,
  commissionByDomain: [
    { __typename: 'DashboardDomainAmount', domain: 'sports', amount: 1500 },
    { __typename: 'DashboardDomainAmount', domain: 'casino', amount: 3000 },
  ],
  settlementOwed: 0, settlementOwing: 0, agentsWithBalance: 3, settlementsPosted: 2, settlementsAmount: 7000,
  leaderboard: [
    { __typename: 'DashboardAgentRow', agentId: 'agent-1', username: 'neha', scheme: 'COMMISSION', status: 'ACTIVE', subAgents: 2, players: 51, activePlayers: 9, turnover: 70000, ggr: -300, commission: 900 },
    { __typename: 'DashboardAgentRow', agentId: 'agent-3', username: 'ravi', scheme: 'SHARING', status: 'SUSPENDED', subAgents: 0, players: 20, activePlayers: 4, turnover: 9000, ggr: 1200, commission: 0 },
  ],
}

/* The root credit agents on chips (spec 2026-11-02 §7: the admin's own chipDownline, agents only). */
const CREDIT_AGENT = { __typename: 'ChipAccount', accountType: 'AGENT', id: 'agent-2', username: 'cagent', name: null, status: 'ACTIVE', parentAgentId: null, playerType: null, currency: 'INR', balance: 95000, exposure: 200, available: 95000, downlineBalance: 3000, downlineCount: 4, unsettledPnl: -2000 }
const CHIP_DOWNLINE = {
  __typename: 'AgentsQuery',
  chipDownline: {
    __typename: 'ChipDownline', parent: null, pool: null, items: [CREDIT_AGENT], total: 1,
    totals: { __typename: 'ChipTotals', balance: 95000, exposure: 200, available: 95000, downlineBalance: 3000 },
  },
}

/** Mounts `children` on a stub server; returns the operations asked, with their variables. */
export function mount(children: ReactNode, overrides: Record<string, object> = {}) {
  const asked: Array<{ name: string; variables: Record<string, unknown> }> = []
  const link = new ApolloLink((operation) => new Observable((observer) => {
    const replies: Record<string, object> = {
      DashboardPlayersTab: { dashboardPlayersTab: PLAYERS },
      DashboardPlayerRetention: { dashboardPlayerRetention: RETENTION },
      DashboardTimeTab: { dashboardTimeTab: TIME },
      DashboardPace: { dashboardPace: PACE },
      DashboardAgentsTab: { dashboardAgentsTab: AGENTS },
      ChipDownline: { agents: CHIP_DOWNLINE },
      ...overrides,
    }
    asked.push({ name: operation.operationName, variables: JSON.parse(JSON.stringify(operation.variables)) as Record<string, unknown> })
    const timer = setTimeout(() => { observer.next({ data: replies[operation.operationName] ?? {} }); observer.complete() }, 1)
    return () => clearTimeout(timer)
  }))
  const view = render(
    <MemoryRouter>
      <ApolloProvider client={new ApolloClient({ link, cache: new InMemoryCache() })}>{children}</ApolloProvider>
    </MemoryRouter>,
  )
  return { ...view, asked }
}
