import type { ReactNode } from 'react'
import { InStatStrip } from './statStripContext'
import styles from './StatStrip.module.css'

export interface StatStripProps {
  /** Names the strip for assistive tech, e.g. "Today". */
  label: string
  /** `Stat variant="bare"` children: they sit in columns split by hairlines, two to a row on a phone. Each is a
   *  segment: a label, the figure and at most one sub line; an icon passed to one is not drawn. */
  children: ReactNode
}

/** Several stats in one card, divided by hairlines. */
export function StatStrip({ label, children }: StatStripProps) {
  return (
    <div role="group" aria-label={label} className={styles.strip}>
      <InStatStrip.Provider value>{children}</InStatStrip.Provider>
    </div>
  )
}
