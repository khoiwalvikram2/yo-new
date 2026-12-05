import { useMemo } from 'react'
import { useQuery } from '@apollo/client'
import { LIST_EVENTS, LIST_LEAGUES, LIST_SPORTS } from '@/lib/graphql/sports'
import { Combobox } from '@/ui/components/Combobox'
import { DateRangeField } from '@/ui/components/DateRangeField'
import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Tabs } from '@/ui/components/Tabs'
import type { SportsResultFilters } from '../../../../modules/sports/results'
import {
  MANUAL_RESULT_DATE_PRESETS,
  MARKET_TYPE_FILTER_OPTIONS,
  applyManualResultDateRange,
  applyStatusFilter,
  countActiveManualResultFilters,
  manualResultDatePreset,
  namedOptions,
  withEvent,
  withLeague,
  withMarketType,
  withSearch,
  withSport,
} from '../manualResultsModel'
import { RESULT_STATUS_TABS, RESULT_STATUS_TABS_ID, resultStatusTab, statusValueOfTab } from '../resultStatusTabs'
import styles from '../ManualResultsPage.module.css'

interface FiltersBarProps {
  filters: SportsResultFilters
  onChangeFilters: (filters: SportsResultFilters) => void
  onClearAll: () => void
}

/** The results card's head: the status tabs, then the one search, the date range in sight and the other filters
 *  behind Filters. The Filters count and Clear all leave the tab out: it is in view. */
export function FiltersBar({ filters, onChangeFilters, onClearAll }: FiltersBarProps) {
  const { data: sportsData } = useQuery(LIST_SPORTS, { errorPolicy: 'all' })
  const { data: leaguesData } = useQuery(LIST_LEAGUES, {
    variables: { sportId: filters.sportId || '' },
    skip: !filters.sportId,
    errorPolicy: 'all',
  })
  const { data: eventsData } = useQuery(LIST_EVENTS, {
    variables: { leagueId: filters.leagueId || '' },
    skip: !filters.leagueId,
    errorPolicy: 'all',
  })
  const sports = useMemo(() => namedOptions(sportsData?.sports), [sportsData?.sports])
  const leagues = useMemo(() => namedOptions(leaguesData?.leagues), [leaguesData?.leagues])
  const events = useMemo(() => namedOptions(eventsData?.events), [eventsData?.events])

  return (
    <div className={styles.head}>
      <Tabs
        className={styles.statusTabs}
        variant="segmented"
        size="sm"
        label="Status"
        idPrefix={RESULT_STATUS_TABS_ID}
        value={resultStatusTab(filters)}
        items={RESULT_STATUS_TABS}
        onChange={(tab) => onChangeFilters(applyStatusFilter(filters, statusValueOfTab(tab)))}
      />
      <FilterBar
        className={styles.filterBar}
        label="Filters"
        activeCount={countActiveManualResultFilters({ ...filters, rolledBack: undefined })}
        onClearAll={onClearAll}
        search={(
          <SearchField
            label="Search results"
            placeholder="Search selection name, declared by..."
            size="sm"
            value={filters.search ?? ''}
            onChange={(value) => onChangeFilters(withSearch(filters, value))}
          />
        )}
      >
        <DateRangeField
          label="Date range"
          className={styles.dateFilter}
          presets={MANUAL_RESULT_DATE_PRESETS}
          appliedPreset={manualResultDatePreset(filters)}
          appliedFrom={filters.dateFrom}
          appliedTo={filters.dateTo}
          onApply={(payload) => onChangeFilters(applyManualResultDateRange(filters, payload))}
          onReset={() => onChangeFilters(applyManualResultDateRange(filters, { kind: 'preset', preset: 'all' }))}
        />
        <Combobox
          label="Sport"
          hideLabel
          size="sm"
          placeholder="All sports"
          clearable
          options={sports}
          value={filters.sportId ?? null}
          onChange={(value) => onChangeFilters(withSport(filters, value ?? undefined))}
        />
        <Combobox
          label="League"
          hideLabel
          size="sm"
          placeholder="All leagues"
          clearable
          disabled={!filters.sportId}
          options={leagues}
          value={filters.leagueId ?? null}
          onChange={(value) => onChangeFilters(withLeague(filters, value ?? undefined))}
        />
        <Combobox
          label="Event"
          hideLabel
          size="sm"
          placeholder="All events"
          clearable
          disabled={!filters.leagueId}
          options={events}
          value={filters.eventId ?? null}
          onChange={(value) => onChangeFilters(withEvent(filters, value ?? undefined))}
        />
        <Select
          label="Market type"
          hideLabel
          size="sm"
          value={filters.marketType ?? ''}
          options={MARKET_TYPE_FILTER_OPTIONS}
          onChange={(value) => onChangeFilters(withMarketType(filters, value))}
        />
      </FilterBar>
    </div>
  )
}
