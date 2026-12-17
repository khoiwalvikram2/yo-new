/**
 * Each of the four KPI cards opens the list that adds up to its own figure (DAS-KPI-DRILL-GGR): Gross
 * Revenue opens its parts (GGR by player, each top-level agent's commission), GGR "GGR by player", NGR each
 * player's cash GGR. GGR is cash + bonus-wallet bets and NGR the cash part (owner 2026-12-14).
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

/* GGR 2,000 = cash 1,500 + bonus bets 500; NGR 1,500 (the cash part); Gross revenue 5,000 (GGR + commission 3,000). */
const KPIS = {
  ggr: 2000, ngr: 1500, bonusGGR: 500, agentCommission: 3000, bonusPayouts: 700, turnover: 90000,
  sportsGGR: 1500, casinoGGR: 0, matkaGGR: 0, sportsTurnover: 90000, casinoTurnover: 0, matkaTurnover: 0,
}

/** A tooltip row's label and value, read from the row the label sits in. */
const tipRow = (label: string) => screen.getAllByText(label).map((node) => node.parentElement?.textContent).filter((text) => text !== label)

describe('KPI cards', () => {
  test('each figure opens the list that adds up to it (DAS-KPI-DRILL-GGR)', () => {
    mocks.useQuery.mockReturnValue({ data: { overviewKPIs: KPIS, dashboardTrendSeries: { days: [], leftOut: [], unread: [] } }, loading: false })
    const opened: DrillRequest[] = []
    render(
      <DrilldownContext.Provider value={(request) => { opened.push(request) }}>
        <KPICards />
      </DrilldownContext.Provider>,
    )
    for (const figure of ['INR 5000', 'INR 2000', 'INR 1500', 'INR 90000']) {
      fireEvent.click(screen.getByRole('button', { name: figure }))
    }
    assert.deepEqual(opened, [
      { kind: 'gross_revenue', title: 'Gross revenue' },
      { kind: 'ggr_players', title: 'GGR by player' },
      { kind: 'net_ggr', title: 'NGR' },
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
    fireEvent.focus(screen.getByRole('button', { name: 'INR 1500' }))
    assert.ok(screen.getAllByText('NGR').length > 1, 'the NGR tooltip opened')
    assert.ok(screen.queryByText('− Agent commission') === null, 'absent: − Agent commission')
    // Bonus bets already made still come off, so the rows add up to the figure.
    assert.deepEqual(tipRow('− Bonus bets'), ['− Bonus betsINR 500'])
  })

  test('GGR is cash + bonus bets and NGR the cash part: hovering NGR takes the bonus bets off GGR (owner 2026-12-14)', () => {
    mocks.useQuery.mockReturnValue({ data: { overviewKPIs: KPIS, dashboardTrends: [] }, loading: false })
    render(
      <DrilldownContext.Provider value={() => {}}>
        <KPICards />
      </DrilldownContext.Provider>,
    )
    assert.equal(screen.queryByText(/Net GGR/), null, 'the card is NGR now')
    fireEvent.focus(screen.getByRole('button', { name: 'INR 1500' }))
    assert.deepEqual(tipRow('GGR (cash + bonus)'), ['GGR (cash + bonus)INR 2000'])
    assert.deepEqual(tipRow('− Bonus bets'), ['− Bonus betsINR 500'])
    assert.ok(tipRow('NGR').includes('NGRINR 1500'), 'the total is NGR')
    assert.equal(screen.queryByText('− Agent commission'), null, 'NGR takes no commission off')
    assert.equal(screen.queryByText('− Bonus payouts'), null, 'NGR takes no bonus payouts off')
    fireEvent.blur(screen.getByRole('button', { name: 'INR 1500' }))
    fireEvent.focus(screen.getByRole('button', { name: 'INR 2000' }))
    assert.deepEqual(tipRow('Sports'), ['SportsINR 1500'])
    assert.deepEqual(tipRow('+ Bonus bets'), ['+ Bonus betsINR 500'])
  })

  test('with agents off the Gross revenue note does not claim the figure is stakes minus winnings', () => {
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
    // The figure stays GGR plus commission (5,000), which is not GGR (2,000): only the GGR card says what GGR counts.
    assert.ok(screen.getByRole('button', { name: 'INR 5000' }))
    assert.equal(screen.getAllByText('Cash + bonus bets').length, 1, 'only the GGR card says Cash + bonus bets')
    assert.ok(screen.getByText('Cash bets only'), 'the NGR card says what it counts')
    assert.ok(screen.getByText('Revenue for the period'))
    assert.ok(screen.queryByText(/commission/i) === null, 'absent: any mention of commission')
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

/** The comparison lines shown: each of the four cards says "vs previous period" beside its delta. */
const comparisons = () => screen.queryAllByText('vs previous period').length

describe('the comparisons hide as the Overview pills do', () => {
  test('shown when both periods leave out the same whitelabels, in any order, and read every part', () => {
    answer({ ...KPIS, leftOut: ['Royal Bet', 'Demo Club'], unread: [] }, { ...KPIS, ggr: 1000, leftOut: ['Demo Club', 'Royal Bet'], unread: [] })
    render(<KPICards />)
    assert.equal(comparisons(), 4)
  })

  test('hidden when the two periods leave out different whitelabels', () => {
    answer({ ...KPIS, leftOut: ['Royal Bet'], unread: [] }, { ...KPIS, ggr: 1000, leftOut: [], unread: [] })
    render(<KPICards />)
    assert.equal(comparisons(), 0)
    assert.ok(screen.getByText('Cash + bonus bets'), 'the card says what it counts instead')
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
