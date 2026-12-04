import type { ReactNode } from 'react'
import type { MenuItemSpec } from './Menu'
import type { PaginationProps } from './Pagination'
import type { TableWidth } from './Table'
import type { DataTableCard } from './DataTableCards'

export type DataTableSortDirection = 'asc' | 'desc'

export interface DataTableSort {
  key: string
  dir: DataTableSortDirection
}

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  cell: (row: T, index: number) => ReactNode
  align?: 'left' | 'right' | 'center'
  emphasis?: 'key' | 'dim' | 'id'
  width?: number | string
  minWidth?: number
  /** `true` delegates sorting to the owner; a comparator sorts the rows in this component. */
  sort?: true | ((a: T, b: T) => number)
  sticky?: 'end'
  hidden?: boolean
  /** The column's footer cell (a total). Not shown when a phone draws the rows as cards (`card`). */
  footer?: ReactNode
}

export interface DataTableSelection<T> {
  selected: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  label?: (row: T) => string
}

export interface DataTableExpandable<T> {
  render: (row: T) => ReactNode
  expanded: ReadonlySet<string>
  onToggle: (key: string) => void
}

export interface DataTableRowActions {
  primary?: ReactNode
  menu?: readonly MenuItemSpec[]
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[]
  rows: readonly T[]
  rowKey: (row: T) => string
  /** Accessible table/region name. */
  label: string
  state?: 'ready' | 'loading' | 'error'
  error?: ReactNode
  onRetry?: () => void
  empty?: ReactNode
  sort?: DataTableSort | null
  onSortChange?: (sort: DataTableSort | null) => void
  pagination?: PaginationProps | 'client' | false
  selection?: DataTableSelection<T>
  bulkActions?: ReactNode
  onRowActivate?: (row: T) => void
  /** On a phone, draws each row as one tappable card (title and value on the first line, meta below) in
   *  place of the table. Tapping a card calls `onRowActivate`, so the row's details carry any actions;
   *  without `onRowActivate` a card is a plain list item, not a button.
   *  Cards have no selection, row-action, expansion or sort controls (and no bulk bar), and column footers
   *  (a totals row) are not shown: a page that needs them on a phone does not pass `card`, and keeps the
   *  table, or prints the totals itself. */
  card?: (row: T) => DataTableCard
  openRowKey?: string
  expandable?: DataTableExpandable<T>
  rowActions?: (row: T) => DataTableRowActions
  density?: 'default' | 'compact'
  width?: TableWidth
  toolbar?: ReactNode
  className?: string
}
