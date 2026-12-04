import { useMemo } from 'react'
import { useQuery } from '@apollo/client'
import { DASHBOARD_KPIS_QUERY, DASHBOARD_OPERATIONS_QUERY, DASHBOARD_TRENDS_QUERY } from '../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import { useCurrency } from '@/shared/core/CurrencyContext'
import { nowIST } from '@/shared/utils/date'
import { chartDays, dailySeries, percentChange, previousRange, type TrendDay } from './homeModel'

/** What the dashboard cards show, from the page's own queries (overviewKPIs for this and the previous period,
 *  dashboardTrends for the daily lines, dashboardOperations for the queue), in the display currency. */
export function useHomeData() {
  const { getDateRangeForQuery } = useDashboardStore()
  const { convertFromWhitelabelCurrency: conv } = useCurrency()
  const dateRange = getDateRangeForQuery()
  // the store returns both ends or nothing, but types them as optional
  const period = dateRange?.dateFrom && dateRange.dateTo ? { dateFrom: dateRange.dateFrom, dateTo: dateRange.dateTo } : undefined
  const periodKey = period ? `${period.dateFrom}|${period.dateTo}` : ''

  const previous = useMemo(() => (period ? previousRange(period) : undefined), [periodKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: kpiData } = useQuery(DASHBOARD_KPIS_QUERY, { variables: { dateRange }, pollInterval: 60000, errorPolicy: 'all' })
  const { data: prevData } = useQuery(DASHBOARD_KPIS_QUERY, { variables: { dateRange: previous }, skip: !previous, errorPolicy: 'all' })
  const { data: opsData } = useQuery(DASHBOARD_OPERATIONS_QUERY, { variables: { dateRange }, pollInterval: 60000, errorPolicy: 'all' })

  // The lines' window: ends today, as long as the period (at least 14 days), fixed while the period stays the same.
  const span = period ? chartDays(period) : 14
  const { trendRange, days } = useMemo(() => {
    const now = nowIST()
    return {
      trendRange: { dateFrom: now.subtract(span - 1, 'day').startOf('day').toDate().toISOString(), dateTo: now.endOf('day').toDate().toISOString() },
      days: Array.from({ length: span }, (_, i) => now.subtract(span - 1 - i, 'day')),
    }
  }, [span])
  const { data: trendData } = useQuery(DASHBOARD_TRENDS_QUERY, { variables: { dateRange: trendRange }, pollInterval: 60000, errorPolicy: 'all' })

  const kpis = kpiData?.overviewKPIs
  const prev = prevData?.overviewKPIs
  const ops = opsData?.dashboardOperations
  const trends = trendData?.dashboardTrends as TrendDay[] | undefined
  const keys = days.map((d) => d.format('YYYY-MM-DD'))
  const series = (pick: (p: TrendDay) => number | undefined) => (trends ? dailySeries(trends, keys, pick).map((v) => conv(v)) : undefined)

  const paid = ops ? conv(Number(ops.directWithdrawals ?? 0) + Number(ops.manualWithdrawals ?? 0)) : undefined
  const waiting = ops ? conv(Number(ops.pendingWithdrawalAmount ?? 0)) : undefined

  return {
    ready: Boolean(kpis),
    netRevenue: kpis ? conv(Number(kpis.ngr ?? 0)) : undefined,
    netRevenueChange: kpis && prev ? percentChange(Number(kpis.ngr ?? 0), Number(prev.ngr ?? 0)) : undefined,
    netFlowChange: kpis && prev ? percentChange(Number(kpis.netDeposits ?? 0), Number(prev.netDeposits ?? 0)) : undefined,
    labels: days.map((d) => d.format('D MMM')),
    revenueByDay: series((p) => p.ngr),
    activeByDay: series((p) => p.activePlayers),
    depositsByDay: series((p) => p.deposits),
    withdrawalsByDay: series((p) => p.withdrawals),
    waiting,
    waitingRequests: ops ? Number(ops.pendingWithdrawalRequests ?? 0) : undefined,
    paid,
    paidDirect: ops ? conv(Number(ops.directWithdrawals ?? 0)) : undefined,
    paidManual: ops ? conv(Number(ops.manualWithdrawals ?? 0)) : undefined,
    onlineNow: ops ? Number(ops.onlineNow ?? 0) : undefined,
  }
}
