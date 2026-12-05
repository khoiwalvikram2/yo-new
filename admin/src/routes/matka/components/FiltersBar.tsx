import type { ReactNode } from 'react'
import { SearchField } from '@/ui/components/SearchField'
import { Tabs } from '@/ui/components/Tabs'
import { ALL_STATUSES_TAB, statusFromTab, statusTabs, type CoreTotals } from '../matkaManagementModel'
import styles from '../ManagementPage.module.css'

export const MATKA_STATUS_TABS_ID = 'matka-status'

interface FiltersBarProps {
  query: string
  status: string
  /** The catalog's counts for the tabs, once known. */
  totals?: CoreTotals
  onChangeQuery: (value: string) => void
  onChangeStatus: (value: string) => void
  /** The bulk actions, shown at the head's end while rows are selected. */
  tools?: ReactNode
}

/** The catalog card's head: the status tabs, then the one search. */
export function FiltersBar({ query, status, totals, onChangeQuery, onChangeStatus, tools }: FiltersBarProps) {
  return (
    <div className={styles.cardHead}>
      <div className={styles.headRow}>
        <Tabs
          className={styles.tabs}
          variant="segmented"
          size="sm"
          label="Matka status"
          idPrefix={MATKA_STATUS_TABS_ID}
          value={status || ALL_STATUSES_TAB}
          items={statusTabs(totals)}
          onChange={(tab) => onChangeStatus(statusFromTab(tab))}
        />
        {tools}
      </div>
      <SearchField
        label="Search matka draws"
        hideLabel
        size="sm"
        placeholder="Search by name or code"
        value={query}
        onChange={onChangeQuery}
      />
    </div>
  )
}
