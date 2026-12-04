import type { ReactNode } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import clsx from 'clsx'
import { Button } from './Button'
import { EmptyState } from './EmptyState'
import { LoadingState } from './LoadingState'
import styles from './DataTable.module.css'

export interface DataTableCard {
  title: ReactNode
  value?: ReactNode
  meta?: ReactNode
}

interface DataTableCardsProps<T> {
  rows: readonly T[]
  rowKey: (row: T) => string
  card: (row: T) => DataTableCard
  openRowKey?: string
  onActivate?: (row: T) => void
  /** The table's name, which names the list too. */
  label: string
}

/** A phone's rows: one tappable card each, with the title and value on the first line and meta below. With no
 *  `onActivate` a card is a plain item: a button that does nothing would promise an action. */
export function DataTableCards<T>({ rows, rowKey, card, openRowKey, onActivate, label }: DataTableCardsProps<T>) {
  return (
    <ul className={styles.cards} aria-label={label}>
      {rows.map((row) => {
        const key = rowKey(row)
        const { title, value, meta } = card(row)
        const content = (
          <>
            <span className={styles.cardTitle}>{title}</span>
            {value !== undefined && value !== null ? <span className={styles.cardValue}>{value}</span> : null}
            {meta !== undefined && meta !== null ? <span className={styles.cardMeta}>{meta}</span> : null}
          </>
        )
        return (
          <li key={key}>
            {onActivate ? (
              <button
                type="button"
                className={clsx(styles.card, openRowKey === key && styles.cardOpen)}
                aria-current={openRowKey === key ? 'true' : undefined}
                onClick={() => onActivate(row)}
              >
                {content}
                <IconChevronRight className={styles.cardChevron} size={14} stroke={1.75} aria-hidden="true" />
              </button>
            ) : (
              <div className={clsx(styles.card, styles.cardStatic)}>{content}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

interface DataTableStateProps {
  label: string
  loading: boolean
  /** Present when the first load failed. */
  error?: ReactNode
  onRetry?: () => void
  empty?: ReactNode
}

/** The first-load, first-error and empty states, pinned to the visible part of the scroller. */
export function DataTableState({ label, loading, error, onRetry, empty }: DataTableStateProps) {
  return (
    <div className={styles.stateContent}>
      {loading ? (
        <LoadingState label={`Loading ${label}`} minHeight={192} />
      ) : error !== undefined ? (
        <div className={styles.errorState}>
          <div className={styles.errorMessage}>{error}</div>
          {onRetry ? (
            <Button size="sm" variant="danger" onClick={onRetry}>
              Retry
            </Button>
          ) : null}
        </div>
      ) : (
        empty ?? <EmptyState title="No data" />
      )}
    </div>
  )
}
