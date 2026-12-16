import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { Select } from '@/ui/components/Select'
import { Tabs } from '@/ui/components/Tabs'
import { useModulesOff } from '@/shared/core/moduleAccessStore'
import { productOptionsOn } from '../../marketingModules'
import {
  BONUS_STATUS_TABS,
  DOMAIN_FILTER_OPTIONS,
  TYPE_FILTER_OPTIONS,
  activeBonusFilterCount,
  statusFromTab,
  statusTab,
} from '../bonusesListModel'
import styles from '../BonusesListPage.module.css'

export const BONUS_STATUS_TABS_ID = 'bonus-status'

/* "Filters" names the landmark and the compact trigger, as on the payment pages (a longer name overflows
   the compact row at 375px, Task 101). */
const FILTERS_LABEL = 'Filters'

interface FiltersBarProps {
  search: string
  status: string
  domain: string
  type: string
  onSearchChange: (value: string) => void
  onStatusChange: (value: string) => void
  onDomainChange: (value: string) => void
  onTypeChange: (value: string) => void
  onClearAll: () => void
}

/** The table card's head: the status tabs, then the one search with Domain and Type behind Filters. */
export function FiltersBar({
  search,
  status,
  domain,
  type,
  onSearchChange,
  onStatusChange,
  onDomainChange,
  onTypeChange,
  onClearAll,
}: FiltersBarProps) {
  // The status is the tab, not a filter.
  const activeCount = activeBonusFilterCount({ search, status: '', domain, type })
  const modulesOff = useModulesOff()

  // Every edit is sent as typed, one query per keystroke, as before (no debounce was ever applied).
  return (
    <div className={styles.head}>
      <Tabs
        className={styles.tabs}
        variant="segmented"
        size="sm"
        label="Campaign status"
        idPrefix={BONUS_STATUS_TABS_ID}
        value={statusTab(status)}
        items={BONUS_STATUS_TABS}
        onChange={(tab) => onStatusChange(statusFromTab(tab))}
      />
      <FilterBar
        className={styles.filterBar}
        label={FILTERS_LABEL}
        activeCount={activeCount}
        onClearAll={onClearAll}
        search={(
          <SearchField
            label="Search campaigns"
            placeholder="Campaign name"
            size="sm"
            value={search}
            onChange={onSearchChange}
          />
        )}
      >
        <Select
          label="Domain"
          hideLabel
          size="sm"
          className={styles.domainFilter}
          value={domain}
          // A product switched off for the whitelabel is no choice (owner 2026-12-10); a held one stays until cleared.
          options={productOptionsOn(DOMAIN_FILTER_OPTIONS, modulesOff, domain)}
          onChange={onDomainChange}
        />
        <Select
          label="Type"
          hideLabel
          size="sm"
          className={styles.typeFilter}
          value={type}
          options={TYPE_FILTER_OPTIONS}
          onChange={onTypeChange}
        />
      </FilterBar>
    </div>
  )
}
