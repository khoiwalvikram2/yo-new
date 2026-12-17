import clsx from 'clsx'
import styles from './BarList.module.css'

export interface BarListRow {
  key: string
  label: string
  value: number
  /** One quiet line under the bar. */
  sub?: string
}

export interface BarListProps {
  label: string
  rows: readonly BarListRow[]
  format: (v: number) => string
  /** Each row becomes a button that calls this with its key. */
  onOpen?: (key: string) => void
}

/** Magnitude bars in one hue, largest first as given: a label and its figure, the bar on its track, a quiet line.
 *  A negative value draws in the money-out grey. */
export function BarList({ label, rows, format, onOpen }: BarListProps) {
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)))
  return (
    <ul className={styles.list} aria-label={label}>
      {rows.map((r) => {
        const body = (
          <>
            <span className={styles.top}>
              <span className={styles.label}>{r.label}</span>
              <span className={styles.value}>{format(r.value)}</span>
            </span>
            <span className={styles.track} aria-hidden="true">
              <i key={r.value} className={clsx(r.value < 0 && styles.neg)} style={{ width: `${Math.max(2, (Math.abs(r.value) / max) * 100)}%` }} />
            </span>
            {r.sub ? <span className={styles.sub}>{r.sub}</span> : null}
          </>
        )
        return (
          <li key={r.key}>
            {onOpen ? (
              <button type="button" className={clsx(styles.row, styles.open)} onClick={() => onOpen(r.key)}>{body}</button>
            ) : (
              <div className={styles.row}>{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
