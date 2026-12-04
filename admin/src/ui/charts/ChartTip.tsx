import type { ReactNode } from 'react'
import clsx from 'clsx'
import styles from './ChartTip.module.css'

export interface ChartTipProps {
  /** The point the label belongs to, in px from the chart's top left corner. */
  x: number
  y: number
  /** Beside the point on this side; centred above it when omitted. */
  side?: 'left' | 'right'
  /** `light` is the pill on the dark card; `card` a frosted label on a light card. @default 'card' */
  tone?: 'light' | 'card'
  /** Read out politely. Charts pass it only for keyboard picks, so a pointer sweep or new data stays quiet. */
  say?: string
  children: ReactNode
}

/** The label a chart shows for its picked point; empty, it is invisible. It is drawn for the eye only: `say` is what is read out. */
export function ChartTip({ x, y, side, tone = 'card', say, children }: ChartTipProps) {
  return (
    <>
      <div className={clsx(styles.tip, styles[tone], styles[side ?? 'above'])} style={{ left: x, top: y }} aria-hidden="true">
        {children}
      </div>
      <span className={styles.say} aria-live="polite">{say}</span>
    </>
  )
}
