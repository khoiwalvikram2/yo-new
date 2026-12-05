import type { ReactNode } from 'react'
import type { CasinoMainCategory } from '@/state/casinoStore'
import { SegmentedControl } from '@/ui/components/SegmentedControl'
import { CATEGORY_OPTIONS, type ViewMode } from '../casinoManagementModel'
import { MultiActions } from './MultiActions'
import styles from '../ManagementPage.module.css'

interface GamesHeaderProps {
  category: CasinoMainCategory
  viewMode: ViewMode
  /** The card's one filter bar: the search and the scope filters. */
  filters: ReactNode
  hasGames: boolean
  selectedCount: number
  onCategoryChange: (category: CasinoMainCategory) => void
  onViewModeChange: (mode: ViewMode) => void
  onBulkUpdate: () => void
  onClearSelection: () => void
}

const VIEW_OPTIONS = [
  { value: 'table', label: 'Table' },
  { value: 'grid', label: 'Grid' },
] as const

/** The games card's head: the category and view switches, the filter bar, and the selection's actions. The toolbar
 *  already names the page and counts the games, so the head carries no title of its own. */
export function GamesHeader({
  category,
  viewMode,
  filters,
  hasGames,
  selectedCount,
  onCategoryChange,
  onViewModeChange,
  onBulkUpdate,
  onClearSelection,
}: GamesHeaderProps) {
  return (
    <div className={styles.gamesHeader}>
      <div className={styles.gamesHeaderTop}>
        <SegmentedControl
          value={category}
          options={CATEGORY_OPTIONS}
          onChange={onCategoryChange}
          label="Category selector"
          size="sm"
        />
        <SegmentedControl
          value={viewMode}
          options={VIEW_OPTIONS}
          onChange={onViewModeChange}
          label="Games view"
          size="sm"
        />
      </div>
      {filters}
      {hasGames ? (
        <MultiActions
          selectedCount={selectedCount}
          onUpdate={onBulkUpdate}
          onClear={onClearSelection}
        />
      ) : null}
    </div>
  )
}
