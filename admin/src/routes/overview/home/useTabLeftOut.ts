import { useQuery } from '@apollo/client'
import { OPERATIONS_LEFT_OUT_QUERY, TREND_SERIES_LEFT_OUT_QUERY } from '../graphql'
import { useDashboardStore } from '@/state/dashboardStore'

/**
 * "All whitelabels": the whitelabels the Details or the Financial tab's figures leave out, each named once, from the
 * answers the tab shows: the period KPIs (the page's), the operations sections (Details) and the daily money
 * (Financial). Those answers are read from the cache, where the tab's own cards put them; nothing is asked twice.
 * Other tabs: none (their figures are not added per whitelabel).
 */
export function useTabLeftOut(tab: string, kpis?: { leftOut?: readonly string[] | null } | null): string[] {
  const dateRange = useDashboardStore().getDateRangeForQuery()
  const details = tab === 'details'
  const financial = tab === 'financial'
  const ops = useQuery(OPERATIONS_LEFT_OUT_QUERY, { variables: { dateRange }, fetchPolicy: 'cache-only', skip: !details })
  const series = useQuery(TREND_SERIES_LEFT_OUT_QUERY, { variables: { dateRange }, fetchPolicy: 'cache-only', skip: !financial })
  if (!details && !financial) return []
  const answers = [kpis, details ? ops.data?.dashboardOperations : series.data?.dashboardTrendSeries]
  return [...new Set<string>(answers.flatMap((answer) => answer?.leftOut ?? []))]
}
