import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Tabs } from '@/ui/components/Tabs'
import { statusFromTab, statusTab } from '../queueModel'
import {
  WITHDRAWAL_STATUS_TABS,
  WITHDRAWAL_STATUS_TABS_ID,
  getWithdrawalPresetFromRange,
  getWithdrawalRangeForPreset,
  withdrawalDefaultRange,
  type WithdrawalDatePreset,
  type WithdrawalDateRange,
} from '../withdrawalRequestsModel'
import styles from './RequestQueue.module.css'

const DATE_PRESETS: ReadonlyArray<{ value: WithdrawalDatePreset; label: string }> = [
  { value: 'all', label: 'All dates' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7days', label: 'Last 7 days' },
  { value: 'last30days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
]

// The legacy phone layout titled this block "Filters"; it also names the compact trigger, and a longer
// name overflows the compact row at 375px.
const FILTERS_LABEL = 'Filters'

type WithdrawalRequestsFiltersBarProps = {
  status: string
  query: string
  dateRange?: WithdrawalDateRange
  /** Requests waiting in every period (the statistics); shown on the Pending tab once known. */
  pendingCount?: number
  onChangeStatus: (v: string) => void
  onChangeQuery: (v: string) => void
  onChangeDateRange: (range: WithdrawalDateRange | null) => void
  onClearAll: () => void
}

/** The queue card's head: the status tabs, then the one search with the period field beside it (in sight: the owner's
 *  2026-11-18 ruling). Nothing folds behind a Filters button. */
export function WithdrawalRequestsFiltersBar({
  status,
  query,
  dateRange,
  pendingCount,
  onChangeStatus,
  onChangeQuery,
  onChangeDateRange,
  onClearAll,
}: WithdrawalRequestsFiltersBarProps) {
  const appliedPreset = getWithdrawalPresetFromRange(dateRange)
  // The status is the tab, not a filter; the date range counts only when it is not the tab's own (Pending: all dates, the rest: today).
  const activeCount = [query, appliedPreset !== getWithdrawalPresetFromRange(withdrawalDefaultRange(status)) ? true : null].filter(Boolean).length
  const presetLabel = appliedPreset === 'custom' ? undefined : DATE_PRESETS.find((preset) => preset.value === appliedPreset)?.label

  const tabs = WITHDRAWAL_STATUS_TABS.map((tab) =>
    tab.value === 'PENDING' && pendingCount !== undefined ? { ...tab, count: pendingCount } : tab,
  )

  function applyDateRange(payload: DateRangeApply) {
    if (payload.kind === 'custom') {
      onChangeDateRange({ from: payload.from, to: payload.to })
      return
    }

    const range = getWithdrawalRangeForPreset(payload.preset as WithdrawalDatePreset)
    if (range) onChangeDateRange(range)
  }

  function resetDateRange() {
    onChangeDateRange(withdrawalDefaultRange(status))
  }

  return (
    <div className={styles.head}>
      <Tabs
        className={styles.tabs}
        variant="segmented"
        size="sm"
        label="Withdrawal status"
        idPrefix={WITHDRAWAL_STATUS_TABS_ID}
        value={statusTab(status)}
        items={tabs}
        onChange={(tab) => onChangeStatus(statusFromTab(tab))}
      />
      <FilterBar
        className={styles.filterBar}
        label={FILTERS_LABEL}
        activeCount={activeCount}
        onClearAll={onClearAll}
        search={(
          <SearchField
            label="Search withdrawal requests"
            placeholder="User name, phone, email..."
            size="sm"
            value={query}
            onChange={onChangeQuery}
          />
        )}
      >
        <DateRangeField
          label="Date range"
          presets={DATE_PRESETS}
          appliedPreset={appliedPreset}
          /* a named period reads as its name; a custom one states its days */
          valueLabel={presetLabel}
          /* the preset is read off the range this page holds, so the days passed are the range in force */
          showAppliedRange
          appliedFrom={dateRange?.from}
          appliedTo={dateRange?.to}
          onApply={applyDateRange}
          onReset={resetDateRange}
        />
      </FilterBar>
    </div>
  )
}
