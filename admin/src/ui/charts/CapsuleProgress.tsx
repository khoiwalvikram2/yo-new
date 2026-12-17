import { useRef, useState, type PointerEvent } from 'react'
import { usePhonePresentation } from '../components/usePhonePresentation'
import { ChartTip } from './ChartTip'
import { clamp, useWidth } from './useWidth'
import styles from './CapsuleProgress.module.css'

export interface CapsuleProgressProps {
  label: string
  value: number
  total: number
  /** @default 26, 22 on phones */
  capsules?: number
  /** How `value` and `total` are written. @default Indian digit grouping, as Money's default */
  format?: (v: number) => string
}

const indian = (v: number) => v.toLocaleString('en-IN')
const isMouse = (e: PointerEvent) => e.pointerType === 'mouse'

/** Progress as a row of capsules, the done share in indigo. A mouse over it, or a tap, shows "value of total". */
export function CapsuleProgress({ label, value, total, capsules, format = indian }: CapsuleProgressProps) {
  const ref = useRef<HTMLDivElement>(null)
  const width = useWidth(ref)
  const phone = usePhonePresentation()
  const [pointed, setPointed] = useState(false)
  const count = capsules ?? (phone ? 22 : 26)
  // A value that is not a number draws empty and says a dash, as Money does.
  const known = Number.isFinite(value)
  const share = known && total > 0 ? clamp(value / total, 0, 1) : 0
  const filled = Math.round(count * share)
  const x = clamp(((filled - 0.5) * width) / count, 64, width - 64)
  const ofTotal = `${known ? format(value) : '\u2014'} of ${format(total)}`

  return (
    <div
      ref={ref}
      className={styles.wrap}
      onPointerEnter={(e) => isMouse(e) && setPointed(true)}
      // A lifted finger also leaves, so on touch the label stays until a second tap.
      onPointerDown={(e) => (isMouse(e) ? setPointed(true) : setPointed((on) => !on))}
      onPointerLeave={(e) => isMouse(e) && setPointed(false)}
    >
      <div className={styles.bar} role="img" aria-label={`${Math.round(share * 100)} percent: ${label}, ${ofTotal}`} style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
        {Array.from({ length: count }, (_, i) => (
          <span key={`${i}:${filled}`} className={i < filled ? styles.on : undefined} style={{ animationDelay: `${200 + i * 22}ms` }} />
        ))}
      </div>
      <ChartTip x={x} y={0}>{pointed && filled > 0 ? ofTotal : null}</ChartTip>
    </div>
  )
}
