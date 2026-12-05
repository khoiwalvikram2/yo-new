import { useQuery } from '@apollo/client'
import { OPERATIONS_LEFT_OUT_QUERY, TREND_SERIES_LEFT_OUT_QUERY } from '../graphql'
import { useDashboardStore } from '@/state/dashboardStore'
import type { Gaps } from './chartGaps'

type Lists = Gaps | null | undefined

/** Each name once, in the order first given. */
const once = (answers: Lists[], key: 'leftOut' | 'unread') => [...new Set<string>(answers.flatMap((answer) => answer?.[key] ?? []))]

/**
 * What the Details or the Financial tab's figures miss, each named once, from the answers the tab shows: the period
 * KPIs (the page's), the operations sections (Details) and the daily money (Financial).
 *   leftOut: "All whitelabels", the whitelabels left out;
 *   unread: the parts that could not be read ("Sports", "Commission").
 * Those answers are read from the cache, where the tab's own cards put them; nothing is asked twice. `charts` are
 * what the tab's charts reported for their own windows (chartGaps: the KPI sparklines, the Revenue bars, the
 * Financial summary), which the page cannot look up by itself. Other tabs: nothing (their figures are not added per
 * whitelabel).
 */
export function useTabLeftOut(tab: string, kpis?: Lists, charts: readonly Gaps[] = []): { leftOut: string[]; unread: string[] } {
  const dateRange = useDashboardStore().getDateRangeForQuery()
  const details = tab === 'details'
  const financial = tab === 'financial'
  const ops = useQuery(OPERATIONS_LEFT_OUT_QUERY, { variables: { dateRange }, fetchPolicy: 'cache-only', skip: !details })
  const series = useQuery(TREND_SERIES_LEFT_OUT_QUERY, { variables: { dateRange }, fetchPolicy: 'cache-only', skip: !financial })
  if (!details && !financial) return { leftOut: [], unread: [] }
  const answers: Lists[] = [kpis, details ? ops.data?.dashboardOperations : series.data?.dashboardTrendSeries, ...charts]
  return { leftOut: once(answers, 'leftOut'), unread: once(answers, 'unread') }
}
