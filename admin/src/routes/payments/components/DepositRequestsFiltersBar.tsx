import { DateRangeField } from '@/ui/components/DateRangeField'
import type { DateRangeApply } from '@/ui/components/DateRangePanel'
import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Tabs } from '@/ui/components/Tabs'
import { statusFromTab, statusTab } from '../queueModel'
import {
  DEPOSIT_STATUS_TABS,
  DEPOSIT_STATUS_TABS_ID,
  getDepositPresetFromRange,
  getDepositRangeForPreset,
  depositDefaultRange,
  type DepositDatePreset,
  type DepositDateRange,
} from '../depositRequestsModel'
import styles from './RequestQueue.module.css'

const DATE_PRESETS: ReadonlyArray<{ value: DepositDatePreset; label: string }> = [
  { value: 'all', label: 'All dates' },
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7days', label: 'Last 7 days' },
  { value: 'last30days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom range' },
]

const METHOD_OPTIONS = [
  { value: '', label: 'All methods' },
  { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CRYPTO', label: 'Crypto (USDT)' },
  { value: 'GATEWAY', label: 'Payment gateway' },
]

type DepositRequestsFiltersBarProps = {
  status: string
  method: string
  query: string
  dateRange?: DepositDateRange
  /** Requests waiting in every period (the statistics); shown on the Pending tab once known. */
  pendingCount?: number
  onChangeStatus: (v: string) => void
  onChangeMethod: (v: string) => void
  onChangeQuery: (v: string) => void
  onChangeDateRange: (range: DepositDateRange | null) => void
  onClearAll: () => void
}

/** The queue card's head: the status tabs, then the one search with the period field beside it (in sight: the owner's
 *  2026-11-18 ruling) and the Method select, which folds behind Filters on a narrow card. */
export function DepositRequestsFiltersBar({
  status,
  method,
  query,
  dateRange,
  pendingCount,
  onChangeStatus,
  onChangeMethod,
  onChangeQuery,
  onChangeDateRange,
  onClearAll,
}: DepositRequestsFiltersBarProps) {
  const appliedPreset = getDepositPresetFromRange(dateRange)
  // The status is the tab, not a filter; the date range counts only when it is not the tab's own (Pending: all dates, the rest: today).
  const activeCount = [query, method, appliedPreset !== getDepositPresetFromRange(depositDefaultRange(status)) ? true : null].filter(Boolean).length
  const presetLabel = appliedPreset === 'custom' ? undefined : DATE_PRESETS.find((preset) => preset.value === appliedPreset)?.label

  const tabs = DEPOSIT_STATUS_TABS.map((tab) =>
    tab.value === 'PENDING' && pendingCount !== undefined ? { ...tab, count: pendingCount } : tab,
  )

  function applyDateRange(payload: DateRangeApply) {
    if (payload.kind === 'custom') {
      onChangeDateRange({ from: payload.from, to: payload.to })
      return
    }

    const range = getDepositRangeForPreset(payload.preset as DepositDatePreset)
    if (range) onChangeDateRange(range)
  }

  function resetDateRange() {
    onChangeDateRange(depositDefaultRange(status))
  }

  return (
    <div className={styles.head}>
      <Tabs
        className={styles.tabs}
        variant="segmented"
        size="sm"
        label="Deposit status"
        idPrefix={DEPOSIT_STATUS_TABS_ID}
        value={statusTab(status)}
        items={tabs}
        onChange={(tab) => onChangeStatus(statusFromTab(tab))}
      />
      <FilterBar
        className={styles.filterBar}
        label="Deposit filters"
        activeCount={activeCount}
        onClearAll={onClearAll}
        search={(
          <SearchField
            label="Search deposit requests"
            placeholder="UTR, Reference ID..."
            size="sm"
            value={query}
            onChange={onChangeQuery}
          />
        )}
      >
        <Select
          label="Method"
          hideLabel
          size="sm"
          value={method}
          options={METHOD_OPTIONS}
          onChange={onChangeMethod}
        />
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
