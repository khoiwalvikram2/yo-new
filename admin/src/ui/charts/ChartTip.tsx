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
  children: ReactNode
}

/** The label a chart shows for its picked point. Empty, it is invisible; changes are read out politely. */
export function ChartTip({ x, y, side, tone = 'card', children }: ChartTipProps) {
  return (
    <div className={clsx(styles.tip, styles[tone], styles[side ?? 'above'])} style={{ left: x, top: y }} aria-live="polite">
      {children}
    </div>
  )
}
