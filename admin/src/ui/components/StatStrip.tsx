import type { ReactNode } from 'react'
import styles from './StatStrip.module.css'

export interface StatStripProps {
  /** Names the strip for assistive tech, e.g. "Today". */
  label: string
  /** `Stat variant="bare"` children: they sit in columns split by hairlines, two to a row on a phone. */
  children: ReactNode
}

/** Several stats in one card, divided by hairlines. */
export function StatStrip({ label, children }: StatStripProps) {
  return (
    <div role="group" aria-label={label} className={styles.strip}>
      {children}
    </div>
  )
}
