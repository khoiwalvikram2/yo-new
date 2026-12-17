import { useRef } from 'react'
import clsx from 'clsx'
import { ChartTip } from './ChartTip'
import { useChartNav } from './useChartNav'
import { clamp, useWidth } from './useWidth'
import styles from './CapsuleBars.module.css'

export interface CapsuleBarsProps {
  label: string
  values: readonly number[]
  tip: (i: number) => string
}

const HEIGHT = 52
/** A bar is never shorter than it is wide, so the smallest is a dot. */
const MIN_BAR = 16

/** Rounded capsule bars, the latest in indigo; the picked one turns ink and shows its label. */
export function CapsuleBars({ label, values, tip }: CapsuleBarsProps) {
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const n = values.length
  const { sel, shown, byKey, handlers } = useChartNav({
    count: n,
    fallback: n - 1,
    pick: (e) => {
      const box = e.currentTarget.getBoundingClientRect()
      return Math.floor(((e.clientX - box.left) / box.width) * n)
    },
  })
  // A loss or a zero draws at the floor (the dot) in the same colour; the tip still says the real number.
  const max = Math.max(0, ...values) * 1.05 || 1
  const share = (v: number) => clamp(v / max, 0, 1)
  const slot = width / n

  return (
    <div ref={ref} className={styles.wrap} role="group" aria-label={label} {...handlers}>
      <div className={styles.bars} style={{ height: HEIGHT }} aria-hidden="true">
        {values.map((v, i) => (
          <span key={`${i}:${v}`} className={styles.slot}>
            <span
              className={clsx(styles.bar, i === n - 1 && styles.on, i === sel && styles.sel)}
              style={{ height: `${share(v) * 100}%`, minHeight: MIN_BAR, animationDelay: `${200 + i * 30}ms` }}
            />
          </span>
        ))}
      </div>
      {n > 0 ? (
        <ChartTip x={clamp((shown + 0.5) * slot, 48, width - 48)} y={HEIGHT - Math.max(MIN_BAR, share(values[shown]) * HEIGHT)} say={byKey ? tip(shown) : undefined}>
          {sel === null ? null : tip(sel)}
        </ChartTip>
      ) : null}
    </div>
  )
}
