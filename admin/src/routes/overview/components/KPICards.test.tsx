/**
 * Each of the four KPI cards opens the list that adds up to its own figure (DAS-KPI-DRILL-GGR): Gross
 * Revenue and Net GGR open their parts (GGR by player, each top-level agent's commission, each bonus paid);
 * they opened the GGR-only "GGR by player" list, which stays on the GGR card.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DrilldownContext, type DrillRequest } from './drilldownContext'
import { useModuleAccessStore } from '@/shared/core/moduleAccessStore'
import { KPICards } from './KPICards'

const mocks = vi.hoisted(() => ({ useQuery: vi.fn() }))

vi.mock('@apollo/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@apollo/client')>()
  return { ...actual, useQuery: mocks.useQuery }
})

vi.mock('@/state/dashboardStore', () => ({
  useDashboardStore: () => ({
    getDateRangeForQuery: () => ({ dateFrom: '2026-01-01T00:00:00.000Z', dateTo: '2026-11-02T18:29:59.999Z' }),
    filters: { dateRange: { preset: 'custom' } },
  }),
}))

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

/* Gross Revenue 5,000 (GGR 2,000 + commission 3,000); Net GGR -1,500 (2,000 - 3,000 - bonus 500). */
const KPIS = {
  ggr: 2000, agentCommission: 3000, bonusPayouts: 500, ngr: -1500, turnover: 90000,
  sportsGGR: 2000, casinoGGR: 0, matkaGGR: 0, sportsTurnover: 90000, casinoTurnover: 0, matkaTurnover: 0,
}

describe('KPI cards', () => {
  test('each figure opens the list that adds up to it (DAS-KPI-DRILL-GGR)', () => {
    mocks.useQuery.mockReturnValue({ data: { overviewKPIs: KPIS, dashboardTrends: [] }, loading: false })
    const opened: DrillRequest[] = []
    render(
      <DrilldownContext.Provider value={(request) => { opened.push(request) }}>
        <KPICards />
      </DrilldownContext.Provider>,
    )
    for (const figure of ['INR 5000', 'INR 2000', '-INR 1500', 'INR 90000']) {
      fireEvent.click(screen.getByRole('button', { name: figure }))
    }
    assert.deepEqual(opened, [
      { kind: 'gross_revenue', title: 'Gross revenue' },
      { kind: 'ggr_players', title: 'GGR by player' },
      { kind: 'net_ggr', title: 'Net GGR' },
      { kind: 'turnover_players', title: 'Turnover by player' },
    ])
  })

  test('with agents, bonuses and casino off: no commission split, no commission, bonus or casino tooltip lines (owner 2026-12-10)', () => {
    useModuleAccessStore.getState().setModulesOff(['casino', 'agents', 'bonuses'])
    mocks.useQuery.mockReturnValue({ data: { overviewKPIs: { ...KPIS, casinoGGR: 400, casinoTurnover: 1000 }, dashboardTrends: [] }, loading: false })
    render(
      <DrilldownContext.Provider value={() => {}}>
        <KPICards />
      </DrilldownContext.Provider>,
    )
    // The figures stay as the server sends them.
    assert.ok(screen.getByRole('button', { name: 'INR 5000' }))
    assert.ok(screen.queryByText(/^Commission \d+%$/) === null, 'absent: commission split')
    fireEvent.focus(screen.getByRole('button', { name: 'INR 5000' }))
    assert.ok(screen.queryByText('+ Agent commission') === null, 'absent: + Agent commission')
    fireEvent.focus(screen.getByRole('button', { name: 'INR 2000' }))
    assert.ok(screen.getAllByText('Sports').length > 0, 'the GGR tooltip opened')
    assert.ok(screen.queryByText('Casino') === null, 'absent: Casino')
    fireEvent.focus(screen.getByRole('button', { name: '-INR 1500' }))
    assert.ok(screen.getAllByText('Net GGR').length > 1, 'the Net GGR tooltip opened')
    assert.ok(screen.queryByText('− Agent commission') === null, 'absent: − Agent commission')
    assert.ok(screen.queryByText('− Bonus payouts') === null, 'absent: − Bonus payouts')
  })

  test('with agents off the Gross Revenue note does not claim the figure is stakes minus winnings', () => {
    useModuleAccessStore.getState().setModulesOff(['agents'])
    // No previous period, so no card has a trend and each shows its note in the delta's place.
    const previousPeriod = (options?: { variables?: { dateRange?: { dateTo?: string } } }) =>
      options?.variables?.dateRange?.dateTo === '2026-01-01T00:00:00.000Z'
    mocks.useQuery.mockImplementation((_document: unknown, options?: { variables?: { dateRange?: { dateTo?: string } } }) =>
      previousPeriod(options) ? { data: undefined, loading: false } : { data: { overviewKPIs: KPIS, dashboardTrends: [] }, loading: false })
    render(
      <DrilldownContext.Provider value={() => {}}>
        <KPICards />
      </DrilldownContext.Provider>,
    )
    // The figure stays GGR plus commission (5,000), which is not stakes minus winnings (2,000): only the GGR card says that.
    assert.ok(screen.getByRole('button', { name: 'INR 5000' }))
    assert.equal(screen.getAllByText('Stakes minus winnings').length, 1, 'the Gross Revenue card says Stakes minus winnings')
    assert.ok(screen.getByText('Revenue for the period'))
    assert.ok(screen.queryByText(/commission/i) === null, 'absent: any mention of commission')
  })
})
