import clsx from 'clsx'
import styles from './Qtech.module.css'

export interface QtechDateFormat {
  formatDate: (value: string, pattern?: string) => string
  formatTime: (value: string, pattern?: string) => string
}

const DASH = '—'

function Dash() {
  return <span className={styles.sub}>{DASH}</span>
}

/** A main line and a quieter line under it. A missing main line is a dash; a missing second line is left out. */
export function QtechTwoLine({ main, sub, mainTitle }: { main?: string | null; sub?: string | null; mainTitle?: boolean }) {
  const first = main?.trim()
  const second = sub?.trim()
  if (!first && !second) return <Dash />
  return (
    <span className={styles.twoLine}>
      <span className={styles.truncate} title={mainTitle ? first : undefined}>{first || DASH}</span>
      {second ? <span className={clsx(styles.sub, styles.truncate)} title={second}>{second}</span> : null}
    </span>
  )
}

export function QtechWhen({ value, ctx }: { value?: string | null; ctx: QtechDateFormat }) {
  if (!value) return <Dash />
  return (
    <span className={styles.twoLine}>
      <span className={styles.figure}>{ctx.formatDate(value, 'dd MMM yyyy')}</span>
      <span className={clsx(styles.sub, styles.figure)}>{ctx.formatTime(value, 'HH:mm:ss')}</span>
    </span>
  )
}

