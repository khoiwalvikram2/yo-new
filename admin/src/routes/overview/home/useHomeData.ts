import { useMemo, useState } from 'react'
import { useQuery } from '@apollo/client'
import { DASHBOARD_KPIS_QUERY, DASHBOARD_OPERATIONS_QUERY, DASHBOARD_TRENDS_QUERY } from '../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { change, chartWindow, dailySeries, previousRange, type IsoRange, type TrendDay } from './homeModel'
import { useIstNow } from './useIstNow'

/** Where a card's query stands: still on its first answer, failed (no figures), or answered. */
export type Load = 'loading' | 'failed' | 'ready'

/** A figure the server sent, or nothing: a missing or null field is not 0. */
const figure = (v: unknown): number | undefined => (v === null || v === undefined || !Number.isFinite(Number(v)) ? undefined : Number(v))

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-12-05" -> "5 Dec", from the key itself so no time zone can move it. */
const dayLabel = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`

function load(value: unknown, loading: boolean): Load {
  if (value !== undefined && value !== null) return 'ready'
  return loading ? 'loading' : 'failed'
}

/** The last answer seen under `key`, so a refetch under the same key keeps showing it rather than nothing. */
function useHeld<T>(value: T | undefined, key: string): T | undefined {
  const [held, setHeld] = useState<{ key: string; value: T } | null>(null)
  if (value !== undefined && (held?.value !== value || held.key !== key)) setHeld({ key, value })
  return value ?? (held?.key === key ? held.value : undefined)
}

/** What the dashboard cards show, from the page's own queries (overviewKPIs for this and the previous period,
 *  dashboardTrends for the daily charts, dashboardOperations for the queue), money in the display currency.
 *  A figure the queries have not given is undefined, never 0; each query's state says why. */
export function useHomeData() {
  const { getDateRangeForQuery } = useDashboardStore()
  const { convertFromWhitelabelCurrency: conv } = useCurrency()
  const dateRange = getDateRangeForQuery()
  // the store returns both ends or nothing, but types them as optional
  const period: IsoRange | undefined = dateRange?.dateFrom && dateRange.dateTo ? { dateFrom: dateRange.dateFrom, dateTo: dateRange.dateTo } : undefined
  const periodKey = period ? `${period.dateFrom}|${period.dateTo}` : ''
  const now = useIstNow()
  const today = now.format('YYYY-MM-DD')
  const minute = now.startOf('minute').valueOf()

  // A period still running is compared up to this minute of the earlier one, so the window moves each minute.
  const previous = useMemo(() => (period ? previousRange(period, minute) : undefined), [periodKey, minute]) // eslint-disable-line react-hooks/exhaustive-deps
  const kpiQ = useQuery(DASHBOARD_KPIS_QUERY, { variables: { dateRange }, pollInterval: 60000, errorPolicy: 'all' })
  const prevQ = useQuery(DASHBOARD_KPIS_QUERY, { variables: { dateRange: previous }, skip: !previous, errorPolicy: 'all' })
  const opsQ = useQuery(DASHBOARD_OPERATIONS_QUERY, { variables: { dateRange }, pollInterval: 60000, errorPolicy: 'all' })

  // The charts' days end on the period's last day, or today while it runs on; recomputed when either moves.
  const { days, range: trendRange } = useMemo(
    () => chartWindow(period ?? { dateFrom: now.startOf('day').toISOString(), dateTo: now.endOf('day').toISOString() }, today),
    [periodKey, today], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const trendQ = useQuery(DASHBOARD_TRENDS_QUERY, { variables: { dateRange: trendRange }, pollInterval: 60000, errorPolicy: 'all' })

  const kpis = kpiQ.data?.overviewKPIs
  // The previous window moves each minute; until its new answer lands the last one for this period stands.
  const prev = useHeld(prevQ.data?.overviewKPIs ?? undefined, periodKey)
  const ops = opsQ.data?.dashboardOperations
  const trends = trendQ.data?.dashboardTrends as TrendDay[] | undefined | null

  const trendLoad = load(trends, trendQ.loading)
  // An empty answer is not a run of quiet days: "All whitelabels" gets no daily figures at all.
  const daily = trendLoad === 'ready' && trends && trends.length > 0
  const series = (pick: (p: TrendDay) => number | undefined, money: boolean) =>
    daily ? dailySeries(trends, days, pick).map((v) => (money ? conv(v) : v)) : undefined
  const money = (v: unknown) => {
    const n = figure(v)
    return n === undefined ? undefined : conv(n)
  }
  const direct = money(ops?.directWithdrawals)
  const manual = money(ops?.manualWithdrawals)

  return {
    kpis: load(kpis, kpiQ.loading),
    ops: load(ops, opsQ.loading),
    /** 'empty' when the server answered with no days at all. */
    trends: trendLoad === 'ready' && !daily ? ('empty' as const) : trendLoad,
    previous,
    netRevenue: money(kpis?.ngr),
    netRevenueChange: change(figure(kpis?.ngr), figure(prev?.ngr)),
    netFlowChange: change(figure(kpis?.netDeposits), figure(prev?.netDeposits)),
    labels: days.map(dayLabel),
    revenueByDay: series((p) => p.ngr, true),
    activeByDay: series((p) => p.activePlayers, false),
    depositsByDay: series((p) => p.deposits, true),
    withdrawalsByDay: series((p) => p.withdrawals, true),
    waiting: money(ops?.pendingWithdrawalAmount),
    waitingRequests: figure(ops?.pendingWithdrawalRequests),
    paidDirect: direct,
    paidManual: manual,
    onlineNow: figure(ops?.onlineNow),
  }
}
