/**
 * Each of the four KPI cards opens the list that adds up to its own figure (DAS-KPI-DRILL-GGR): Gross
 * Revenue and Net GGR open their parts (GGR by player, each top-level agent's commission, each bonus paid);
 * they opened the GGR-only "GGR by player" list, which stays on the GGR card.
 * The comparisons hide as the Overview's pills do: when the two periods leave out different whitelabels, or
 * either could not read a part. The sparklines read dashboardTrendSeries' last 14 days and report what those
 * days leave out to the tab's line.
 */
import { afterEach, describe, test, vi } from 'vitest'
import assert from 'node:assert/strict'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { nowIST } from '@/shared/utils/date'
import { DASHBOARD_REVENUE_SERIES_QUERY, DASHBOARD_TRENDS_QUERY } from '../graphql'
import { ChartGapsContext, type Gaps } from '../home/chartGaps'
import { DrilldownContext, type DrillRequest } from './drilldownContext'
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

afterEach(cleanup)

/* Gross Revenue 5,000 (GGR 2,000 + commission 3,000); Net GGR -1,500 (2,000 - 3,000 - bonus 500). */
const KPIS = {
  ggr: 2000, agentCommission: 3000, bonusPayouts: 500, ngr: -1500, turnover: 90000,
  sportsGGR: 2000, casinoGGR: 0, matkaGGR: 0, sportsTurnover: 90000, casinoTurnover: 0, matkaTurnover: 0,
}

describe('KPI cards', () => {
  test('each figure opens the list that adds up to it (DAS-KPI-DRILL-GGR)', () => {
    mocks.useQuery.mockReturnValue({ data: { overviewKPIs: KPIS, dashboardTrendSeries: { days: [], leftOut: [], unread: [] } }, loading: false })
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
})

const FROM = '2026-01-01T00:00:00.000Z'
const NO_GAPS = { days: [], leftOut: [], unread: [] }

/** The page's period answers `current`, the period before it `previous`, the sparklines' days `series`. */
function answer(current: object, previous: object, series: object = NO_GAPS) {
  mocks.useQuery.mockImplementation((document: unknown, options?: { variables?: { dateRange?: { dateFrom?: string } } }) => {
    if (document === DASHBOARD_REVENUE_SERIES_QUERY) return { data: { dashboardTrendSeries: series }, loading: false }
    const isCurrent = options?.variables?.dateRange?.dateFrom === FROM
    return { data: { overviewKPIs: isCurrent ? current : previous }, loading: false }
  })
}

/** The comparison lines shown: Gross Revenue, GGR and Turnover say "vs previous period" beside their delta. */
const comparisons = () => screen.queryAllByText('vs previous period').length

describe('the comparisons hide as the Overview pills do', () => {
  test('shown when both periods leave out the same whitelabels, in any order, and read every part', () => {
    answer({ ...KPIS, leftOut: ['Royal Bet', 'Demo Club'], unread: [] }, { ...KPIS, ggr: 1000, leftOut: ['Demo Club', 'Royal Bet'], unread: [] })
    render(<KPICards />)
    assert.equal(comparisons(), 3)
  })

  test('hidden when the two periods leave out different whitelabels', () => {
    answer({ ...KPIS, leftOut: ['Royal Bet'], unread: [] }, { ...KPIS, ggr: 1000, leftOut: [], unread: [] })
    render(<KPICards />)
    assert.equal(comparisons(), 0)
    assert.ok(screen.getByText('Stakes minus winnings'), 'the card says what it counts instead')
  })

  test('hidden when either period could not read a part', () => {
    for (const [now, before] of [[['Sports'], []], [[], ['Commission']]]) {
      answer({ ...KPIS, leftOut: [], unread: now }, { ...KPIS, ggr: 1000, leftOut: [], unread: before })
      const view = render(<KPICards />)
      assert.equal(comparisons(), 0, `unread now ${now}, before ${before}`)
      view.unmount()
    }
  })
})

describe('the sparklines', () => {
  test('read dashboardTrendSeries for the last 14 days, never dashboardTrends, and report what those days leave out', () => {
    const today = nowIST().format('YYYY-MM-DD')
    answer(KPIS, KPIS, { days: [{ date: today, ggr: 500, ngr: 300, turnover: 900 }], leftOut: ['Royal Bet'], unread: ['Bonus'] })
    const reported: Array<Gaps | null> = []
    const { container } = render(
      <ChartGapsContext.Provider value={(_chart, gaps) => { reported.push(gaps) }}>
        <KPICards />
      </ChartGapsContext.Provider>,
    )
    const documents = mocks.useQuery.mock.calls.map(([document]) => document)
    assert.equal(documents.includes(DASHBOARD_TRENDS_QUERY), false)
    const [, options] = mocks.useQuery.mock.calls.find(([document]) => document === DASHBOARD_REVENUE_SERIES_QUERY) ?? []
    const { dateFrom, dateTo } = (options as { variables: { dateRange: { dateFrom: string; dateTo: string } } }).variables.dateRange
    assert.equal(Math.round((new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / 86_400_000), 14)
    // Today's figure is drawn: each line rises at its last point instead of lying flat at zero.
    const lines = [...container.querySelectorAll('polyline')]
    assert.equal(lines.length, 3)
    for (const line of lines) {
      const heights = (line.getAttribute('points') ?? '').split(' ').map((point) => point.split(',')[1])
      assert.equal(new Set(heights).size > 1, true)
    }
    assert.deepEqual(reported, [{ leftOut: ['Royal Bet'], unread: ['Bonus'] }])
  })
})
