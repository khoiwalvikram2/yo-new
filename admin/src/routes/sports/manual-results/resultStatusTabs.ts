import type { TabItem } from '@/ui/components/Tabs'
import type { SportsResultFilters } from '../../../modules/sports/results'
import { STATUS_FILTER_OPTIONS, statusFilterValue } from './manualResultsModel'

/** The status switch (All, Active, Rolled back) is the results card's tab strip; the table is its panel. The
 *  legacy filter's "every status" value is '', which a tab id cannot carry, so that tab is 'all'. */
export type ResultStatusTab = 'all' | 'active' | 'rolledBack'

export const RESULT_STATUS_TABS_ID = 'result-status'

export const RESULT_STATUS_TABS: readonly TabItem<ResultStatusTab>[] = STATUS_FILTER_OPTIONS.map(({ value, label }) => ({
  value: (value || 'all') as ResultStatusTab,
  label,
}))

export function resultStatusTab(filters: Pick<SportsResultFilters, 'rolledBack'>): ResultStatusTab {
  return statusFilterValue(filters.rolledBack) || 'all'
}

/** The value the legacy status filter sends for a tab ('' for every status). */
export function statusValueOfTab(tab: ResultStatusTab): string {
  return tab === 'all' ? '' : tab
}
