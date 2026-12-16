import type { HTMLAttributes, ReactNode } from 'react'
import clsx from 'clsx'
import { formatBadgeCount } from './badgeCount'
import styles from './Badge.module.css'

export type BadgeTone = 'soft' | 'solid'

type SpanProps = Omit<HTMLAttributes<HTMLSpanElement>, 'children'>

export interface BadgeCountProps extends SpanProps {
  count: number
  /** Above this the badge reads `${max}+`. @default 99 */
  max?: number
  /** soft = panel-row badge, solid = rail badge / active-row badge. @default 'soft' */
  tone?: BadgeTone
  label?: never
  icon?: never
}

export interface BadgeLabelProps extends SpanProps {
  /** Short text naming what something is (a type, role, method, tier, tag); a state is a StatusPill. */
  label: ReactNode
  /** A small leading glyph where the kind is worth spotting in a list (a VIP tier's crown, a product). Decorative. */
  icon?: ReactNode
  count?: never
  max?: never
  tone?: never
}

/** A badge shows either a count or a label. */
export type BadgeProps = BadgeCountProps | BadgeLabelProps

/** Renders nothing when count is 0 (or negative / NaN) or the label is empty. Sets no position or box-shadow, so callers can. */
export function Badge({ count, max = 99, tone = 'soft', label, icon, className, ...rest }: BadgeProps) {
  if (count === undefined) {
    if (label === null || label === undefined || label === false || label === '') return null
    return (
      <span {...rest} className={clsx(styles.label, className)}>
        {icon ? <span className={styles.labelIcon} aria-hidden="true">{icon}</span> : null}
        {label}
      </span>
    )
  }
  const text = formatBadgeCount(count, max)
  if (text === null) return null
  return (
    <span {...rest} className={clsx(styles.badge, styles[tone], className)}>
      {text}
    </span>
  )
}
