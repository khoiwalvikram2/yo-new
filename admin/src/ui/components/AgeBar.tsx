import styles from './AgeBar.module.css'

export type AgeLevel = 'fresh' | 'warm' | 'hot'

/** Warm from a quarter of the target, hot above two thirds of it. */
// eslint-disable-next-line react-refresh/only-export-components
export function ageLevel(minutes: number, target: number): AgeLevel {
  if (!Number.isFinite(minutes) || minutes < target / 4) return 'fresh'
  return minutes <= (target * 2) / 3 ? 'warm' : 'hot'
}

export interface AgeBarProps {
  minutes: number
  /** Minutes before a request counts as overdue. @default 60 */
  target?: number
}

/** A thin bar for how long a request has waited. A fresh one shows nothing; past the target it is full. */
export function AgeBar({ minutes, target = 60 }: AgeBarProps) {
  const level = ageLevel(minutes, target)
  if (level === 'fresh') return null
  const share = target > 0 ? Math.min(1, minutes / target) : 1
  const label = `${Math.round(minutes)} of the ${target} minute target`
  return (
    <span className={styles.bar} role="img" aria-label={label} title={label}>
      <span className={level === 'hot' ? styles.hot : styles.warm} style={{ width: `${share * 100}%` }} />
    </span>
  )
}
