import { FilterBar } from '@/ui/components/FilterBar'
import { SearchField } from '@/ui/components/SearchField'
import { countActiveFilters } from '../currencyManagementModel'
import styles from '../CurrencyManagementPage.module.css'

type FiltersBarProps = {
  query: string
  onChangeQuery: (v: string) => void
  onClearAll: () => void
}

/* The list's one search on the kit FilterBar: client-side, every keystroke, no debounce, as before. The
   status switch is the tabs beside it, so only the search counts as a filter here. The landmark and its
   compact phone trigger are named "Filters" (a longer name overflows the compact row at 375px, Task 101). */
export function FiltersBar({ query, onChangeQuery, onClearAll }: FiltersBarProps) {
  return (
    <FilterBar
      label="Filters"
      className={styles.filterBar}
      activeCount={countActiveFilters(query, '')}
      onClearAll={onClearAll}
      search={(
        <SearchField
          label="Search currencies"
          placeholder="Currency code, name, symbol..."
          size="sm"
          value={query}
          onChange={onChangeQuery}
        />
      )}
    />
  )
}
