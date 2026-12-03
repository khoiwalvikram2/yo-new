import clsx from 'clsx'
import { Button } from './Button'
import styles from './FormBar.module.css'

export interface FormBarGap {
  label: string
  onJump: () => void
}

export interface FormBarProps {
  /** What is still missing, in the order the form shows it. The first one is named; clicking the message jumps to it. */
  remaining: readonly FormBarGap[]
  submitLabel: string
  onSubmit: () => void
  onCancel: () => void
  submitting?: boolean
}

/** The sticky bar at the foot of a form: what is left, Cancel, and the main button that turns on when nothing is. */
export function FormBar({ remaining, submitLabel, onSubmit, onCancel, submitting = false }: FormBarProps) {
  const [next] = remaining
  const left = remaining.length
  return (
    <div className={styles.bar}>
      {next ? (
        <button type="button" className={styles.state} onClick={next.onJump}>
          <span className={clsx(styles.dot, styles.waiting)} aria-hidden="true" />
          <b className={styles.count}>{left === 1 ? '1 thing left' : `${left} things left`}</b>
          <span className={styles.next}>Next: {next.label}</span>
        </button>
      ) : (
        <span className={styles.state}>
          <span className={clsx(styles.dot, styles.ready)} aria-hidden="true" />
          <b className={styles.count}>Ready to save</b>
        </span>
      )}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="primary" onClick={onSubmit} disabled={left > 0} loading={submitting}>{submitLabel}</Button>
      </div>
    </div>
  )
}
