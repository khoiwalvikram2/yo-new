import { useMemo } from 'react'
import { Combobox } from '@/ui/components/Combobox'
import { DateRangeField } from '@/ui/components/DateRangeField'
import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Tabs } from '@/ui/components/Tabs'
import { useMatkas } from '../../../../modules/matka'
import type { MatkaResultFilters } from '../../../../modules/matka/results'
import {
  MATKA_RESULT_DATE_PRESETS,
  MATKA_RESULT_STATUS_TABS,
  MATKA_RESULT_TYPE_FILTER_OPTIONS,
  applyMatkaResultDateRange,
  applyStatusFilter,
  countActiveMatkaResultFilters,
  matkaListboxOptions,
  matkaOptionsFrom,
  matkaResultDatePreset,
  statusFilterValue,
  typeFilterFromValue,
  withMatkaResultFilter,
} from '../matkaResultsModel'
import styles from '../MatkaResultsPage.module.css'

export const MATKA_RESULT_STATUS_TABS_ID = 'matka-result-status'

type FiltersBarProps = {
  filters: MatkaResultFilters
  onChangeFilters: (filters: MatkaResultFilters) => void
  onClearAll: () => void
}

/** The results card's head: the status tabs, then the one search with the period in sight; the market and the
 *  type fold behind Filters (the kit's FilterBar folds what is not pinned when it is narrow). */
export function FiltersBar({ filters, onChangeFilters, onClearAll }: FiltersBarProps) {
  const { data: matkasData } = useMatkas({ page: 1, limit: 1000 })
  const marketOptions = useMemo(
    () => matkaListboxOptions(matkaOptionsFrom(matkasData?.matkas?.items)),
    [matkasData],
  )

  return (
    <div className={styles.cardHead}>
      <Tabs
        className={styles.tabs}
        variant="segmented"
        size="sm"
        label="Result status"
        idPrefix={MATKA_RESULT_STATUS_TABS_ID}
        value={statusFilterValue(filters.rolledBack)}
        items={MATKA_RESULT_STATUS_TABS}
        onChange={(value) => onChangeFilters(applyStatusFilter(filters, value))}
      />
      {/* beside the tabs the bar is narrower than the kit's fold width, so market and type go behind Filters */}
      <div className={styles.filterSlot}>
      <FilterBar
        className={styles.filterBar}
        label="Filters"
        activeCount={countActiveMatkaResultFilters(filters)}
        onClearAll={onClearAll}
        search={(
          <SearchField
            label="Search results"
            placeholder="Search result, declared by..."
            size="sm"
            value={filters.search ?? ''}
            onChange={(search) => onChangeFilters({ ...filters, search, page: 1 })}
          />
        )}
      >
        <Combobox
          label="Market"
          hideLabel
          size="sm"
          className={styles.marketField}
          placeholder="All Markets"
          clearable
          options={marketOptions}
          value={filters.matkaId ?? null}
          onChange={(value) => onChangeFilters(withMatkaResultFilter(filters, { matkaId: value ?? undefined }))}
        />
        <Select
          label="Type"
          hideLabel
          size="sm"
          className={styles.typeField}
          value={filters.type ?? ''}
          options={MATKA_RESULT_TYPE_FILTER_OPTIONS}
          onChange={(value) => onChangeFilters(withMatkaResultFilter(filters, { type: typeFilterFromValue(value) }))}
        />
        <DateRangeField
          label="Date range"
          presets={MATKA_RESULT_DATE_PRESETS}
          appliedPreset={matkaResultDatePreset(filters)}
          appliedFrom={filters.dateFrom}
          appliedTo={filters.dateTo}
          onApply={(payload) => onChangeFilters(applyMatkaResultDateRange(filters, payload))}
          onReset={() => onChangeFilters(applyMatkaResultDateRange(filters, { kind: 'preset', preset: 'all' }))}
        />
      </FilterBar>
      </div>
    </div>
  )
}
